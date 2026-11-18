import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ProposalsService } from '../proposals/proposals.service';
import { PublicApplyDto } from './dto/public-apply.dto';
import { PublicService } from './public.service';

@ApiTags('public')
@Controller('public')
export class PublicController {
  constructor(
    private readonly pub: PublicService,
    private readonly proposals: ProposalsService,
  ) {}

  @Get('apply/:token')
  counsellor(@Param('token') token: string) {
    return this.pub.resolveCounsellorToken(token);
  }

  @Post('apply/:token')
  apply(@Param('token') token: string, @Body() dto: PublicApplyDto) {
    return this.pub.submitApplication(token, dto);
  }

  @Get('proposals/:id')
  proposal(@Param('id') id: string) {
    return this.proposals.getPublic(id);
  }
}