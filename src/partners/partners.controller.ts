import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PartnersService } from './partners.service';

@ApiTags('partners')
@Controller('partners')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class PartnersController {
  constructor(private readonly partners: PartnersService) {}

  @Get()
  listPartners() {
    return this.partners.listPartners();
  }

  @Get('groups')
  groups() {
    return this.partners.listGroups();
  }

  @Get('memberships')
  memberships() {
    return this.partners.listMemberships();
  }
}