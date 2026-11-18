import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthUser } from '../auth/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import {
  autoPick,
  match,
  schoolToKbInst,
  studentToProfile,
} from './match-engine';

@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  private canAccess(counsellorId: string | null, user: AuthUser) {
    if (user.role === UserRole.Admin) return true;
    return counsellorId === user.id;
  }

  async runForStudent(studentId: string, user: AuthUser) {
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
    });
    if (!student) throw new NotFoundException('Student not found');
    if (!this.canAccess(student.counsellorId, user)) {
      throw new ForbiddenException();
    }

    const schools = await this.prisma.school.findMany();
    const kb = schools.map(schoolToKbInst);
    const profile = studentToProfile(student);
    const raw = match(kb, profile);
    const nameById = new Map(schools.map((s) => [s.id, s.name]));
    const result = {
      ...raw,
      res: raw.res.map((r) => ({
        ...r,
        name: nameById.get(r.id) ?? r.id,
      })),
    };
    const selected = autoPick(result.res);

    const searchedAt = new Date();
    await this.prisma.student.update({
      where: { id: studentId },
      data: {
        searchResults: result.res,
        searchRemoved: result.rem,
        selectedSchoolIds: selected,
        searchedAt,
        stage:
          student.stage < 3 && student.consultationDone ? 3 : student.stage,
        ...(student.stage < 3 && student.consultationDone
          ? {
              stageHistory: {
                create: {
                  stage: 3,
                  label: 'Consultation done',
                  reason: 'AI search finished',
                },
              },
            }
          : {}),
      },
    });

    return {
      ...result,
      selectedSchoolIds: selected,
      searchedAt,
      kbCount: kb.length,
    };
  }
}