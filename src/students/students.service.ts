import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { AuthUser } from '../auth/auth-user';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import { AssignCounsellorDto } from './dto/assign-counsellor.dto';
import { AssignManyDto } from './dto/assign-many.dto';
import { CreateNoteDto } from './dto/create-note.dto';
import { CreateStudentDto } from './dto/create-student.dto';
import { UpdateStudentDto } from './dto/update-student.dto';
import { stageLabel } from './stages';

@Injectable()
export class StudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
  ) {}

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
        notes: {
          orderBy: { createdAt: 'desc' },
          take: 30,
          include: { author: { select: { displayName: true } } },
        },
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
    const student = await this.prisma.student.create({
      data: {
        name: dto.name,
        phone: dto.phone,
        service: dto.service ?? "Bachelor's",
        destinations: dto.destinations ?? [],
        budgetUsd: dto.budgetUsd ?? 16000,
        stage,
        consultationDone: dto.consultationDone ?? false,
        formType: dto.formType ?? 'General',
        ...(dto.application && Object.keys(dto.application).length
          ? { application: dto.application as Prisma.InputJsonValue }
          : {}),
        faculty: courseFromApplication(dto.application),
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
    if (dto.documents?.length) {
      await this.files.saveStudentFiles(student.id, dto.documents, user.id);
    }
    return student;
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

  async remove(id: string, user: AuthUser) {
    const student = await this.prisma.student.findUnique({ where: { id } });
    if (!student) throw new NotFoundException();
    if (!this.canAccess(student.counsellorId, user)) {
      throw new ForbiddenException();
    }
    await this.prisma.fileObject.updateMany({
      where: { studentId: id },
      data: { studentId: null },
    });
    await this.prisma.student.delete({ where: { id } });
    return { ok: true };
  }

  async update(id: string, dto: UpdateStudentDto, user: AuthUser) {
    const student = await this.prisma.student.findUnique({ where: { id } });
    if (!student) throw new NotFoundException();
    if (!this.canAccess(student.counsellorId, user)) {
      throw new ForbiddenException();
    }

    const allowedShortlist = Array.isArray(student.searchResults)
      ? new Set(
          (student.searchResults as { id?: string }[])
            .map((row) => row?.id)
            .filter((id): id is string => Boolean(id)),
        )
      : new Set<string>();
    const finishingConsult =
      dto.consultationDone === true && !student.consultationDone;
    const stageBump =
      finishingConsult && student.stage < 3 ? 3 : undefined;

    return this.prisma.student.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(dto.service !== undefined ? { service: dto.service } : {}),
        ...(dto.faculty !== undefined ? { faculty: dto.faculty } : {}),
        ...(dto.destinations !== undefined
          ? { destinations: dto.destinations }
          : {}),
        ...(dto.budgetUsd !== undefined ? { budgetUsd: dto.budgetUsd } : {}),
        ...(dto.budgetCurrency !== undefined
          ? { budgetCurrency: dto.budgetCurrency }
          : {}),
        ...(dto.yearGroup !== undefined ? { yearGroup: dto.yearGroup } : {}),
        ...(dto.sport !== undefined ? { sport: dto.sport } : {}),
        ...(dto.formType !== undefined ? { formType: dto.formType } : {}),
        ...(dto.curriculum !== undefined ? { curriculum: dto.curriculum } : {}),
        ...(dto.application !== undefined
          ? { application: dto.application as Prisma.InputJsonValue }
          : {}),
        ...(dto.consultationDone !== undefined
          ? { consultationDone: dto.consultationDone }
          : {}),
        ...(dto.selectedSchoolIds !== undefined
          ? {
              selectedSchoolIds: dto.selectedSchoolIds.filter((id) =>
                allowedShortlist.has(id),
              ),
            }
          : {}),
        ...(stageBump !== undefined ? { stage: stageBump } : {}),
        ...(stageBump !== undefined
          ? {
              stageHistory: {
                create: {
                  stage: stageBump,
                  label: stageLabel(stageBump),
                  reason: 'Consultation completed',
                },
              },
            }
          : {}),
      },
    });
  }

  async assignCounsellor(
    id: string,
    dto: AssignCounsellorDto,
    user: AuthUser,
  ) {
    if (user.role !== UserRole.Admin) {
      throw new ForbiddenException();
    }
    const student = await this.prisma.student.findUnique({ where: { id } });
    if (!student) throw new NotFoundException();
    const counsellor = await this.prisma.user.findUnique({
      where: { id: dto.counsellorId },
    });
    if (!counsellor || !counsellor.active) {
      throw new NotFoundException('Counsellor not found');
    }
    return this.prisma.student.update({
      where: { id },
      data: { counsellorId: dto.counsellorId },
      include: {
        counsellor: { select: { id: true, displayName: true, email: true } },
      },
    });
  }

  async assignMany(dto: AssignManyDto, user: AuthUser) {
    if (user.role !== UserRole.Admin) {
      throw new ForbiddenException();
    }
    const studentIds = [...new Set(dto.studentIds)];
    if (!studentIds.length) {
      throw new BadRequestException('Choose at least one student.');
    }
    const counsellor = await this.prisma.user.findUnique({
      where: { id: dto.counsellorId },
    });
    const allowed = new Set<UserRole>([
      UserRole.Counsellor,
      UserRole.Agent,
      UserRole.Admin,
    ]);
    if (!counsellor || !counsellor.active || !allowed.has(counsellor.role)) {
      throw new NotFoundException('Counsellor not found');
    }
    const rows = await this.prisma.student.findMany({
      where: { id: { in: studentIds } },
      select: {
        id: true,
        counsellor: { select: { displayName: true } },
      },
    });
    if (rows.length !== studentIds.length) {
      throw new NotFoundException('Student not found');
    }
    const fromNames = [
      ...new Set(rows.map((r) => r.counsellor?.displayName ?? 'Unassigned')),
    ];
    const fromLabel = fromNames.length === 1 ? fromNames[0] : 'several people';
    const message = `Reassigned ${rows.length} student${rows.length === 1 ? '' : 's'} from ${fromLabel} to ${counsellor.displayName}`;
    await this.prisma.$transaction([
      this.prisma.student.updateMany({
        where: { id: { in: studentIds } },
        data: { counsellorId: counsellor.id },
      }),
      this.prisma.auditEvent.create({
        data: { actorId: user.id, message },
      }),
    ]);
    return { ok: true, count: rows.length, counsellorId: counsellor.id };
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

function courseFromApplication(application?: Record<string, string> | null) {
  const course = application?.course?.trim() || application?.courseInterest?.trim();
  return course || null;
}
