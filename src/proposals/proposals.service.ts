import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthUser } from '../auth/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProposalDto } from './dto/create-proposal.dto';
import { UpdateProposalDto } from './dto/update-proposal.dto';

@Injectable()
export class ProposalsService {
  constructor(private readonly prisma: PrismaService) {}

  private canManage(authorId: string, user: AuthUser) {
    if (user.role === UserRole.Admin) return true;
    return authorId === user.id;
  }

  async list(user: AuthUser) {
    const where =
      user.role === UserRole.Admin ? {} : { authorId: user.id };
    const items = await this.prisma.proposal.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      include: {
        student: { select: { id: true, name: true, service: true, stage: true, phone: true } },
      },
    });
    return { items, total: items.length };
  }

  async findOne(id: string, user: AuthUser) {
    const p = await this.prisma.proposal.findUnique({
      where: { id },
      include: {
        student: true,
        author: {
          select: { displayName: true, email: true, agency: true },
        },
      },
    });
    if (!p) throw new NotFoundException();
    if (!this.canManage(p.authorId, user)) throw new ForbiddenException();
    return p;
  }

  async create(dto: CreateProposalDto, user: AuthUser) {
    const student = await this.prisma.student.findUnique({
      where: { id: dto.studentId },
    });
    if (!student) throw new NotFoundException('Student not found');
    if (
      user.role !== UserRole.Admin &&
      student.counsellorId !== user.id
    ) {
      throw new ForbiddenException();
    }
    const ids =
      dto.schoolIds?.length
        ? dto.schoolIds
        : student.selectedSchoolIds.length
          ? student.selectedSchoolIds
          : [];
    const svc = student.service;
    const title =
      dto.title ??
      ((svc === 'K–12' || svc === 'Summer' ? 'School options for ' : 'University options for ') +
        student.name);
    const message =
      dto.message ??
      'Thank you for your time on our call. These options fit your goals and budget best. Read them through and message me on WhatsApp with any questions.';

    return this.prisma.proposal.create({
      data: {
        studentId: student.id,
        authorId: user.id,
        title,
        message,
        coverKey: dto.coverKey ?? 'oxford-spires-dusk',
        schoolIds: ids,
      },
    });
  }

  async update(id: string, dto: UpdateProposalDto, user: AuthUser) {
    const p = await this.prisma.proposal.findUnique({ where: { id } });
    if (!p) throw new NotFoundException();
    if (!this.canManage(p.authorId, user)) throw new ForbiddenException();
    return this.prisma.proposal.update({
      where: { id },
      data: {
        ...dto,
        ...(dto.status === 'Sent' && !p.sentAt ? { sentAt: new Date() } : {}),
      },
    });
  }

  async getPublic(id: string) {
    const p = await this.prisma.proposal.findUnique({
      where: { id },
      include: {
        student: { select: { name: true } },
        author: {
          select: {
            displayName: true,
            agency: true,
            branding: true,
          },
        },
      },
    });
    if (!p) {
      throw new NotFoundException('Proposal not available');
    }
    if (p.status !== 'Draft') {
      await this.prisma.proposal.update({
        where: { id },
        data: {
          openCount: { increment: 1 },
          status: p.status === 'Sent' ? 'Viewed' : p.status,
        },
      });
    }
    const schools = p.schoolIds.length
      ? await this.prisma.school.findMany({
          where: { id: { in: p.schoolIds } },
        })
      : [];
    return { proposal: p, schools, branding: p.author.branding };
  }
}