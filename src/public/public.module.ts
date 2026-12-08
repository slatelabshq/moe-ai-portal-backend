import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { ProposalsModule } from '../proposals/proposals.module';
import { PublicController } from './public.controller';
import { PublicService } from './public.service';

@Module({
  imports: [ProposalsModule, FilesModule],
  controllers: [PublicController],
  providers: [PublicService],
})
export class PublicModule {}