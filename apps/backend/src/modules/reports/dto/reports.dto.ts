import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  IncidentEvidenceKind,
  ReportCategory,
  ReportPriority,
  ReportStatus,
  ReportVisibility,
} from '@todanpho/shared';

export class ReportQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 20;

  @IsOptional()
  @IsEnum(ReportCategory)
  category?: ReportCategory;

  @IsOptional()
  @IsEnum(ReportStatus)
  status?: ReportStatus;

  @IsOptional()
  @IsEnum(ReportVisibility)
  visibility?: ReportVisibility;

  @IsOptional()
  @IsIn(['all', 'mine', 'assigned'])
  scope?: 'all' | 'mine' | 'assigned';

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  overdue?: boolean;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsString()
  search?: string;
}

export class CreateReportDto {
  @ApiProperty({ example: 'Hỏng đèn đường hẻm 12' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @ApiProperty({ example: 'Trụ đèn số 3 bị tắt 2 hôm nay.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  description!: string;

  @ApiPropertyOptional({ enum: ReportCategory, default: ReportCategory.OTHER })
  @IsOptional()
  @IsEnum(ReportCategory)
  category?: ReportCategory = ReportCategory.OTHER;

  @ApiPropertyOptional({ enum: ReportPriority, default: ReportPriority.NORMAL })
  @IsOptional()
  @IsEnum(ReportPriority)
  priority?: ReportPriority = ReportPriority.NORMAL;

  @ApiPropertyOptional({ enum: ReportVisibility, default: ReportVisibility.PUBLIC })
  @IsOptional()
  @IsEnum(ReportVisibility)
  visibility?: ReportVisibility = ReportVisibility.PUBLIC;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  latitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  longitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  addressText?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  mediaUrls?: string[];
}

export class AcceptReportDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class AssignReportDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  assignedToId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ClassifyReportDto {
  @ApiPropertyOptional({ enum: ReportCategory })
  @IsOptional()
  @IsEnum(ReportCategory)
  category?: ReportCategory;

  @ApiPropertyOptional({ enum: ReportPriority })
  @IsOptional()
  @IsEnum(ReportPriority)
  priority?: ReportPriority;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class UpdateReportStatusDto {
  @ApiProperty({
    enum: [
      ReportStatus.PENDING,
      ReportStatus.IN_PROGRESS,
      ReportStatus.WAITING_EXTERNAL,
      ReportStatus.REJECTED,
    ],
  })
  @IsIn([
    ReportStatus.PENDING,
    ReportStatus.IN_PROGRESS,
    ReportStatus.WAITING_EXTERNAL,
    ReportStatus.REJECTED,
  ])
  status!: ReportStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({ description: 'Đơn vị bên ngoài phối hợp khi chuyển WAITING_EXTERNAL' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  externalUnit?: string;

  @ApiPropertyOptional({ description: 'Lý do bắt buộc khi từ chối (REJECTED)' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class AcknowledgeReportDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class AddProgressDto {
  @ApiProperty({ example: 'Đã kiểm tra hiện trường, đang đặt rào chắn tạm thời' })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(1000)
  note!: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  attachmentUrls?: string[];
}

export class AddEvidenceDto {
  @ApiProperty({ enum: IncidentEvidenceKind })
  @IsEnum(IncidentEvidenceKind)
  kind!: IncidentEvidenceKind;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  url!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ResolveReportDto {
  @ApiProperty({ example: 'Đã vá mặt đường và dọn dẹp sạch sẽ khu vực' })
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(1000)
  resultNote!: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  evidenceUrls?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  externalUnit?: string;
}

export class ConfirmClosureDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  feedback?: string;
}

export class ReopenReportDto {
  @ApiProperty({ example: 'Ổ gà vẫn còn đọng nước sau mưa, đề nghị kiểm tra lại' })
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  evidenceUrls?: string[];
}

export class AddCorrectionDto {
  @ApiProperty({ example: 'Đính chính ghi chú: đơn vị phối hợp là Đội Duy tu số 2' })
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(500)
  note!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  targetHistoryId?: string;
}

export class UpsertSlaConfigDto {
  @ApiPropertyOptional({ enum: ReportCategory })
  @IsOptional()
  @IsEnum(ReportCategory)
  category?: ReportCategory;

  @ApiPropertyOptional({ enum: ReportPriority })
  @IsOptional()
  @IsEnum(ReportPriority)
  priority?: ReportPriority;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  acceptHours?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  assignHours?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  progressUpdateHours?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2160)
  resolveHours?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
