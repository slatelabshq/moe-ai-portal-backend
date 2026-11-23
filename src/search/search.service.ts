import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthUser } from '../auth/auth-user';
import { GroqService } from '../groq/groq.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  autoPick,
  match,
  schoolToKbInst,
  studentToProfile,
  type MatchResultRow,
  type RankingSource,
} from './match-engine';
import { parseRankResult } from './rank-parser';
import { filterSchools, parseSearchIntent } from './search-filter';

@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly groq: GroqService,
  ) {}

  private canAccess(counsellorId: string | null, user: AuthUser) {
    if (user.role === UserRole.Admin) return true;
    return counsellorId === user.id;
  }

  async runForStudent(studentId: string, user: AuthUser) {
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      include: {
        notes: { orderBy: { createdAt: 'desc' }, take: 8 },
      },
    });
    if (!student) throw new NotFoundException('Student not found');
    if (!this.canAccess(student.counsellorId, user)) {
      throw new ForbiddenException();
    }

    const schools = await this.prisma.school.findMany();
    const kb = schools.map(schoolToKbInst);
    const profile = studentToProfile(student);
    const raw = match(kb, profile);
    const schoolById = new Map(schools.map((s) => [s.id, s]));
    const knownCountries = [
      ...new Set(schools.flatMap((s) => s.countries).filter(Boolean)),
    ].sort();

    let rankedRows = raw.res;
    let ranking: RankingSource = 'rules';
    const studentPrompt = {
      service: student.service,
      destinations: student.destinations,
      budgetUsd: student.budgetUsd,
      faculty: student.faculty,
      curriculum: student.curriculum,
      subject: student.subject,
      sport: student.sport,
      foundationType: student.foundationType,
      yearGroup: student.yearGroup,
      boarding: student.boarding,
      consultationNotes: student.notes
        .map((n) => n.body)
        .join('\n')
        .slice(0, 2500),
      intakeProfile: student.intakeProfile ?? null,
    };
    const intentRaw = await this.groq.interpretStudent({
      student: studentPrompt,
      knownCountries,
    });
    const intent = intentRaw ? parseSearchIntent(intentRaw) : null;
    const shortlist = intent
      ? filterSchools(schools, {
          ...intent,
          budgetUsd: intent.budgetUsd ?? student.budgetUsd ?? null,
        })
      : [];
    const catalogue = shortlist.map((s) => this.catalogueRow(s));
    const llmRaw = catalogue.length
      ? await this.groq.rankSchoolShortlist({
          student: studentPrompt,
          schools: catalogue,
          pickBest: true,
        })
      : null;
    if (llmRaw) {
      const allowed = new Set(catalogue.map((r) => r.id));
      const parsed = parseRankResult(llmRaw, allowed);
      const fromModel: MatchResultRow[] = [];
      for (const row of parsed) {
        const school = schoolById.get(row.id);
        if (!school) continue;
        fromModel.push({
          id: row.id,
          pt: school.partnership,
          score: row.score,
          why: row.why,
          inactive: school.status === 'Inactive',
        });
      }
      if (fromModel.length) {
        rankedRows = fromModel.slice(0, 12);
        ranking = 'llm';
      }
    }

    const result = {
      ...raw,
      res: rankedRows.map((r) => this.present(r, schoolById.get(r.id))),
      ranking,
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

  private present(
    r: MatchResultRow,
    school:
      | {
          name: string;
          countries: string[];
          location: string | null;
          intlFeeHeadline: string | null;
          feeLo: number | null;
          feeHi: number | null;
          feeCurrency: string | null;
          status: string;
        }
      | undefined,
  ) {
    const fee =
      school?.intlFeeHeadline ||
      (school?.feeLo
        ? `${school.feeCurrency ?? 'GBP'} ${school.feeLo.toLocaleString('en-GB')}${
            school.feeHi && school.feeHi !== school.feeLo
              ? `–${school.feeHi.toLocaleString('en-GB')}`
              : ''
          }`
        : '');
    return {
      ...r,
      name: school?.name ?? r.id,
      countries: school?.countries ?? [],
      location: school?.location ?? '',
      fee,
      status: school?.status ?? 'Active',
    };
  }

  private catalogueRow(school: {
    id: string;
    name: string;
    partnership: string;
    status: string;
    countries: string[];
    location: string | null;
    services: string[];
    faculties: string[];
    level: string | null;
    feeCurrency: string | null;
    feeLo: number | null;
    feeHi: number | null;
    feeUsdLo: number | null;
    feeUsdHi: number | null;
    courses: string[];
  }) {
    return {
      id: school.id,
      name: school.name,
      partnership: school.partnership,
      status: school.status,
      countries: school.countries,
      location: school.location ?? '',
      level: school.level,
      services: school.services,
      faculties: school.faculties.slice(0, 8),
      courses: school.courses.slice(0, 4),
      feeCurrency: school.feeCurrency,
      feeLo: school.feeLo,
      feeHi: school.feeHi,
      usdLo: school.feeUsdLo,
      usdHi: school.feeUsdHi,
    };
  }
}
