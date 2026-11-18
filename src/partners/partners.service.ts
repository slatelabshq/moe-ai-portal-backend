import { ForbiddenException, Injectable } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthUser } from '../auth/auth-user';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PartnersService {
  constructor(private readonly prisma: PrismaService) {}

  private assertAdmin(user: AuthUser) {
    if (user.role !== UserRole.Admin && user.role !== UserRole.BD) {
      throw new ForbiddenException();
    }
  }

  listPartners() {
    return this.prisma.partner.findMany({ orderBy: { name: 'asc' } });
  }

  listGroups() {
    return this.prisma.schoolGroup.findMany({ orderBy: { name: 'asc' } });
  }

  listMemberships() {
    return this.prisma.membershipOrg.findMany({ orderBy: { name: 'asc' } });
  }
}