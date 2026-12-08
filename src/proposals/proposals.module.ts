import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { GroqModule } from '../groq/groq.module';
import { ProposalsController } from './proposals.controller';
import { ProposalsService } from './proposals.service';

@Module({
  imports: [FilesModule, GroqModule],
  controllers: [ProposalsController],
  providers: [ProposalsService],
  exports: [ProposalsService],
})
export class ProposalsModule {}