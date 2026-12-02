import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@todanpho/shared';
import {
  AuthenticatedUser,
  CurrentUser,
  Roles,
} from '../../common/decorators/auth.decorators';
import {
  AcceptReportDto,
  AcknowledgeReportDto,
  AddCorrectionDto,
  AddEvidenceDto,
  AddProgressDto,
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
import { ReportsService } from './reports.service';

@ApiTags('Reports (Module 1)')
@ApiBearerAuth()
@Controller('api/v1/reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get()
  getReports(
    @Query() query: ReportQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.getReports(query, user);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.LEADER)
  @Get('assignees')
  getAssignees(@CurrentUser() user: AuthenticatedUser) {
    return this.reportsService.getAssignees(user);
  }

  @Get('statistics')
  getStatistics(@CurrentUser() user: AuthenticatedUser) {
    return this.reportsService.getStatistics(user);
  }

  @Get('leaderboard')
  getLeaderboard(@CurrentUser() user: AuthenticatedUser) {
    return this.reportsService.getLeaderboard(user);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.LEADER, UserRole.STAFF)
  @Get('overdue')
  getOverdueReports(@CurrentUser() user: AuthenticatedUser) {
    return this.reportsService.getOverdueReports(user);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.LEADER, UserRole.STAFF)
  @Get('performance')
  getProcessingPerformance(@CurrentUser() user: AuthenticatedUser) {
    return this.reportsService.getProcessingPerformance(user);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.LEADER, UserRole.STAFF)
  @Get('sla-config')
  getSlaConfigs(@CurrentUser() user: AuthenticatedUser) {
    return this.reportsService.getSlaConfigs(user);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.LEADER)
  @Put('sla-config')
  upsertSlaConfig(
    @Body() dto: UpsertSlaConfigDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.upsertSlaConfig(dto, user);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.LEADER)
  @Post('sla/check')
  checkOverdue(@CurrentUser() user: AuthenticatedUser) {
    return this.reportsService.checkOverdueReports(user.neighborhoodId);
  }

  @Post()
  createReport(
    @Body() dto: CreateReportDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.createReport(dto, user);
  }

  @Get(':id')
  getReportById(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.getReportById(id, user);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.LEADER, UserRole.STAFF)
  @Patch(':id/accept')
  acceptReport(
    @Param('id') id: string,
    @Body() dto: AcceptReportDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.acceptReport(id, dto, user);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.LEADER)
  @Patch(':id/assign')
  assignReport(
    @Param('id') id: string,
    @Body() dto: AssignReportDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.assignReport(id, dto, user);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.LEADER)
  @Patch(':id/classify')
  classifyReport(
    @Param('id') id: string,
    @Body() dto: ClassifyReportDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.classifyReport(id, dto, user);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.LEADER, UserRole.STAFF)
  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateReportStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.updateStatus(id, dto, user);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.LEADER, UserRole.STAFF)
  @Post(':id/acknowledge')
  acknowledgeReport(
    @Param('id') id: string,
    @Body() dto: AcknowledgeReportDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.acknowledgeReport(id, dto, user);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.LEADER, UserRole.STAFF)
  @Post(':id/progress')
  addProgress(
    @Param('id') id: string,
    @Body() dto: AddProgressDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.addProgress(id, dto, user);
  }

  @Post(':id/evidence')
  addEvidence(
    @Param('id') id: string,
    @Body() dto: AddEvidenceDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.addEvidence(id, dto, user);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.LEADER, UserRole.STAFF)
  @Post(':id/resolve')
  resolveReport(
    @Param('id') id: string,
    @Body() dto: ResolveReportDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.resolveReport(id, dto, user);
  }

  @Post(':id/confirm-closure')
  confirmClosure(
    @Param('id') id: string,
    @Body() dto: ConfirmClosureDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.confirmClosure(id, dto, user);
  }

  @Post(':id/reopen')
  reopenReport(
    @Param('id') id: string,
    @Body() dto: ReopenReportDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.reopenReport(id, dto, user);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.LEADER)
  @Post(':id/corrections')
  addCorrection(
    @Param('id') id: string,
    @Body() dto: AddCorrectionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.addCorrection(id, dto, user);
  }
}
