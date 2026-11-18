import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthUser } from '../auth/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { CreateNoteDto } from './dto/create-note.dto';
import { CreateStudentDto } from './dto/create-student.dto';
import { stageLabel } from './stages';

@Injectable()
export class StudentsService {
  constructor(private readonly prisma: PrismaService) {}

  private canAccess(studentCounsellorId: string | null, user: AuthUser) {
    if (user.role === UserRole.Admin) return true;
    return studentCounsellorId === user.id;
  }

  async listForUser(user: AuthUser, q?: string) {
    const where =
      user.role === UserRole.Admin
        ? {}
        : { counsellorId: user.id };
    if (q) {
      Object.assign(where, {
        OR: [
          { name: { contains: q, mode: 'insensitive' as const } },
          { service: { contains: q, mode: 'insensitive' as const } },
        ],
      });
    }
    const items = await this.prisma.student.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      include: {
        counsellor: { select: { id: true, displayName: true, email: true } },
      },
    });
    return { items, total: items.length };
  }

  async findOne(id: string, user: AuthUser) {
    const student = await this.prisma.student.findUnique({
      where: { id },
      include: {
        counsellor: { select: { displayName: true, email: true } },
        notes: { orderBy: { createdAt: 'desc' }, take: 30 },
        stageHistory: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
    if (!student) throw new NotFoundException('Student not found');
    if (!this.canAccess(student.counsellorId, user)) {
      throw new ForbiddenException();
    }
    const shortlist = student.selectedSchoolIds.length
      ? await this.prisma.school.findMany({
          where: { id: { in: student.selectedSchoolIds } },
          select: { id: true, name: true, partnership: true },
        })
      : [];
    return { ...student, shortlistSchools: shortlist };
  }

  async create(dto: CreateStudentDto, user: AuthUser) {
    const stage = dto.stage ?? 0;
    return this.prisma.student.create({
      data: {
        name: dto.name,
        phone: dto.phone,
        service: dto.service ?? "Bachelor's",
        destinations: dto.destinations ?? [],
        budgetUsd: dto.budgetUsd ?? 16000,
        stage,
        consultationDone: dto.consultationDone ?? false,
        counsellorId: user.id,
        stageHistory: {
          create: {
            stage,
            label: stageLabel(stage),
            reason: 'Created in portal',
          },
        },
      },
    });
  }

  async updateStage(
    id: string,
    stage: number,
    reason: string | undefined,
    user: AuthUser,
  ) {
    const student = await this.prisma.student.findUnique({ where: { id } });
    if (!student) throw new NotFoundException();
    if (!this.canAccess(student.counsellorId, user)) {
      throw new ForbiddenException();
    }
    if (stage < student.stage) {
      throw new ForbiddenException('Stages only move forward for now.');
    }
    return this.prisma.student.update({
      where: { id },
      data: {
        stage,
        stageHistory: {
          create: {
            stage,
            label: stageLabel(stage),
            reason: reason ?? `Updated by ${user.displayName}`,
          },
        },
      },
    });
  }

  async addNote(id: string, dto: CreateNoteDto, user: AuthUser) {
    const student = await this.prisma.student.findUnique({ where: { id } });
    if (!student) throw new NotFoundException();
    if (!this.canAccess(student.counsellorId, user)) {
      throw new ForbiddenException();
    }
    return this.prisma.studentNote.create({
      data: {
        studentId: id,
        authorId: user.id,
        body: dto.body,
        crmNotified: true,
      },
    });
  }
}
