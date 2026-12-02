import * as assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  IncidentEvidenceKind,
  PostType,
  ReportCategory,
  ReportPriority,
  ReportStatus,
  ReportVisibility,
  UserRole,
} from '@todanpho/shared';
import { PrismaService } from '../src/database/prisma.service';
import { AiIncidentAnalysisService } from '../src/modules/ai/ai-incident-analysis.service';
import { FeedService } from '../src/modules/feed/feed.service';
import { ReportsService } from '../src/modules/reports/reports.service';

async function run() {
  const prisma = new PrismaService();
  await prisma.$connect();

  const createdPostIds: string[] = [];
  const createdReportIds: string[] = [];
  const createdNotifIdsBefore = new Set(
    (await prisma.notification.findMany({ select: { id: true } })).map((n) => n.id),
  );

  const mockGateway: any = {
    emitted: [] as Array<{ event: string; payload: any; options?: any }>,
    emitFeedEvent(_nid: string, event: string, payload: any, options?: any) {
      this.emitted.push({ event, payload, options });
    },
    emitToUser(userId: string, event: string, payload: any) {
      this.emitted.push({ event: `user:${userId}:${event}`, payload });
    },
  };
  const mockAudit: any = { log: async () => {} };

  const aiService = new AiIncidentAnalysisService();
  const feedService = new FeedService(prisma, mockGateway);
  const reportsService = new ReportsService(prisma, mockAudit, mockGateway);

  try {
    const users = await prisma.user.findMany({
      where: { status: 'ACTIVE' },
      take: 10,
    });
    const leader = users.find((u) => u.role === 'LEADER');
    const staff = users.find((u) => u.role === 'STAFF');
    const residents = users.filter((u) => u.role === 'RESIDENT');
    assert.ok(leader && staff && residents.length >= 2, 'Cần dữ liệu seed leader, staff và >= 2 resident');

    const residentA = residents[0];
    const residentB = residents[1];

    const ctxResidentA = {
      userId: residentA.id,
      neighborhoodId: residentA.neighborhoodId,
      role: UserRole.RESIDENT,
    };
    const authResidentA: any = {
      id: residentA.id,
      neighborhoodId: residentA.neighborhoodId,
      role: UserRole.RESIDENT,
      phoneNumber: residentA.phoneNumber,
      fullName: residentA.fullName,
    };
    const authResidentB: any = {
      id: residentB.id,
      neighborhoodId: residentB.neighborhoodId,
      role: UserRole.RESIDENT,
      phoneNumber: residentB.phoneNumber,
      fullName: residentB.fullName,
    };
    const ctxLeader = {
      userId: leader.id,
      neighborhoodId: leader.neighborhoodId,
      role: UserRole.LEADER,
    };
    const authLeader: any = {
      id: leader.id,
      neighborhoodId: leader.neighborhoodId,
      role: UserRole.LEADER,
      phoneNumber: leader.phoneNumber,
      fullName: leader.fullName,
    };
    const authStaff: any = {
      id: staff.id,
      neighborhoodId: staff.neighborhoodId,
      role: UserRole.STAFF,
      phoneNumber: staff.phoneNumber,
      fullName: staff.fullName,
    };

    // 1. AI validation: nhiều vấn đề + ảnh mờ + định dạng sai + AI không sẵn sàng
    const multiResult = aiService.validateAnalysisOutput({
      imageQuality: 'CLEAR',
      detectedIssues: [
        {
          category: 'ROAD',
          title: 'Ổ gà trên mặt đường',
          description: 'Mặt đường có dấu hiệu bong tróc tạo thành ổ gà.',
          confidence: 0.91,
          suggestedSeverity: 'MEDIUM',
        },
        {
          category: 'INVALID_ENUM',
          title: 'Rác thải ven đường',
          description: 'Có túi rác tập kết cạnh lề đường.',
          confidence: 1.5,
          suggestedSeverity: 'LOW',
        },
      ],
      additionalQuestions: ['Vị trí này nằm ở đâu?'],
    });
    assert.equal(multiResult.success, true);
    assert.equal(multiResult.detectedIssues.length, 2);
    assert.equal(multiResult.detectedIssues[1].category, ReportCategory.OTHER);
    assert.equal(multiResult.detectedIssues[1].confidence, 1);
    assert.equal(multiResult.requiresRetake, false);

    const blurryResult = aiService.validateAnalysisOutput({
      imageQuality: 'BLURRY',
      qualityReason: 'Ảnh bị nhòe',
      detectedIssues: [],
    });
    assert.equal(blurryResult.requiresRetake, true);

    await assert.rejects(
      () => aiService.analyzeImage({ imageBase64: 'YWJj', mimeType: 'text/plain' }),
      BadRequestException,
    );

    // 2. Người dân bỏ chọn 1 vấn đề & tạo bản nháp từ vấn đề đã xác nhận
    const confirmedOnly = [multiResult.detectedIssues[0]];
    const draft = await aiService.generateDraft({
      confirmedIssues: confirmedOnly,
      locationName: 'Ngõ 12, Nơ Trang Long',
      userNote: 'Gần số nhà 24',
      hasPhoto: true,
    });
    assert.ok(draft.title.length > 0 && draft.content.length > 0);

    // 3. Người dân chỉnh sửa và xác nhận đăng phản ánh CÔNG KHAI
    const editedTitle = '[TEST] ' + draft.title;
    const editedContent = draft.content + ' (Đã kiểm tra lại nội dung)';
    const publicPost = await feedService.createPost(
      {
        type: PostType.INCIDENT,
        title: editedTitle,
        content: editedContent,
        locationName: 'Ngõ 12, Nơ Trang Long',
        mediaUrls: ['/uploads/test-incident.jpg'],
        incidentCategory: ReportCategory.ROAD,
        incidentPriority: ReportPriority.URGENT, // Resident không thể tự ép URGENT -> backend ép NORMAL
        incidentVisibility: ReportVisibility.PUBLIC,
        aiAnalysis: { confirmedIssues: confirmedOnly },
      },
      ctxResidentA,
    );
    createdPostIds.push(publicPost.id);
    assert.ok(publicPost.incidentReport?.id);
    createdReportIds.push(publicPost.incidentReport.id);
    assert.ok(publicPost.incidentReport.code?.startsWith('SC-'));
    assert.equal(publicPost.incidentReport.priority, ReportPriority.NORMAL);

    const publicFeedB = await feedService.getPosts({ page: 1, limit: 30 }, {
      userId: residentB.id,
      neighborhoodId: residentB.neighborhoodId,
      role: UserRole.RESIDENT,
    });
    assert.ok(publicFeedB.data.some((p: any) => p.id === publicPost.id));

    // 4. Phản ánh RIÊNG TƯ không lộ cho cư dân khác hoặc cán bộ chưa được phân công
    const privatePost = await feedService.createPost(
      {
        type: PostType.INCIDENT,
        title: '[TEST PRIVATE] Mất an ninh trật tự',
        content: 'Nội dung phản ánh riêng tư cần bảo mật danh tính.',
        incidentCategory: ReportCategory.SECURITY,
        incidentVisibility: ReportVisibility.PRIVATE,
      },
      ctxResidentA,
    );
    createdPostIds.push(privatePost.id);
    const privateReportId = privatePost.incidentReport!.id;
    createdReportIds.push(privateReportId);

    await assert.rejects(
      () => reportsService.getReportById(privateReportId, authResidentB),
      ForbiddenException,
    );
    await assert.rejects(
      () => reportsService.getReportById(privateReportId, authStaff),
      ForbiddenException,
    );
    const leaderCanSeePrivate = await reportsService.getReportById(privateReportId, authLeader);
    assert.equal(leaderCanSeePrivate.id, privateReportId);

    // 5. Người không có quyền không thể tiếp nhận/phân công/cập nhật, cán bộ không thể sửa nội dung gốc
    const pubReportId = publicPost.incidentReport.id;
    await assert.rejects(
      () => reportsService.acceptReport(pubReportId, {}, authResidentB),
      ForbiddenException,
    );
    await assert.rejects(
      () =>
        reportsService.assignReport(
          pubReportId,
          { assignedToId: staff.id },
          authStaff,
        ),
      ForbiddenException,
    );
    await assert.rejects(
      () =>
        feedService.updatePost(
          publicPost.id,
          { content: 'Cán bộ tự sửa nội dung dân' },
          ctxLeader,
        ),
      ForbiddenException,
    );

    // 6. Workflow đầy đủ: Tiếp nhận -> Phân công -> Nhận nhiệm vụ -> Tiến độ -> Bằng chứng -> Hoàn thành -> Mở lại -> Hoàn thành -> Đóng -> Đính chính
    const accepted = await reportsService.acceptReport(
      pubReportId,
      { note: 'Tổ trưởng đã tiếp nhận' },
      authLeader,
    );
    assert.equal(accepted.status, ReportStatus.ACCEPTED);

    const assigned = await reportsService.assignReport(
      pubReportId,
      { assignedToId: staff.id, note: 'Giao cán bộ địa bàn kiểm tra' },
      authLeader,
    );
    assert.equal(assigned.status, ReportStatus.ASSIGNED);
    assert.equal(assigned.assignedToId, staff.id);

    const acked = await reportsService.acknowledgeReport(pubReportId, {}, authStaff);
    assert.equal(acked.status, ReportStatus.IN_PROGRESS);

    await reportsService.addProgress(
      pubReportId,
      { note: 'Đã rào chắn tạm thời', attachmentUrls: ['/uploads/test-progress.jpg'] },
      authStaff,
    );
    await reportsService.addEvidence(
      pubReportId,
      { kind: IncidentEvidenceKind.PROGRESS, url: '/uploads/test-ev.jpg', note: 'Ảnh hiện trường' },
      authStaff,
    );

    const resolved1 = await reportsService.resolveReport(
      pubReportId,
      { resultNote: 'Đã vá tạm mặt đường', evidenceUrls: ['/uploads/test-result.jpg'] },
      authStaff,
    );
    assert.equal(resolved1.status, ReportStatus.RESOLVED);

    // Người dân yêu cầu kiểm tra lại
    const reopened = await reportsService.reopenReport(
      pubReportId,
      { reason: 'Trời mưa vẫn còn đọng nước, đề nghị kiểm tra lại' },
      authResidentA,
    );
    assert.equal(reopened.status, ReportStatus.REOPENED);

    await reportsService.updateStatus(
      pubReportId,
      { status: ReportStatus.IN_PROGRESS, note: 'Kiểm tra xử lý bổ sung' },
      authStaff,
    );
    await reportsService.resolveReport(
      pubReportId,
      { resultNote: 'Đã xử lý dứt điểm thoát nước và mặt đường' },
      authStaff,
    );

    const closed = await reportsService.confirmClosure(
      pubReportId,
      { rating: 5, feedback: 'Xử lý nhanh, minh bạch' },
      authResidentA,
    );
    assert.equal(closed.status, ReportStatus.CLOSED);
    assert.equal(closed.residentRating, 5);

    await reportsService.addCorrection(
      pubReportId,
      { note: 'Đính chính: phối hợp thêm Đội duy tu số 1' },
      authLeader,
    );

    const detail = await reportsService.getReportById(pubReportId, authResidentA);
    assert.ok(detail.statusHistory.length >= 10, 'Lịch sử xử lý phải ghi nhận đầy đủ các bước');
    assert.ok(detail.evidences.length >= 3, 'Bằng chứng phải được lưu đầy đủ');

    // 7. Thống kê từ DB thực tế & thông báo realtime
    const stats = await reportsService.getStatistics(authResidentA);
    assert.ok(stats.total >= 2);
    assert.ok(stats.completedCount >= 1);
    assert.ok(
      mockGateway.emitted.some((e: any) => e.event === 'incident.closed'),
      'Phải phát sự kiện realtime incident.closed',
    );

    console.log('ALL INCIDENT WORKFLOW E2E TESTS PASSED!');
  } finally {
    // Dọn sạch bản ghi test vừa tạo để không ảnh hưởng dữ liệu thật
    if (createdReportIds.length > 0) {
      await prisma.report.deleteMany({ where: { id: { in: createdReportIds } } });
    }
    if (createdPostIds.length > 0) {
      await prisma.attachment.deleteMany({
        where: { entityId: { in: createdPostIds } },
      });
      await prisma.post.deleteMany({ where: { id: { in: createdPostIds } } });
    }
    const afterNotifs = await prisma.notification.findMany({ select: { id: true } });
    const testNotifIds = afterNotifs
      .map((n) => n.id)
      .filter((id) => !createdNotifIdsBefore.has(id));
    if (testNotifIds.length > 0) {
      await prisma.notification.deleteMany({ where: { id: { in: testNotifIds } } });
    }
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

