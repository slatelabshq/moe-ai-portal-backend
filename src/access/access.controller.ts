import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { CreateAccessRequestDto } from './dto/create-access-request.dto';
import { AccessService } from './access.service';

@ApiTags('access')
@Controller('access-requests')
export class AccessController {
  constructor(private readonly access: AccessService) {}

  @Post()
  create(@Body() dto: CreateAccessRequestDto) {
    return this.access.createPublic(dto);
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  listPending(@CurrentUser() user: AuthUser) {
    return this.access.listPending(user);
  }

  @Post(':id/approve')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  approve(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.access.approve(id, user);
  }

  @Post(':id/decline')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  decline(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.access.decline(id, user);
  }
}