import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AiIncidentAnalysisService } from './ai-incident-analysis.service';
import {
  AnalyzeIncidentImageDto,
  GenerateIncidentDraftDto,
  ValidateAiOutputDto,
} from './dto/ai-incident.dto';

@ApiTags('AI Incident Analysis')
@ApiBearerAuth()
@Controller('api/v1/ai/incidents')
export class AiIncidentController {
  constructor(private readonly aiService: AiIncidentAnalysisService) {}

  @Post('analyze-image')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  analyzeImage(@Body() dto: AnalyzeIncidentImageDto) {
    return this.aiService.analyzeImage(dto);
  }

  @Post('generate-draft')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  generateDraft(@Body() dto: GenerateIncidentDraftDto) {
    return this.aiService.generateDraft(dto);
  }

  @Post('validate')
  validateOutput(@Body() dto: ValidateAiOutputDto) {
    return this.aiService.validateAnalysisOutput(dto.payload);
  }
}

