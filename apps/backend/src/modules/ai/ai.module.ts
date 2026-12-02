import { Module } from '@nestjs/common';
import { AiIncidentAnalysisService } from './ai-incident-analysis.service';
import { AiIncidentController } from './ai-incident.controller';

@Module({
  controllers: [AiIncidentController],
  providers: [AiIncidentAnalysisService],
  exports: [AiIncidentAnalysisService],
})
export class AiModule {}

