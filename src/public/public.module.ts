import { Module } from '@nestjs/common';
import { ProposalsModule } from '../proposals/proposals.module';
import { PublicController } from './public.controller';
import { PublicService } from './public.service';

@Module({
  imports: [ProposalsModule],
  controllers: [PublicController],
  providers: [PublicService],
})
export class PublicModule {}