import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { hash } from 'bcryptjs';
import { randomBytes } from 'crypto';
import { AuthUser } from '../auth/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { ROLE_PERMISSIONS } from '../auth/role-permissions';
import { CreateAccessRequestDto } from './dto/create-access-request.dto';

@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  async createPublic(dto: CreateAccessRequestDto) {
    const email = dto.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new BadRequestException('An account with this email already exists.');
    }
    return this.prisma.accessRequest.create({
      data: {
        fullName: dto.fullName,
        email,
        agency: dto.agency,
        role: dto.role ?? 'Agent',
        status: 'pending',
      },
    });
  }

  async listPending(user: AuthUser) {
    if (user.role !== UserRole.Admin) throw new ForbiddenException();
    const items = await this.prisma.accessRequest.findMany({
      where: { status: 'pending' },
      orderBy: { createdAt: 'desc' },
    });
    return { items, total: items.length };
  }

  async approve(id: string, user: AuthUser) {
    if (user.role !== UserRole.Admin) throw new ForbiddenException();
    const req = await this.prisma.accessRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException();
    if (req.status !== 'pending') {
      throw new BadRequestException('Request already processed.');
    }
    const tempPassword = randomBytes(9).toString('base64url');
    const role = req.role;
    const created = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          email: req.email,
          passwordHash: await hash(tempPassword, 10),
          displayName: req.fullName,
          role,
          agency: req.agency,
          permissions: ROLE_PERMISSIONS[role],
          applySlug: req.email.split('@')[0],
          mustChangePassword: true,
        },
      });
      await tx.accessRequest.update({
        where: { id },
        data: { status: 'approved' },
      });
      await tx.auditEvent.create({
        data: {
          actorId: user.id,
          message: `Approved access for ${req.fullName} (${req.email})`,
        },
      });
      return u;
    });
    return {
      userId: created.id,
      email: created.email,
      temporaryPassword: tempPassword,
    };
  }

  async decline(id: string, user: AuthUser) {
    if (user.role !== UserRole.Admin) throw new ForbiddenException();
    const req = await this.prisma.accessRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException();
    if (req.status !== 'pending') {
      throw new BadRequestException('Request already processed.');
    }
    await this.prisma.accessRequest.update({
      where: { id },
      data: { status: 'declined' },
    });
    await this.prisma.auditEvent.create({
      data: {
        actorId: user.id,
        message: `Declined access for ${req.fullName} (${req.email})`,
      },
    });
    return { ok: true };
  }
}