import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { hash } from 'bcryptjs';
import { randomBytes } from 'crypto';
import type { AuthUser } from './auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ALL_PERMISSIONS, ROLE_PERMISSIONS } from './role-permissions';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  assertAdmin(user: AuthUser) {
    if (user.role !== UserRole.Admin) throw new ForbiddenException();
  }

  async listAll(user: AuthUser) {
    this.assertAdmin(user);
    const items = await this.prisma.user.findMany({
      select: {
        id: true,
        email: true,
        displayName: true,
        role: true,
        agency: true,
        active: true,
        permissions: true,
        lastSeenAt: true,
        createdAt: true,
      },
      orderBy: [{ active: 'desc' }, { displayName: 'asc' }],
    });
    return { items, total: items.length };
  }

  async create(dto: CreateUserDto, actor: AuthUser) {
    this.assertAdmin(actor);
    const email = dto.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new BadRequestException('An account with this email already exists.');
    }
    const tempPassword = randomBytes(9).toString('base64url');
    const permissions = ROLE_PERMISSIONS[dto.role];
    const created = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          email,
          passwordHash: await hash(tempPassword, 10),
          displayName: dto.fullName.trim(),
          role: dto.role,
          agency: dto.agency?.trim() || null,
          permissions,
          applySlug: email.split('@')[0],
          mustChangePassword: true,
        },
      });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          message: `Created ${dto.role.toLowerCase()} account for ${dto.fullName.trim()}`,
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

  async update(id: string, dto: UpdateUserDto, actor: AuthUser) {
    this.assertAdmin(actor);
    if (dto.active === undefined && dto.permissions === undefined) {
      throw new BadRequestException('Nothing to update.');
    }
    if (id === actor.id && dto.active === false) {
      throw new BadRequestException('You cannot revoke your own access.');
    }
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target) throw new NotFoundException();

    const data: { active?: boolean; permissions?: string[] } = {};
    const audits: string[] = [];

    if (dto.active !== undefined && target.active !== dto.active) {
      data.active = dto.active;
      audits.push(
        dto.active
          ? `Restored access for ${target.displayName}`
          : `Revoked access for ${target.displayName}`,
      );
    }

    if (dto.permissions !== undefined) {
      const unknown = dto.permissions.filter(
        (key) => !ALL_PERMISSIONS.includes(key as (typeof ALL_PERMISSIONS)[number]),
      );
      if (unknown.length) {
        throw new BadRequestException(
          `Unknown permission: ${unknown.join(', ')}`,
        );
      }
      const unique = [...new Set(dto.permissions)];
      if (id === actor.id && !unique.includes('access')) {
        throw new BadRequestException(
          'You cannot remove your own access permission.',
        );
      }
      data.permissions = unique;
      audits.push(`Updated permissions for ${target.displayName}`);
    }

    if (!audits.length) {
      return {
        ok: true,
        id,
        active: target.active,
        permissions: target.permissions,
      };
    }

    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data }),
      ...audits.map((message) =>
        this.prisma.auditEvent.create({
          data: { actorId: actor.id, message },
        }),
      ),
    ]);
    return {
      ok: true,
      id,
      active: data.active ?? target.active,
      permissions: data.permissions ?? target.permissions,
    };
  }

  async listAudit(user: AuthUser) {
    this.assertAdmin(user);
    const items = await this.prisma.auditEvent.findMany({
      take: 200,
      orderBy: { createdAt: 'desc' },
      include: {
        actor: { select: { displayName: true } },
      },
    });
    return {
      items: items.map((e) => ({
        id: e.id,
        message: e.message,
        createdAt: e.createdAt,
        actorDisplayName: e.actor?.displayName ?? 'System',
      })),
      total: items.length,
    };
  }
}