import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ReportCategory } from '@todanpho/shared';

export class AnalyzeIncidentImageDto {
  @ApiProperty({ description: 'Ảnh hiện trường mã hóa base64 do người dân chủ động gửi' })
  @IsString()
  @IsNotEmpty({ message: 'Vui lòng đính kèm hình ảnh để phân tích' })
  @MaxLength(8_500_000, { message: 'Ảnh vượt quá dung lượng cho phép (tối đa 6MB)' })
  imageBase64!: string;

  @ApiPropertyOptional({ example: 'image/jpeg' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  mimeType?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  userNote?: string;
}

export class ConfirmedIssueDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  tempId?: string;

  @IsEnum(ReportCategory)
  category!: ReportCategory;

  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  title!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  description!: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  confidence?: number;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  suggestedSeverity?: 'LOW' | 'MEDIUM' | 'HIGH';
}

export class GenerateIncidentDraftDto {
  @ApiProperty({ type: [ConfirmedIssueDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Vui lòng chọn ít nhất 1 vấn đề để soạn nội dung' })
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => ConfirmedIssueDto)
  confirmedIssues!: ConfirmedIssueDto[];

  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  locationName?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  userNote?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  hasPhoto?: boolean;
}

export class ValidateAiOutputDto {
  @ApiProperty()
  @IsObject()
  payload!: Record<string, unknown>;
}

