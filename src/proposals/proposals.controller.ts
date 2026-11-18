import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { CreateProposalDto } from './dto/create-proposal.dto';
import { UpdateProposalDto } from './dto/update-proposal.dto';
import { ProposalsService } from './proposals.service';

@ApiTags('proposals')
@Controller('proposals')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class ProposalsController {
  constructor(private readonly proposals: ProposalsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.proposals.list(user);
  }

  @Get(':id')
  one(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.proposals.findOne(id, user);
  }

  @Post()
  create(@Body() dto: CreateProposalDto, @CurrentUser() user: AuthUser) {
    return this.proposals.create(dto, user);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateProposalDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.proposals.update(id, dto, user);
  }
}