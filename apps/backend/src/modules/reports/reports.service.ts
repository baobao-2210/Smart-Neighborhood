import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  AttachmentEntityType,
  IncidentEvidenceKind,
  IncidentHistoryKind,
  ReportCategory,
  ReportPriority,
  ReportStatus,
  UserRole,
} from '@todanpho/shared';
import { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FeedGateway } from '../feed/feed.gateway';
import {
  AcceptReportDto,
  AddCorrectionDto,
  AddEvidenceDto,
  AddProgressDto,
  AcknowledgeReportDto,
  AssignReportDto,
  ClassifyReportDto,
  ConfirmClosureDto,
  CreateReportDto,
  ReopenReportDto,
  ReportQueryDto,
  ResolveReportDto,
  UpdateReportStatusDto,
  UpsertSlaConfigDto,
} from './dto/reports.dto';

const ALLOWED_TRANSITIONS: Record<ReportStatus, ReportStatus[]> = {
  [ReportStatus.NEW]: [
    ReportStatus.PENDING,
    ReportStatus.ACCEPTED,
    ReportStatus.ASSIGNED,
    ReportStatus.IN_PROGRESS,
    ReportStatus.RESOLVED,
    ReportStatus.REJECTED,
  ],
  [ReportStatus.PENDING]: [
    ReportStatus.ACCEPTED,
    ReportStatus.ASSIGNED,
    ReportStatus.IN_PROGRESS,
    ReportStatus.RESOLVED,
    ReportStatus.REJECTED,
  ],
  [ReportStatus.ACCEPTED]: [
    ReportStatus.PENDING,
    ReportStatus.ASSIGNED,
    ReportStatus.IN_PROGRESS,
    ReportStatus.RESOLVED,
    ReportStatus.REJECTED,
  ],
  [ReportStatus.ASSIGNED]: [
    ReportStatus.PENDING,
    ReportStatus.ACCEPTED,
    ReportStatus.IN_PROGRESS,
    ReportStatus.WAITING_EXTERNAL,
    ReportStatus.RESOLVED,
  ],
  [ReportStatus.IN_PROGRESS]: [
    ReportStatus.PENDING,
    ReportStatus.ACCEPTED,
    ReportStatus.ASSIGNED,
    ReportStatus.WAITING_EXTERNAL,
    ReportStatus.RESOLVED,
  ],
  [ReportStatus.WAITING_EXTERNAL]: [
    ReportStatus.PENDING,
    ReportStatus.ACCEPTED,
    ReportStatus.ASSIGNED,
    ReportStatus.IN_PROGRESS,
    ReportStatus.RESOLVED,
  ],
  [ReportStatus.RESOLVED]: [
    ReportStatus.PENDING,
    ReportStatus.ACCEPTED,
    ReportStatus.IN_PROGRESS,
    ReportStatus.CLOSED,
    ReportStatus.REOPENED,
  ],
  [ReportStatus.REOPENED]: [
    ReportStatus.PENDING,
    ReportStatus.ACCEPTED,
    ReportStatus.ASSIGNED,
    ReportStatus.IN_PROGRESS,
    ReportStatus.RESOLVED,
  ],
  [ReportStatus.CLOSED]: [
    ReportStatus.PENDING,
    ReportStatus.ACCEPTED,
    ReportStatus.IN_PROGRESS,
    ReportStatus.REOPENED,
  ],
  [ReportStatus.REJECTED]: [],
};

const ACTIVE_OVERDUE_STATUSES: ReportStatus[] = [
  ReportStatus.NEW,
  ReportStatus.PENDING,
  ReportStatus.ACCEPTED,
  ReportStatus.ASSIGNED,
  ReportStatus.IN_PROGRESS,
  ReportStatus.WAITING_EXTERNAL,
  ReportStatus.REOPENED,
];

@Injectable()
export class ReportsService implements OnModuleInit, OnModuleDestroy {
  private slaTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly feedGateway: FeedGateway,
  ) {}

  onModuleInit() {
    // Quét cảnh báo quá hạn định kỳ mỗi 15 phút (chỉ khi có IncidentSlaConfig đang kích hoạt)
    this.slaTimer = setInterval(() => {
      this.checkOverdueReports().catch(() => {});
    }, 15 * 60 * 1000);
  }

  onModuleDestroy() {
    if (this.slaTimer) {
      clearInterval(this.slaTimer);
      this.slaTimer = null;
    }
  }

  private isLeader(role: UserRole): boolean {
    return role === UserRole.LEADER || role === UserRole.SUPER_ADMIN;
  }

  private isOfficer(role: UserRole): boolean {
    return (
      role === UserRole.LEADER ||
      role === UserRole.STAFF ||
      role === UserRole.SUPER_ADMIN
    );
  }

  private assertValidMediaUrls(urls?: string[]) {
    if (!urls?.length) return;
    for (const url of urls) {
      if (!url.startsWith('/uploads/') && !/^https?:\/\//i.test(url)) {
        throw new BadRequestException(
          'Đường dẫn ảnh bằng chứng không hợp lệ. Vui lòng tải ảnh lên máy chủ.',
        );
      }
    }
  }

  private async generateIncidentCode(tx: any): Promise<string> {
    const year = new Date().getFullYear();
    const prefix = `SC-${year}-`;
    const latest = await tx.report.findFirst({
      where: { code: { startsWith: prefix } },
      orderBy: { code: 'desc' },
      select: { code: true },
    });
    const lastSeq = latest?.code ? parseInt(latest.code.replace(prefix, ''), 10) : 0;
    const nextSeq = Number.isFinite(lastSeq) ? lastSeq + 1 : 1;
    return `${prefix}${String(nextSeq).padStart(5, '0')}`;
  }

  private async computeNextDue(
    tx: any,
    neighborhoodId: string,
    category: ReportCategory,
    priority: ReportPriority,
    status: ReportStatus,
    baseTime: Date,
  ): Promise<{ nextDueAt: Date | null; nextDueType: string | null }> {
    const cfg = await tx.incidentSlaConfig.findFirst({
      where: {
        neighborhoodId,
        isActive: true,
        OR: [
          { category, priority },
          { category, priority: null },
          { category: null, priority },
          { category: null, priority: null },
        ],
      },
      orderBy: [{ category: 'asc' }, { priority: 'asc' }],
    });
    if (!cfg) return { nextDueAt: null, nextDueType: null };

    let hours: number | null = null;
    let dueType: string | null = null;

    if (status === ReportStatus.NEW || status === ReportStatus.PENDING) {
      hours = cfg.acceptHours ?? null;
      dueType = hours ? 'ACCEPT' : null;
    } else if (status === ReportStatus.ACCEPTED || status === ReportStatus.REOPENED) {
      hours = cfg.assignHours ?? cfg.resolveHours ?? null;
      dueType = cfg.assignHours ? 'ASSIGN' : hours ? 'RESOLVE' : null;
    } else if (
      status === ReportStatus.ASSIGNED ||
      status === ReportStatus.IN_PROGRESS ||
      status === ReportStatus.WAITING_EXTERNAL
    ) {
      hours = cfg.progressUpdateHours ?? cfg.resolveHours ?? null;
      dueType = cfg.progressUpdateHours ? 'PROGRESS' : hours ? 'RESOLVE' : null;
    }

    if (!hours || !dueType) return { nextDueAt: null, nextDueType: null };
    return {
      nextDueAt: new Date(baseTime.getTime() + hours * 3600 * 1000),
      nextDueType: dueType,
    };
  }

  private async notifyAndEmit(
    tx: any,
    params: {
      neighborhoodId: string;
      recipientIds: string[];
      type: string;
      title: string;
      body: string;
      referenceId: string;
      event: string;
      payload: unknown;
      isPrivate: boolean;
      ownerId: string;
      assigneeId?: string | null;
    },
  ) {
    const uniqueRecipients = Array.from(new Set(params.recipientIds.filter(Boolean)));
    const createdNotifs: Array<{ userId: string; notif: any }> = [];
    for (const userId of uniqueRecipients) {
      const notif = await tx.notification.create({
        data: {
          userId,
          type: params.type,
          title: params.title,
          body: params.body,
          referenceId: params.referenceId,
        },
      });
      createdNotifs.push({ userId, notif });
    }
    return () => {
      this.feedGateway.emitFeedEvent(params.neighborhoodId, params.event, params.payload, {
        isPrivate: params.isPrivate,
        ownerId: params.ownerId,
        assigneeId: params.assigneeId,
      });
      for (const item of createdNotifs) {
        this.feedGateway.emitToUser(item.userId, 'notification.new', item.notif);
      }
    };
  }

  async getAssignees(user: AuthenticatedUser) {
    return this.prisma.user.findMany({
      where: {
        neighborhoodId: user.neighborhoodId,
        status: 'ACTIVE',
        role: { in: [UserRole.STAFF, UserRole.LEADER, UserRole.SUPER_ADMIN] },
      },
      select: {
        id: true,
        fullName: true,
        role: true,
        staffTitle: true,
        avatarUrl: true,
      },
      orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
    });
  }

  async getReports(query: ReportQueryDto, user: AuthenticatedUser) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Record<string, any> = {
      neighborhoodId: user.neighborhoodId,
      deletedAt: null,
    };

    if (query.category) where.category = query.category;
    if (query.status) where.status = query.status;

    if (query.scope === 'mine') {
      where.reporterId = user.id;
    } else if (query.scope === 'assigned') {
      where.assignedToId = user.id;
    }

    if (user.role === UserRole.RESIDENT) {
      where.AND = [
        ...(where.AND ?? []),
        { OR: [{ visibility: 'PUBLIC' }, { reporterId: user.id }] },
      ];
    } else if (user.role === UserRole.STAFF) {
      where.AND = [
        ...(where.AND ?? []),
        {
          OR: [
            { visibility: 'PUBLIC' },
            { assignedToId: user.id },
            { reporterId: user.id },
          ],
        },
      ];
    } else if (query.visibility) {
      where.visibility = query.visibility;
    }

    if (query.overdue) {
      where.status = { in: ACTIVE_OVERDUE_STATUSES };
      where.nextDueAt = { lt: new Date() };
    }

    if (query.from || query.to) {
      where.createdAt = {
        ...(query.from ? { gte: new Date(query.from) } : {}),
        ...(query.to ? { lte: new Date(query.to) } : {}),
      };
    }

    if (query.search?.trim()) {
      const s = query.search.trim();
      where.AND = [
        ...(where.AND ?? []),
        {
          OR: [
            { title: { contains: s, mode: 'insensitive' } },
            { description: { contains: s, mode: 'insensitive' } },
            { code: { contains: s, mode: 'insensitive' } },
          ],
        },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.report.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          reporter: { select: { id: true, fullName: true, avatarUrl: true } },
          acceptedBy: { select: { id: true, fullName: true, staffTitle: true } },
          assignedTo: { select: { id: true, fullName: true, staffTitle: true } },
        },
      }),
      this.prisma.report.count({ where }),
    ]);

    return {
      data: items,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async getReportById(id: string, user: AuthenticatedUser) {
    const report = await this.prisma.report.findFirst({
      where: {
        id,
        neighborhoodId: user.neighborhoodId,
        deletedAt: null,
      },
      include: {
        reporter: { select: { id: true, fullName: true, avatarUrl: true } },
        acceptedBy: { select: { id: true, fullName: true, staffTitle: true } },
        assignedTo: { select: { id: true, fullName: true, staffTitle: true } },
        statusHistory: {
          orderBy: { createdAt: 'asc' },
          include: {
            changedBy: { select: { id: true, fullName: true, role: true } },
          },
        },
        assignments: {
          orderBy: { assignedAt: 'desc' },
          include: {
            assignee: { select: { id: true, fullName: true, staffTitle: true } },
            assignedBy: { select: { id: true, fullName: true, role: true } },
          },
        },
        evidences: {
          orderBy: { createdAt: 'asc' },
          include: {
            uploader: { select: { id: true, fullName: true, role: true } },
          },
        },
      },
    });

    if (!report) throw new NotFoundException('Không tìm thấy phản ánh');

    if (report.visibility === 'PRIVATE') {
      const allowed =
        report.reporterId === user.id ||
        report.assignedToId === user.id ||
        this.isLeader(user.role);
      if (!allowed) {
        throw new ForbiddenException('Bạn không có quyền xem phản ánh riêng tư này');
      }
    }

    const attachments = await this.prisma.attachment.findMany({
      where: {
        entityType: report.postId ? AttachmentEntityType.POST : AttachmentEntityType.REPORT,
        entityId: report.postId ?? report.id,
      },
    });

    return { ...report, attachments };
  }

  async createReport(dto: CreateReportDto, user: AuthenticatedUser) {
    this.assertValidMediaUrls(dto.mediaUrls);
    const effectivePriority = this.isLeader(user.role)
      ? (dto.priority ?? ReportPriority.NORMAL)
      : ReportPriority.NORMAL;
    const category = dto.category ?? ReportCategory.OTHER;

    const { report, emitAfterCommit } = await this.prisma.$transaction(async (tx) => {
      const code = await this.generateIncidentCode(tx);
      const now = new Date();
      const due = await this.computeNextDue(
        tx,
        user.neighborhoodId,
        category,
        effectivePriority,
        ReportStatus.NEW,
        now,
      );

      const created = await tx.report.create({
        data: {
          code,
          neighborhoodId: user.neighborhoodId,
          reporterId: user.id,
          title: dto.title.trim(),
          description: dto.description.trim(),
          category,
          priority: effectivePriority,
          visibility: dto.visibility ?? 'PUBLIC',
          status: ReportStatus.NEW,
          latitude: dto.latitude,
          longitude: dto.longitude,
          addressText: dto.addressText?.trim(),
          lastActivityAt: now,
          nextDueAt: due.nextDueAt,
          nextDueType: due.nextDueType,
        },
      });

      await tx.reportStatusHistory.create({
        data: {
          reportId: created.id,
          changedById: user.id,
          kind: IncidentHistoryKind.STATUS,
          fromStatus: ReportStatus.NEW,
          toStatus: ReportStatus.NEW,
          note: 'Cư dân gửi phản ánh mới',
          attachmentUrls: dto.mediaUrls ?? [],
        },
      });

      if (dto.mediaUrls?.length) {
        await tx.attachment.createMany({
          data: dto.mediaUrls.map((url) => ({
            uploaderId: user.id,
            entityType: AttachmentEntityType.REPORT,
            entityId: created.id,
            url,
            mimeType: 'image/jpeg',
            fileSize: 0,
          })),
        });
        await tx.reportEvidence.createMany({
          data: dto.mediaUrls.map((url) => ({
            reportId: created.id,
            uploaderId: user.id,
            kind: IncidentEvidenceKind.INITIAL,
            url,
            note: 'Ảnh hiện trường ban đầu',
          })),
        });
      }

      const leaders = await tx.user.findMany({
        where: {
          neighborhoodId: user.neighborhoodId,
          role: { in: [UserRole.LEADER, UserRole.SUPER_ADMIN] },
          status: 'ACTIVE',
          id: { not: user.id },
        },
        select: { id: true },
      });

      const emit = await this.notifyAndEmit(tx, {
        neighborhoodId: user.neighborhoodId,
        recipientIds: leaders.map((l) => l.id),
        type: 'INCIDENT_CREATED',
        title: `Phản ánh mới [${code}]`,
        body: created.title,
        referenceId: created.id,
        event: 'incident.created',
        payload: created,
        isPrivate: created.visibility === 'PRIVATE',
        ownerId: user.id,
      });

      return { report: created, emitAfterCommit: emit };
    });

    emitAfterCommit();
    return report;
  }

  async acceptReport(
    id: string,
    dto: AcceptReportDto,
    user: AuthenticatedUser,
  ) {
    if (!this.isOfficer(user.role)) {
      throw new ForbiddenException('Chỉ Tổ trưởng hoặc Nhân viên mới được tiếp nhận phản ánh');
    }
    const report = await this.ensureReport(id, user.neighborhoodId);
    this.assertValidTransition(report.status as ReportStatus, ReportStatus.ACCEPTED);

    const { updated, emitAfterCommit } = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const due = await this.computeNextDue(
        tx,
        user.neighborhoodId,
        report.category as ReportCategory,
        report.priority as ReportPriority,
        ReportStatus.ACCEPTED,
        now,
      );

      const next = await tx.report.update({
        where: { id },
        data: {
          status: ReportStatus.ACCEPTED,
          acceptedById: user.id,
          acceptedAt: report.acceptedAt ?? now,
          lastActivityAt: now,
          nextDueAt: due.nextDueAt,
          nextDueType: due.nextDueType,
        },
        include: {
          acceptedBy: { select: { id: true, fullName: true, staffTitle: true } },
          assignedTo: { select: { id: true, fullName: true, staffTitle: true } },
        },
      });

      await tx.reportStatusHistory.create({
        data: {
          reportId: id,
          changedById: user.id,
          kind: IncidentHistoryKind.STATUS,
          fromStatus: report.status,
          toStatus: ReportStatus.ACCEPTED,
          note: dto.note?.trim() || 'Tổ trưởng đã tiếp nhận phản ánh',
        },
      });

      const emit = await this.notifyAndEmit(tx, {
        neighborhoodId: user.neighborhoodId,
        recipientIds: [report.reporterId !== user.id ? report.reporterId : ''],
        type: 'INCIDENT_ACCEPTED',
        title: `Phản ánh ${report.code ?? ''} đã được tiếp nhận`,
        body: dto.note?.trim() || `${user.fullName} đã tiếp nhận xử lý.`,
        referenceId: id,
        event: 'incident.accepted',
        payload: next,
        isPrivate: report.visibility === 'PRIVATE',
        ownerId: report.reporterId,
        assigneeId: next.assignedToId,
      });

      return { updated: next, emitAfterCommit: emit };
    });

    emitAfterCommit();
    return updated;
  }

  async assignReport(
    id: string,
    dto: AssignReportDto,
    user: AuthenticatedUser,
  ) {
    if (!this.isLeader(user.role)) {
      throw new ForbiddenException('Chỉ Tổ trưởng hoặc Quản trị viên mới được phân công cán bộ');
    }
    const report = await this.ensureReport(id, user.neighborhoodId);
    const currentStatus = report.status as ReportStatus;

    if (
      currentStatus !== ReportStatus.ACCEPTED &&
      currentStatus !== ReportStatus.REOPENED &&
      currentStatus !== ReportStatus.ASSIGNED &&
      currentStatus !== ReportStatus.IN_PROGRESS
    ) {
      throw new BadRequestException(
        'Vui lòng tiếp nhận phản ánh trước khi phân công cán bộ xử lý',
      );
    }

    const assignee = await this.prisma.user.findFirst({
      where: {
        id: dto.assignedToId,
        neighborhoodId: user.neighborhoodId,
        status: 'ACTIVE',
        role: { in: [UserRole.STAFF, UserRole.LEADER, UserRole.SUPER_ADMIN] },
      },
      select: { id: true, fullName: true },
    });
    if (!assignee) {
      throw new NotFoundException('Không tìm thấy cán bộ hợp lệ trong tổ dân phố');
    }

    const nextStatus =
      currentStatus === ReportStatus.ACCEPTED || currentStatus === ReportStatus.REOPENED
        ? ReportStatus.ASSIGNED
        : currentStatus;

    const { updated, emitAfterCommit } = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const due = await this.computeNextDue(
        tx,
        user.neighborhoodId,
        report.category as ReportCategory,
        report.priority as ReportPriority,
        nextStatus,
        now,
      );

      await tx.reportAssignment.updateMany({
        where: { reportId: id, endedAt: null },
        data: { endedAt: now },
      });

      await tx.reportAssignment.create({
        data: {
          reportId: id,
          assigneeId: dto.assignedToId,
          assignedById: user.id,
          note: dto.note?.trim() || null,
          assignedAt: now,
        },
      });

      const next = await tx.report.update({
        where: { id },
        data: {
          assignedToId: dto.assignedToId,
          assignedAt: report.assignedAt ?? now,
          status: nextStatus,
          lastActivityAt: now,
          nextDueAt: due.nextDueAt,
          nextDueType: due.nextDueType,
        },
        include: {
          acceptedBy: { select: { id: true, fullName: true, staffTitle: true } },
          assignedTo: { select: { id: true, fullName: true, staffTitle: true } },
        },
      });

      await tx.reportStatusHistory.create({
        data: {
          reportId: id,
          changedById: user.id,
          kind: IncidentHistoryKind.ASSIGNMENT,
          fromStatus: report.status,
          toStatus: nextStatus,
          note: dto.note?.trim() || `Phân công xử lý cho ${assignee.fullName}`,
          metadata: { assigneeId: assignee.id, assigneeName: assignee.fullName },
        },
      });

      const emit = await this.notifyAndEmit(tx, {
        neighborhoodId: user.neighborhoodId,
        recipientIds: [
          dto.assignedToId !== user.id ? dto.assignedToId : '',
          report.reporterId !== user.id ? report.reporterId : '',
        ],
        type: 'INCIDENT_ASSIGNED',
        title: `Phản ánh ${report.code ?? ''} đã được phân công`,
        body: `Cán bộ phụ trách: ${assignee.fullName}`,
        referenceId: id,
        event: 'incident.assigned',
        payload: next,
        isPrivate: report.visibility === 'PRIVATE',
        ownerId: report.reporterId,
        assigneeId: dto.assignedToId,
      });

      return { updated: next, emitAfterCommit: emit };
    });

    emitAfterCommit();
    return updated;
  }

  async classifyReport(
    id: string,
    dto: ClassifyReportDto,
    user: AuthenticatedUser,
  ) {
    if (!this.isLeader(user.role)) {
      throw new ForbiddenException('Chỉ Tổ trưởng hoặc Quản trị viên mới được điều chỉnh phân loại');
    }
    const report = await this.ensureReport(id, user.neighborhoodId);
    if (!dto.category && !dto.priority) {
      throw new BadRequestException('Vui lòng chọn danh mục hoặc mức độ ưu tiên mới');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.report.update({
        where: { id },
        data: {
          ...(dto.category ? { category: dto.category } : {}),
          ...(dto.priority ? { priority: dto.priority } : {}),
          lastActivityAt: new Date(),
        },
      });

      await tx.reportStatusHistory.create({
        data: {
          reportId: id,
          changedById: user.id,
          kind: IncidentHistoryKind.CLASSIFICATION,
          fromStatus: report.status,
          toStatus: report.status,
          note:
            dto.note?.trim() ||
            `Điều chỉnh phân loại: ${dto.category ?? report.category} / ${dto.priority ?? report.priority}`,
          metadata: {
            oldCategory: report.category,
            newCategory: next.category,
            oldPriority: report.priority,
            newPriority: next.priority,
          },
        },
      });

      return next;
    });

    return updated;
  }

  async acknowledgeReport(
    id: string,
    dto: AcknowledgeReportDto,
    user: AuthenticatedUser,
  ) {
    const report = await this.ensureReport(id, user.neighborhoodId);
    if (report.assignedToId !== user.id) {
      throw new ForbiddenException('Chỉ cán bộ được phân công mới được xác nhận nhận nhiệm vụ');
    }
    this.assertValidTransition(report.status as ReportStatus, ReportStatus.IN_PROGRESS);

    const { updated, emitAfterCommit } = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const due = await this.computeNextDue(
        tx,
        user.neighborhoodId,
        report.category as ReportCategory,
        report.priority as ReportPriority,
        ReportStatus.IN_PROGRESS,
        now,
      );

      await tx.reportAssignment.updateMany({
        where: { reportId: id, assigneeId: user.id, endedAt: null, acknowledgedAt: null },
        data: { acknowledgedAt: now },
      });

      const next = await tx.report.update({
        where: { id },
        data: {
          status: ReportStatus.IN_PROGRESS,
          lastActivityAt: now,
          nextDueAt: due.nextDueAt,
          nextDueType: due.nextDueType,
        },
        include: {
          acceptedBy: { select: { id: true, fullName: true, staffTitle: true } },
          assignedTo: { select: { id: true, fullName: true, staffTitle: true } },
        },
      });

      await tx.reportStatusHistory.create({
        data: {
          reportId: id,
          changedById: user.id,
          kind: IncidentHistoryKind.STATUS,
          fromStatus: report.status,
          toStatus: ReportStatus.IN_PROGRESS,
          note: dto.note?.trim() || `${user.fullName} đã nhận nhiệm vụ và bắt đầu xử lý`,
        },
      });

      const emit = await this.notifyAndEmit(tx, {
        neighborhoodId: user.neighborhoodId,
        recipientIds: [
          report.reporterId !== user.id ? report.reporterId : '',
          report.acceptedById && report.acceptedById !== user.id ? report.acceptedById : '',
        ],
        type: 'INCIDENT_STATUS_CHANGED',
        title: `Phản ánh ${report.code ?? ''} đang được xử lý`,
        body: dto.note?.trim() || `${user.fullName} đã nhận nhiệm vụ.`,
        referenceId: id,
        event: 'incident.status_changed',
        payload: next,
        isPrivate: report.visibility === 'PRIVATE',
        ownerId: report.reporterId,
        assigneeId: user.id,
      });

      return { updated: next, emitAfterCommit: emit };
    });

    emitAfterCommit();
    return updated;
  }

  async addProgress(
    id: string,
    dto: AddProgressDto,
    user: AuthenticatedUser,
  ) {
    this.assertValidMediaUrls(dto.attachmentUrls);
    const report = await this.ensureReport(id, user.neighborhoodId);

    if (!this.isLeader(user.role) && report.assignedToId !== user.id) {
      throw new ForbiddenException('Chỉ cán bộ phụ trách hoặc Tổ trưởng mới được cập nhật tiến độ');
    }

    if (
      report.status === ReportStatus.CLOSED ||
      report.status === ReportStatus.REJECTED
    ) {
      throw new BadRequestException('Phản ánh đã kết thúc, không thể cập nhật tiến độ');
    }

    const { updated, emitAfterCommit } = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const due = await this.computeNextDue(
        tx,
        user.neighborhoodId,
        report.category as ReportCategory,
        report.priority as ReportPriority,
        report.status as ReportStatus,
        now,
      );

      const next = await tx.report.update({
        where: { id },
        data: {
          lastActivityAt: now,
          nextDueAt: due.nextDueAt,
          nextDueType: due.nextDueType,
        },
        include: {
          assignedTo: { select: { id: true, fullName: true, staffTitle: true } },
        },
      });

      if (dto.attachmentUrls?.length) {
        await tx.reportEvidence.createMany({
          data: dto.attachmentUrls.map((url) => ({
            reportId: id,
            uploaderId: user.id,
            kind: IncidentEvidenceKind.PROGRESS,
            url,
            note: dto.note.trim(),
          })),
        });
      }

      await tx.reportStatusHistory.create({
        data: {
          reportId: id,
          changedById: user.id,
          kind: IncidentHistoryKind.PROGRESS,
          fromStatus: report.status,
          toStatus: report.status,
          note: dto.note.trim(),
          attachmentUrls: dto.attachmentUrls ?? [],
        },
      });

      const emit = await this.notifyAndEmit(tx, {
        neighborhoodId: user.neighborhoodId,
        recipientIds: [report.reporterId !== user.id ? report.reporterId : ''],
        type: 'INCIDENT_PROGRESS_UPDATED',
        title: `Cập nhật tiến độ ${report.code ?? ''}`,
        body: dto.note.trim(),
        referenceId: id,
        event: 'incident.progress_updated',
        payload: next,
        isPrivate: report.visibility === 'PRIVATE',
        ownerId: report.reporterId,
        assigneeId: report.assignedToId,
      });

      return { updated: next, emitAfterCommit: emit };
    });

    emitAfterCommit();
    return updated;
  }

  async addEvidence(
    id: string,
    dto: AddEvidenceDto,
    user: AuthenticatedUser,
  ) {
    this.assertValidMediaUrls([dto.url]);
    const report = await this.ensureReport(id, user.neighborhoodId);

    const canUpload =
      this.isLeader(user.role) ||
      report.assignedToId === user.id ||
      (report.reporterId === user.id && dto.kind === IncidentEvidenceKind.RECHECK);

    if (!canUpload) {
      throw new ForbiddenException('Bạn không có quyền tải lên bằng chứng cho phản ánh này');
    }

    return this.prisma.$transaction(async (tx) => {
      const ev = await tx.reportEvidence.create({
        data: {
          reportId: id,
          uploaderId: user.id,
          kind: dto.kind,
          url: dto.url,
          note: dto.note?.trim() || null,
        },
        include: {
          uploader: { select: { id: true, fullName: true, role: true } },
        },
      });

      await tx.reportStatusHistory.create({
        data: {
          reportId: id,
          changedById: user.id,
          kind: IncidentHistoryKind.EVIDENCE,
          fromStatus: report.status,
          toStatus: report.status,
          note: dto.note?.trim() || `Bổ sung bằng chứng (${dto.kind})`,
          attachmentUrls: [dto.url],
        },
      });

      await tx.report.update({
        where: { id },
        data: { lastActivityAt: new Date() },
      });

      return ev;
    });
  }

  async resolveReport(
    id: string,
    dto: ResolveReportDto,
    user: AuthenticatedUser,
  ) {
    this.assertValidMediaUrls(dto.evidenceUrls);
    const report = await this.ensureReport(id, user.neighborhoodId);

    if (report.assignedToId && report.assignedToId !== user.id && !this.isLeader(user.role)) {
      throw new ForbiddenException('Chỉ cán bộ phụ trách hoặc Tổ trưởng mới được báo hoàn thành');
    }
    if (!this.isOfficer(user.role)) {
      throw new ForbiddenException('Chỉ Tổ trưởng hoặc Nhân viên mới được báo hoàn thành');
    }

    this.assertValidTransition(report.status as ReportStatus, ReportStatus.RESOLVED);

    const { updated, emitAfterCommit } = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const next = await tx.report.update({
        where: { id },
        data: {
          status: ReportStatus.RESOLVED,
          acceptedById: report.acceptedById ?? user.id,
          acceptedAt: report.acceptedAt ?? now,
          assignedToId: report.assignedToId ?? user.id,
          assignedAt: report.assignedAt ?? now,
          resolvedAt: now,
          lastActivityAt: now,
          nextDueAt: null,
          nextDueType: null,
          ...(dto.externalUnit?.trim() ? { externalUnit: dto.externalUnit.trim() } : {}),
        },
        include: {
          acceptedBy: { select: { id: true, fullName: true, staffTitle: true } },
          assignedTo: { select: { id: true, fullName: true, staffTitle: true } },
        },
      });

      if (dto.evidenceUrls?.length) {
        await tx.reportEvidence.createMany({
          data: dto.evidenceUrls.map((url) => ({
            reportId: id,
            uploaderId: user.id,
            kind: IncidentEvidenceKind.RESULT,
            url,
            note: dto.resultNote.trim(),
          })),
        });
      }

      await tx.reportStatusHistory.create({
        data: {
          reportId: id,
          changedById: user.id,
          kind: IncidentHistoryKind.STATUS,
          fromStatus: report.status,
          toStatus: ReportStatus.RESOLVED,
          note: dto.resultNote.trim(),
          attachmentUrls: dto.evidenceUrls ?? [],
          metadata: dto.externalUnit?.trim()
            ? { externalUnit: dto.externalUnit.trim() }
            : undefined,
        },
      });

      const leaders = await tx.user.findMany({
        where: {
          neighborhoodId: user.neighborhoodId,
          role: { in: [UserRole.LEADER, UserRole.SUPER_ADMIN] },
          status: 'ACTIVE',
          id: { not: user.id },
        },
        select: { id: true },
      });

      const emit = await this.notifyAndEmit(tx, {
        neighborhoodId: user.neighborhoodId,
        recipientIds: [
          report.reporterId !== user.id ? report.reporterId : '',
          ...leaders.map((l) => l.id),
        ],
        type: 'INCIDENT_RESOLVED',
        title: `Phản ánh ${report.code ?? ''} đã báo hoàn thành`,
        body: dto.resultNote.trim(),
        referenceId: id,
        event: 'incident.resolved',
        payload: next,
        isPrivate: report.visibility === 'PRIVATE',
        ownerId: report.reporterId,
        assigneeId: next.assignedToId,
      });

      return { updated: next, emitAfterCommit: emit };
    });

    emitAfterCommit();
    return updated;
  }

  async confirmClosure(
    id: string,
    dto: ConfirmClosureDto,
    user: AuthenticatedUser,
  ) {
    const report = await this.ensureReport(id, user.neighborhoodId);
    if (!this.isLeader(user.role) && report.reporterId !== user.id) {
      throw new ForbiddenException('Chỉ người gửi phản ánh hoặc Tổ trưởng mới được xác nhận đóng');
    }
    this.assertValidTransition(report.status as ReportStatus, ReportStatus.CLOSED);

    const { updated, emitAfterCommit } = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const next = await tx.report.update({
        where: { id },
        data: {
          status: ReportStatus.CLOSED,
          closedAt: now,
          lastActivityAt: now,
          nextDueAt: null,
          nextDueType: null,
          ...(dto.rating !== undefined ? { residentRating: dto.rating } : {}),
          ...(dto.feedback?.trim() ? { residentFeedback: dto.feedback.trim() } : {}),
        },
        include: {
          acceptedBy: { select: { id: true, fullName: true, staffTitle: true } },
          assignedTo: { select: { id: true, fullName: true, staffTitle: true } },
        },
      });

      await tx.reportStatusHistory.create({
        data: {
          reportId: id,
          changedById: user.id,
          kind: IncidentHistoryKind.STATUS,
          fromStatus: report.status,
          toStatus: ReportStatus.CLOSED,
          note:
            dto.feedback?.trim() ||
            (dto.rating ? `Đã xác nhận hoàn thành (${dto.rating}/5 sao)` : 'Đã xác nhận kết quả và đóng phản ánh'),
        },
      });

      const emit = await this.notifyAndEmit(tx, {
        neighborhoodId: user.neighborhoodId,
        recipientIds: [
          report.reporterId !== user.id ? report.reporterId : '',
          report.assignedToId && report.assignedToId !== user.id ? report.assignedToId : '',
        ],
        type: 'INCIDENT_CLOSED',
        title: `Phản ánh ${report.code ?? ''} đã được xác nhận hoàn thành`,
        body: dto.feedback?.trim() || report.title,
        referenceId: id,
        event: 'incident.closed',
        payload: next,
        isPrivate: report.visibility === 'PRIVATE',
        ownerId: report.reporterId,
        assigneeId: report.assignedToId,
      });

      return { updated: next, emitAfterCommit: emit };
    });

    emitAfterCommit();
    return updated;
  }

  async reopenReport(
    id: string,
    dto: ReopenReportDto,
    user: AuthenticatedUser,
  ) {
    this.assertValidMediaUrls(dto.evidenceUrls);
    const report = await this.ensureReport(id, user.neighborhoodId);
    const current = report.status as ReportStatus;

    if (current === ReportStatus.CLOSED && !this.isLeader(user.role)) {
      throw new ForbiddenException('Chỉ Tổ trưởng mới được mở lại phản ánh đã đóng');
    }
    if (current === ReportStatus.RESOLVED && !this.isLeader(user.role) && report.reporterId !== user.id) {
      throw new ForbiddenException('Chỉ người gửi phản ánh hoặc Tổ trưởng mới được yêu cầu kiểm tra lại');
    }

    this.assertValidTransition(current, ReportStatus.REOPENED);

    const { updated, emitAfterCommit } = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const due = await this.computeNextDue(
        tx,
        user.neighborhoodId,
        report.category as ReportCategory,
        report.priority as ReportPriority,
        ReportStatus.REOPENED,
        now,
      );

      const next = await tx.report.update({
        where: { id },
        data: {
          status: ReportStatus.REOPENED,
          lastActivityAt: now,
          nextDueAt: due.nextDueAt,
          nextDueType: due.nextDueType,
        },
        include: {
          acceptedBy: { select: { id: true, fullName: true, staffTitle: true } },
          assignedTo: { select: { id: true, fullName: true, staffTitle: true } },
        },
      });

      if (dto.evidenceUrls?.length) {
        await tx.reportEvidence.createMany({
          data: dto.evidenceUrls.map((url) => ({
            reportId: id,
            uploaderId: user.id,
            kind: IncidentEvidenceKind.RECHECK,
            url,
            note: dto.reason.trim(),
          })),
        });
      }

      await tx.reportStatusHistory.create({
        data: {
          reportId: id,
          changedById: user.id,
          kind: IncidentHistoryKind.STATUS,
          fromStatus: current,
          toStatus: ReportStatus.REOPENED,
          note: dto.reason.trim(),
          attachmentUrls: dto.evidenceUrls ?? [],
        },
      });

      const leaders = await tx.user.findMany({
        where: {
          neighborhoodId: user.neighborhoodId,
          role: { in: [UserRole.LEADER, UserRole.SUPER_ADMIN] },
          status: 'ACTIVE',
          id: { not: user.id },
        },
        select: { id: true },
      });

      const emit = await this.notifyAndEmit(tx, {
        neighborhoodId: user.neighborhoodId,
        recipientIds: [
          report.assignedToId && report.assignedToId !== user.id ? report.assignedToId : '',
          ...leaders.map((l) => l.id),
        ],
        type: 'INCIDENT_REOPENED',
        title: `Yêu cầu kiểm tra lại ${report.code ?? ''}`,
        body: dto.reason.trim(),
        referenceId: id,
        event: 'incident.reopened',
        payload: next,
        isPrivate: report.visibility === 'PRIVATE',
        ownerId: report.reporterId,
        assigneeId: report.assignedToId,
      });

      return { updated: next, emitAfterCommit: emit };
    });

    emitAfterCommit();
    return updated;
  }

  async addCorrection(
    id: string,
    dto: AddCorrectionDto,
    user: AuthenticatedUser,
  ) {
    if (!this.isLeader(user.role)) {
      throw new ForbiddenException('Chỉ Tổ trưởng hoặc Quản trị viên mới được ghi nhận đính chính');
    }
    const report = await this.ensureReport(id, user.neighborhoodId);

    return this.prisma.reportStatusHistory.create({
      data: {
        reportId: id,
        changedById: user.id,
        kind: IncidentHistoryKind.CORRECTION,
        fromStatus: report.status,
        toStatus: report.status,
        note: dto.note.trim(),
        metadata: dto.targetHistoryId ? { targetHistoryId: dto.targetHistoryId } : undefined,
      },
      include: {
        changedBy: { select: { id: true, fullName: true, role: true } },
      },
    });
  }

  async updateStatus(
    id: string,
    dto: UpdateReportStatusDto,
    user: AuthenticatedUser,
  ) {
    const report = await this.ensureReport(id, user.neighborhoodId);

    if (dto.status === ReportStatus.REJECTED) {
      if (!this.isLeader(user.role)) {
        throw new ForbiddenException('Chỉ Tổ trưởng hoặc Quản trị viên mới được từ chối phản ánh');
      }
      if (!dto.reason?.trim() && !dto.note?.trim()) {
        throw new BadRequestException('Bắt buộc nhập lý do khi từ chối phản ánh');
      }
    }

    if (dto.status === ReportStatus.PENDING && !this.isOfficer(user.role)) {
      throw new ForbiddenException('Chỉ Tổ trưởng hoặc Nhân viên mới được chuyển trạng thái chờ tiếp nhận');
    }

    if (dto.status === ReportStatus.WAITING_EXTERNAL && !dto.externalUnit?.trim()) {
      throw new BadRequestException('Vui lòng ghi rõ tên đơn vị bên ngoài đang chờ phối hợp');
    }

    if (user.role === UserRole.STAFF && report.assignedToId && report.assignedToId !== user.id) {
      throw new ForbiddenException('Chỉ cán bộ được phân công mới được cập nhật phản ánh này');
    }

    this.assertValidTransition(report.status as ReportStatus, dto.status);

    const reasonOrNote = dto.reason?.trim() || dto.note?.trim();

    const { updated, emitAfterCommit } = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const due =
        dto.status === ReportStatus.REJECTED
          ? { nextDueAt: null, nextDueType: null }
          : await this.computeNextDue(
              tx,
              user.neighborhoodId,
              report.category as ReportCategory,
              report.priority as ReportPriority,
              dto.status,
              now,
            );

      const next = await tx.report.update({
        where: { id },
        data: {
          status: dto.status,
          ...(dto.status === ReportStatus.IN_PROGRESS
            ? {
                acceptedById: report.acceptedById ?? user.id,
                acceptedAt: report.acceptedAt ?? now,
                assignedToId: report.assignedToId ?? user.id,
                assignedAt: report.assignedAt ?? now,
              }
            : {}),
          lastActivityAt: now,
          nextDueAt: due.nextDueAt,
          nextDueType: due.nextDueType,
          ...(dto.status === ReportStatus.WAITING_EXTERNAL && dto.externalUnit?.trim()
            ? { externalUnit: dto.externalUnit.trim() }
            : {}),
          ...(dto.status === ReportStatus.REJECTED
            ? { rejectionReason: reasonOrNote }
            : {}),
        },
        include: {
          acceptedBy: { select: { id: true, fullName: true, staffTitle: true } },
          assignedTo: { select: { id: true, fullName: true, staffTitle: true } },
        },
      });

      await tx.reportStatusHistory.create({
        data: {
          reportId: id,
          changedById: user.id,
          kind: IncidentHistoryKind.STATUS,
          fromStatus: report.status,
          toStatus: dto.status,
          note:
            dto.status === ReportStatus.WAITING_EXTERNAL
              ? `Đang chờ đơn vị phối hợp: ${dto.externalUnit?.trim()}${reasonOrNote ? ` (${reasonOrNote})` : ''}`
              : reasonOrNote,
        },
      });

      const emit = await this.notifyAndEmit(tx, {
        neighborhoodId: user.neighborhoodId,
        recipientIds: [report.reporterId !== user.id ? report.reporterId : ''],
        type: 'INCIDENT_STATUS_CHANGED',
        title: `Cập nhật phản ánh ${report.code ?? ''}: ${dto.status}`,
        body: reasonOrNote || report.title,
        referenceId: id,
        event: 'incident.status_changed',
        payload: next,
        isPrivate: report.visibility === 'PRIVATE',
        ownerId: report.reporterId,
        assigneeId: next.assignedToId,
      });

      return { updated: next, emitAfterCommit: emit };
    });

    await this.auditService.log({
      neighborhoodId: user.neighborhoodId,
      actorId: user.id,
      action: 'UPDATE_REPORT_STATUS',
      resource: 'REPORTS',
      resourceId: id,
      oldData: { status: report.status },
      newData: { status: dto.status, externalUnit: dto.externalUnit },
    });

    emitAfterCommit();
    return updated;
  }

  // ==========================================
  // SLA & THỐNG KÊ MINH BẠCH (P09)
  // ==========================================

  async getSlaConfigs(user: AuthenticatedUser) {
    return this.prisma.incidentSlaConfig.findMany({
      where: { neighborhoodId: user.neighborhoodId, isActive: true },
      orderBy: [{ category: 'asc' }, { priority: 'asc' }],
    });
  }

  async upsertSlaConfig(dto: UpsertSlaConfigDto, user: AuthenticatedUser) {
    if (!this.isLeader(user.role)) {
      throw new ForbiddenException('Chỉ Tổ trưởng hoặc Quản trị viên mới được cấu hình SLA');
    }
    const existing = await this.prisma.incidentSlaConfig.findFirst({
      where: {
        neighborhoodId: user.neighborhoodId,
        category: dto.category ?? null,
        priority: dto.priority ?? null,
      },
    });
    if (existing) {
      return this.prisma.incidentSlaConfig.update({
        where: { id: existing.id },
        data: {
          acceptHours: dto.acceptHours ?? existing.acceptHours,
          assignHours: dto.assignHours ?? existing.assignHours,
          progressUpdateHours: dto.progressUpdateHours ?? existing.progressUpdateHours,
          resolveHours: dto.resolveHours ?? existing.resolveHours,
          isActive: dto.isActive ?? existing.isActive,
        },
      });
    }
    return this.prisma.incidentSlaConfig.create({
      data: {
        neighborhoodId: user.neighborhoodId,
        category: dto.category ?? null,
        priority: dto.priority ?? null,
        acceptHours: dto.acceptHours ?? null,
        assignHours: dto.assignHours ?? null,
        progressUpdateHours: dto.progressUpdateHours ?? null,
        resolveHours: dto.resolveHours ?? null,
        isActive: dto.isActive ?? true,
      },
    });
  }

  async checkOverdueReports(neighborhoodId?: string) {
    const now = new Date();
    const sixHoursAgo = new Date(now.getTime() - 6 * 3600 * 1000);
    const overdueList = await this.prisma.report.findMany({
      where: {
        ...(neighborhoodId ? { neighborhoodId } : {}),
        deletedAt: null,
        status: { in: ACTIVE_OVERDUE_STATUSES },
        nextDueAt: { lt: now },
      },
      include: {
        statusHistory: {
          where: { kind: IncidentHistoryKind.REMINDER, createdAt: { gte: sixHoursAgo } },
          take: 1,
        },
      },
    });

    let remindedCount = 0;
    for (const r of overdueList) {
      if (r.statusHistory.length > 0) continue;

      const leaders = await this.prisma.user.findMany({
        where: {
          neighborhoodId: r.neighborhoodId,
          role: { in: [UserRole.LEADER, UserRole.SUPER_ADMIN] },
          status: 'ACTIVE',
        },
        select: { id: true },
      });

      const recipients = Array.from(
        new Set([r.assignedToId || '', ...leaders.map((l) => l.id)].filter(Boolean)),
      );

      await this.prisma.$transaction(async (tx) => {
        await tx.reportStatusHistory.create({
          data: {
            reportId: r.id,
            changedById: r.assignedToId || leaders[0]?.id || r.reporterId,
            kind: IncidentHistoryKind.REMINDER,
            fromStatus: r.status,
            toStatus: r.status,
            note: `Nhắc nhở quá hạn bước ${r.nextDueType || 'XỬ LÝ'}`,
          },
        });
        for (const uid of recipients) {
          await tx.notification.create({
            data: {
              userId: uid,
              type: 'INCIDENT_OVERDUE',
              title: `Quá hạn cập nhật [${r.code ?? ''}]`,
              body: r.title,
              referenceId: r.id,
            },
          });
        }
      });

      remindedCount++;
    }

    return { checked: overdueList.length, remindedCount };
  }

  async getStatistics(user: AuthenticatedUser) {
    const baseWhere = { neighborhoodId: user.neighborhoodId, deletedAt: null };
    const now = new Date();

    const [
      total,
      groupedStatuses,
      groupedCategories,
      overdueCount,
      slaCount,
      completedReports,
    ] = await Promise.all([
      this.prisma.report.count({ where: baseWhere }),
      this.prisma.report.groupBy({
        by: ['status'],
        where: baseWhere,
        _count: { _all: true },
      }),
      this.prisma.report.groupBy({
        by: ['category'],
        where: baseWhere,
        _count: { _all: true },
      }),
      this.prisma.report.count({
        where: {
          ...baseWhere,
          status: { in: ACTIVE_OVERDUE_STATUSES },
          nextDueAt: { lt: now },
        },
      }),
      this.prisma.incidentSlaConfig.count({
        where: { neighborhoodId: user.neighborhoodId, isActive: true },
      }),
      this.prisma.report.findMany({
        where: baseWhere,
        select: { createdAt: true, acceptedAt: true, resolvedAt: true },
      }),
    ]);

    const statusCount: Record<string, number> = {};
    for (const row of groupedStatuses) {
      statusCount[row.status] = row._count._all;
    }

    const acceptedCount =
      (statusCount[ReportStatus.ACCEPTED] ?? 0) +
      (statusCount[ReportStatus.ASSIGNED] ?? 0) +
      (statusCount[ReportStatus.IN_PROGRESS] ?? 0) +
      (statusCount[ReportStatus.WAITING_EXTERNAL] ?? 0) +
      (statusCount[ReportStatus.RESOLVED] ?? 0) +
      (statusCount[ReportStatus.CLOSED] ?? 0) +
      (statusCount[ReportStatus.REOPENED] ?? 0);

    const inProgressCount =
      (statusCount[ReportStatus.ASSIGNED] ?? 0) +
      (statusCount[ReportStatus.IN_PROGRESS] ?? 0) +
      (statusCount[ReportStatus.REOPENED] ?? 0);

    const waitingExternalCount = statusCount[ReportStatus.WAITING_EXTERNAL] ?? 0;
    const completedCount =
      (statusCount[ReportStatus.RESOLVED] ?? 0) +
      (statusCount[ReportStatus.CLOSED] ?? 0);

    const completionRate = total > 0 ? Math.round((completedCount / total) * 100) : 0;

    const acceptDiffs = completedReports
      .filter((r) => r.acceptedAt)
      .map((r) => (r.acceptedAt!.getTime() - r.createdAt.getTime()) / 3600000);
    const resolveDiffs = completedReports
      .filter((r) => r.resolvedAt)
      .map((r) => (r.resolvedAt!.getTime() - r.createdAt.getTime()) / 3600000);

    const avgAcceptHours =
      acceptDiffs.length > 0
        ? Number((acceptDiffs.reduce((a, b) => a + b, 0) / acceptDiffs.length).toFixed(1))
        : null;
    const avgResolveHours =
      resolveDiffs.length > 0
        ? Number((resolveDiffs.reduce((a, b) => a + b, 0) / resolveDiffs.length).toFixed(1))
        : null;

    return {
      total,
      acceptedCount,
      inProgressCount,
      waitingExternalCount,
      completedCount,
      overdueCount,
      completionRate,
      avgAcceptHours,
      avgResolveHours,
      slaConfigured: slaCount > 0,
      byStatus: statusCount,
      byCategory: groupedCategories.map((c) => ({
        category: c.category,
        count: c._count._all,
      })),
    };
  }

  async getLeaderboard(user: AuthenticatedUser) {
    const now = new Date();
    const day = now.getDay(); // 0 = CN, 1 = T2 ...
    const diffToMonday = day === 0 ? 6 : day - 1;
    const weekStart = new Date(now);
    weekStart.setHours(0, 0, 0, 0);
    weekStart.setDate(weekStart.getDate() - diffToMonday);

    const visibilityWhere =
      this.isLeader(user.role)
        ? {}
        : user.role === UserRole.STAFF
          ? {
              OR: [
                { visibility: 'PUBLIC' as const },
                { reporterId: user.id },
                { assignedToId: user.id },
              ],
            }
          : {
              OR: [{ visibility: 'PUBLIC' as const }, { reporterId: user.id }],
            };

    const [weeklyGrouped, resolvedIncidents] = await Promise.all([
      this.prisma.report.groupBy({
        by: ['reporterId'],
        where: {
          neighborhoodId: user.neighborhoodId,
          deletedAt: null,
          createdAt: { gte: weekStart },
        },
        _count: { _all: true },
        orderBy: { _count: { reporterId: 'desc' } },
        take: 10,
      }),
      this.prisma.report.findMany({
        where: {
          neighborhoodId: user.neighborhoodId,
          deletedAt: null,
          status: { in: [ReportStatus.RESOLVED, ReportStatus.CLOSED] },
          ...visibilityWhere,
        },
        orderBy: [{ resolvedAt: 'desc' }, { updatedAt: 'desc' }],
        take: 30,
        include: {
          reporter: {
            select: { id: true, fullName: true, avatarUrl: true, role: true, staffTitle: true },
          },
          assignedTo: {
            select: { id: true, fullName: true, staffTitle: true },
          },
          evidences: {
            where: { kind: { in: [IncidentEvidenceKind.RESULT, IncidentEvidenceKind.INITIAL] } },
            orderBy: { createdAt: 'desc' },
            take: 2,
          },
        },
      }),
    ]);

    const reporterIds = weeklyGrouped.map((g) => g.reporterId);
    const [reporters, resolvedByReporter] = await Promise.all([
      reporterIds.length
        ? this.prisma.user.findMany({
            where: { id: { in: reporterIds } },
            select: { id: true, fullName: true, avatarUrl: true, role: true, staffTitle: true },
          })
        : Promise.resolve([]),
      reporterIds.length
        ? this.prisma.report.groupBy({
            by: ['reporterId'],
            where: {
              neighborhoodId: user.neighborhoodId,
              deletedAt: null,
              reporterId: { in: reporterIds },
              status: { in: [ReportStatus.RESOLVED, ReportStatus.CLOSED] },
            },
            _count: { _all: true },
          })
        : Promise.resolve([]),
    ]);

    const userMap = new Map<string, (typeof reporters)[number]>(
      reporters.map((u) => [u.id, u]),
    );
    const resolvedMap = new Map<string, number>(
      resolvedByReporter.map((r) => [r.reporterId, r._count._all]),
    );

    const topReportersThisWeek = weeklyGrouped.map((row, idx) => {
      const u = userMap.get(row.reporterId);
      return {
        rank: idx + 1,
        userId: row.reporterId,
        fullName: u?.fullName ?? 'Cư dân',
        avatarUrl: u?.avatarUrl ?? null,
        role: u?.role ?? UserRole.RESIDENT,
        staffTitle: u?.staffTitle ?? null,
        weeklyCount: row._count._all,
        resolvedCount: resolvedMap.get(row.reporterId) ?? 0,
      };
    });

    return {
      weekStart: weekStart.toISOString(),
      topReportersThisWeek,
      resolvedIncidents,
    };
  }

  async getOverdueReports(user: AuthenticatedUser) {
    return this.prisma.report.findMany({
      where: {
        neighborhoodId: user.neighborhoodId,
        deletedAt: null,
        status: { in: ACTIVE_OVERDUE_STATUSES },
        nextDueAt: { lt: new Date() },
      },
      orderBy: { nextDueAt: 'asc' },
      select: {
        id: true,
        code: true,
        title: true,
        category: true,
        priority: true,
        status: true,
        nextDueAt: true,
        nextDueType: true,
        assignedTo: { select: { id: true, fullName: true, staffTitle: true } },
      },
    });
  }

  async getProcessingPerformance(user: AuthenticatedUser) {
    const stats = await this.getStatistics(user);
    const byStaff = await this.prisma.report.groupBy({
      by: ['assignedToId', 'status'],
      where: {
        neighborhoodId: user.neighborhoodId,
        deletedAt: null,
        assignedToId: { not: null },
      },
      _count: { _all: true },
    });

    const staffIds = Array.from(
      new Set(byStaff.map((r) => r.assignedToId).filter((x): x is string => Boolean(x))),
    );
    const staffUsers = staffIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: staffIds } },
          select: { id: true, fullName: true, staffTitle: true },
        })
      : [];
    const userMap = new Map(staffUsers.map((u) => [u.id, u]));

    const staffMap = new Map<
      string,
      { staffId: string; fullName: string; staffTitle?: string | null; total: number; completed: number }
    >();
    for (const row of byStaff) {
      if (!row.assignedToId) continue;
      const u = userMap.get(row.assignedToId);
      const curr = staffMap.get(row.assignedToId) ?? {
        staffId: row.assignedToId,
        fullName: u?.fullName ?? 'Cán bộ',
        staffTitle: u?.staffTitle ?? null,
        total: 0,
        completed: 0,
      };
      curr.total += row._count._all;
      if (row.status === ReportStatus.RESOLVED || row.status === ReportStatus.CLOSED) {
        curr.completed += row._count._all;
      }
      staffMap.set(row.assignedToId, curr);
    }

    return {
      ...stats,
      staffPerformance: Array.from(staffMap.values()),
    };
  }

  private async ensureReport(id: string, neighborhoodId: string) {
    const report = await this.prisma.report.findFirst({
      where: { id, neighborhoodId, deletedAt: null },
    });
    if (!report) throw new NotFoundException('Không tìm thấy phản ánh');
    return report;
  }

  private assertValidTransition(from: ReportStatus, to: ReportStatus) {
    if (from === to) return;
    const allowed = ALLOWED_TRANSITIONS[from] ?? [];
    if (!allowed.includes(to)) {
      throw new BadRequestException(
        `Không thể chuyển trạng thái phản ánh từ ${from} sang ${to}`,
      );
    }
  }
}
