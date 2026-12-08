import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthUser } from '../auth/auth-user';
import { FilesService } from '../files/files.service';
import { GroqService } from '../groq/groq.service';
import { displayCurrency, formatFromUsd } from '../search/display-money';
import { stageLabel } from '../students/stages';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProposalDto } from './dto/create-proposal.dto';
import { UpdateProposalDto } from './dto/update-proposal.dto';

@Injectable()
export class ProposalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly groq: GroqService,
  ) {}

  private async ensureBlurbs(
    proposalId: string,
    stored: unknown,
    schools: {
      id: string;
      name: string;
      countries: string[];
      location: string | null;
      courses: string[];
      level: string | null;
      feeUsdLo: number | null;
      tuitionPeriod: string | null;
      partnership: string;
    }[],
    currency: string,
  ) {
    const key = schools.map((s) => s.id).join(',');
    const saved =
      stored && typeof stored === 'object'
        ? (stored as { key?: string; notes?: Record<string, string> })
        : null;
    if (saved?.key === key && saved.notes) return saved.notes;
    const raw = await this.groq.familySchoolNotes(
      schools.map((s) => ({
        id: s.id,
        name: s.name,
        countries: s.countries,
        city: s.location,
        level: s.level,
        partnership: s.partnership,
        programmes: s.courses.slice(0, 6),
        fee: s.feeUsdLo ? formatFromUsd(s.feeUsdLo, currency) : null,
        feePeriod: s.tuitionPeriod,
      })),
    );
    const notes: Record<string, string> = {};
    if (raw) {
      try {
        const json = JSON.parse(raw.replace(/```json/gi, '').replace(/```/g, '')) as {
          blurbs?: { id?: string; text?: string }[];
        };
        for (const row of json.blurbs ?? []) {
          if (row.id && row.text?.trim()) notes[row.id] = row.text.trim();
        }
      } catch {
        /* keep empty and fall back on the page */
      }
    }
    if (Object.keys(notes).length) {
      await this.prisma.proposal.update({
        where: { id: proposalId },
        data: { schoolBlurbs: { key, notes } },
      });
    }
    return notes;
  }

  private async logoUrl(fileId: string | null) {
    if (!fileId) return null;
    try {
      return (await this.files.presignedDownload(fileId, 60 * 60 * 24 * 7)).url;
    } catch {
      return null;
    }
  }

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
    const [coverUrl, schools, branding] = await Promise.all([
      this.files.resolveCoverUrl(p.coverKey),
      this.proposalSchools(p.schoolIds),
      this.authorBranding(p.authorId),
    ]);
    return { ...p, coverUrl, schools, branding };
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
    const branding = await this.prisma.brandingProfile.findUnique({
      where: { userId: user.id },
    });

    return this.prisma.proposal.create({
      data: {
        studentId: student.id,
        authorId: user.id,
        title,
        message,
        coverKey: dto.coverKey ?? branding?.defaultCover ?? 'oxford-spires-dusk',
        schoolIds: ids,
      },
    });
  }

  private async proposalSchools(ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.prisma.school.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        name: true,
        partnership: true,
        countries: true,
        location: true,
        feeCurrency: true,
        feeLo: true,
        feeHi: true,
        feeUsdLo: true,
        feeUsdHi: true,
        tuitionPeriod: true,
        intake: true,
        entryRequirements: true,
        deadline: true,
        overview: true,
        courses: true,
        scholarships: true,
        verifyLink: true,
        dataConfidence: true,
        confidenceScore: true,
      },
    });
    const order = new Map(ids.map((id, index) => [id, index]));
    return rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  }

  private async authorBranding(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        displayName: true,
        email: true,
        agency: true,
        branding: true,
      },
    });
    if (!user) return null;
    const brand = user.branding;
    let logoUrl: string | null = null;
    if (brand?.logoFileId) {
      try {
        logoUrl = (await this.files.presignedDownload(brand.logoFileId, 60 * 60 * 24 * 7)).url;
      } catch {
        logoUrl = null;
      }
    }
    return {
      name: user.displayName,
      title: brand?.title || 'Counsellor',
      whatsapp: brand?.whatsapp || '',
      email: brand?.email || user.email,
      agency: brand?.agency || user.agency || '',
      signOff: brand?.signOff || '',
      logoUrl,
    };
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
        student: { select: { id: true, name: true, budgetCurrency: true, stage: true } },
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
      if (p.student.stage < 5) {
        await this.prisma.student.update({
          where: { id: p.student.id },
          data: {
            stage: 5,
            stageHistory: {
              create: {
                stage: 5,
                label: stageLabel(5),
                reason: 'Family opened the proposal',
              },
            },
          },
        });
      }
    }
    const found = p.schoolIds.length
      ? await this.prisma.school.findMany({
          where: { id: { in: p.schoolIds } },
        })
      : [];
    const order = new Map(p.schoolIds.map((id, index) => [id, index]));
    const schools = found.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    const schoolBlurbs = await this.ensureBlurbs(
      p.id,
      p.schoolBlurbs,
      schools,
      displayCurrency(p.student.budgetCurrency),
    );
    const coverUrl = await this.files.resolveCoverUrl(p.coverKey);
    const branding = p.author.branding
      ? {
          ...p.author.branding,
          coverUrl: await this.files.resolveCoverUrl(p.author.branding.defaultCover),
          logoUrl: await this.logoUrl(p.author.branding.logoFileId),
        }
      : null;
    return {
      proposal: { ...p, coverUrl, schoolBlurbs, author: { ...p.author, branding } },
      schools,
      branding,
    };
  }
}