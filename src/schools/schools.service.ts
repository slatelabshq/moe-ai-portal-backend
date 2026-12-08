import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PartnerStatus, PartnershipType, Prisma } from '@prisma/client';
import { existsSync, readFileSync } from 'fs';
import { parse } from 'csv-parse/sync';
import { join } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import {
  confidenceScoreFromLabel,
  defaultStatus,
  inferServices,
  listedInToPartnership,
  parseCountries,
  parseFeeUsdBand,
  previewInstitutionRow,
  slugifyId,
} from './school-import.util';
import { SchoolWriteDto } from './dto/school-write.dto';
import {
  findKbByName,
  loadKbFromDataJs,
  mapKbToSchoolFields,
} from './load-kb';
import {
  isAiPortalRow,
  isCatalogRow,
  mapAiPortalRow,
  mapCatalogRowToSchool,
} from './catalog-map';
import {
  fieldsFromHtmlProfile,
  loadHtmlProfiles,
  matchHtmlProfile,
  type HtmlProfile,
} from './html-profiles';

type CsvRow = Record<string, string>;

function portalCsvCandidates(): string[] {
  return [
    join(process.cwd(), 'data', 'universities_ai_portal.csv'),
    join(process.cwd(), 'api', 'data', 'universities_ai_portal.csv'),
    join(process.cwd(), 'universities_ai_portal.csv'),
    join(process.cwd(), '..', 'universities_ai_portal.csv'),
  ];
}

function detailDirCandidates(): string[] {
  return [
    join(process.cwd(), 'data', 'universities_detailed'),
    join(process.cwd(), 'api', 'data', 'universities_detailed'),
    join(process.cwd(), '..', 'api', 'data', 'universities_detailed'),
  ];
}

@Injectable()
export class SchoolsService {
  private htmlProfiles: HtmlProfile[] | null = null;
  private researchMatches = 0;

  constructor(private readonly prisma: PrismaService) {}

  private researchProfiles(): HtmlProfile[] {
    if (this.htmlProfiles) return this.htmlProfiles;
    const dir = detailDirCandidates().find((path) => existsSync(path));
    this.htmlProfiles = dir ? loadHtmlProfiles(dir) : [];
    return this.htmlProfiles;
  }

  async findAll(params?: {
    q?: string;
    partnership?: string;
    skip?: number;
    take?: number;
  }) {
    const where: Prisma.SchoolWhereInput = {};
    if (params?.partnership === 'Direct' || params?.partnership === 'Indirect') {
      where.partnership = params.partnership;
    }
    if (params?.q) {
      where.OR = [
        { name: { contains: params.q, mode: 'insensitive' } },
        { location: { contains: params.q, mode: 'insensitive' } },
      ];
    }
    const [items, total] = await Promise.all([
      this.prisma.school.findMany({
        where,
        orderBy: { name: 'asc' },
        skip: params?.skip ?? 0,
        take: params?.take ?? 100,
      }),
      this.prisma.school.count({ where }),
    ]);
    return { items, total };
  }

  async findOne(id: string) {
    const school = await this.prisma.school.findUnique({
      where: { id },
      include: {
        changeLogs: {
          orderBy: { createdAt: 'desc' },
          take: 30,
          include: { actor: { select: { displayName: true } } },
        },
      },
    });
    if (!school) throw new NotFoundException('School not found');
    return school;
  }

  private feeToUsd(lo: number, hi: number, currency: string) {
    const rates: Record<string, number> = {
      GBP: 1.27,
      USD: 1,
      EUR: 1.08,
      CAD: 0.73,
    };
    const rate = rates[currency] ?? 1;
    return {
      feeUsdLo: Math.round(lo * rate),
      feeUsdHi: Math.round(hi * rate),
    };
  }

  private writeData(body: SchoolWriteDto): Prisma.SchoolUpdateInput {
    const currency = (body.feeCurrency || 'GBP').toUpperCase();
    const lo = body.feeLo;
    const hi = body.feeHi ?? body.feeLo;
    const usd =
      lo != null && hi != null ? this.feeToUsd(lo, hi, currency) : {};
    return {
      name: body.name.trim(),
      partnership: body.partnership,
      status: body.status,
      countries: body.countries,
      location: body.location?.trim() || null,
      schoolGroup: body.schoolGroup?.trim() || null,
      services: body.services,
      faculties: body.faculties,
      curricula12: body.curricula12,
      courses: body.courses,
      overview: body.overview?.trim() || null,
      level: body.level?.trim() || null,
      feeCurrency: body.feeLo != null ? currency : undefined,
      feeLo: body.feeLo,
      feeHi: hi,
      ...usd,
      verifyLink: body.verifyLink?.trim() || null,
      intake: body.intake?.trim() || null,
      deadline: body.deadline?.trim() || null,
      entryRequirements: body.entryRequirements?.trim() || null,
      scholarships: body.scholarships?.trim() || null,
      contractSignedAt: body.contractSignedAt
        ? new Date(body.contractSignedAt)
        : null,
      studentsPlaced: body.studentsPlaced,
      confidenceScore: body.verifyLink?.trim() ? 95 : undefined,
    };
  }

  async create(body: SchoolWriteDto, actorId?: string) {
    const base = slugifyId(body.name.trim()) || 'school';
    let id = base;
    let n = 2;
    while (await this.prisma.school.findUnique({ where: { id } })) {
      id = `${base}-${n++}`;
      if (n > 50) throw new ConflictException('Could not assign a school id');
    }
    const data = Object.fromEntries(
      Object.entries({
        ...(this.writeData(body) as object),
        name: body.name.trim(),
        partnership: body.partnership ?? PartnershipType.Indirect,
        status: body.status ?? PartnerStatus.Active,
      }).filter(([, v]) => v !== undefined),
    );
    await this.prisma.school.create({
      data: {
        ...(data as unknown as Prisma.SchoolCreateInput),
        id,
      },
    });
    await this.prisma.schoolChangeLog.create({
      data: { schoolId: id, actorId, summary: 'School added' },
    });
    return this.findOne(id);
  }

  async update(id: string, body: SchoolWriteDto, actorId?: string) {
    await this.findOne(id);
    await this.prisma.school.update({
      where: { id },
      data: this.writeData(body),
    });
    await this.prisma.schoolChangeLog.create({
      data: { schoolId: id, actorId, summary: 'Edited school details' },
    });
    return this.findOne(id);
  }

  private parseCsv(text: string): CsvRow[] {
    let raw = text;
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
    return parse(raw, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    }) as CsvRow[];
  }

  previewCsvText(text: string) {
    const rows = this.parseCsv(text);
    const mapped = rows.map((row, i) => previewInstitutionRow(row, i + 2));
    return {
      total: mapped.length,
      valid: mapped.filter((r) => !r.error).length,
      rows: mapped,
    };
  }

  async confirmCsvText(text: string, actorId?: string) {
    const rows = this.parseCsv(text);
    let upserted = 0;
    let skipped = 0;
    this.researchMatches = 0;
    for (const row of rows) {
      const name = (row.university_name ?? row['INSTITUTION'])?.trim();
      if (!name) {
        skipped++;
        continue;
      }
      await this.upsertCsvRow(row, actorId);
      upserted++;
    }
    return {
      upserted,
      skipped,
      totalRows: rows.length,
      withResearch: this.researchMatches,
    };
  }

  /** Strip UTF-8 BOM and normalize first header cell when CSV starts with `#`. */
  private readCsvText(csvPath: string): string {
    let text = readFileSync(csvPath, 'utf8');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    return text;
  }

  private async upsertCsvRow(row: CsvRow, actorId?: string) {
    if (isAiPortalRow(row) || isCatalogRow(row)) {
      const mapped = isAiPortalRow(row)
        ? mapAiPortalRow(row)
        : mapCatalogRowToSchool(row);
      const name = mapped.name;
      if (!name) return;
      const kb = findKbByName(name);
      const id = kb?.id ?? mapped.id;
      const { id: _m, ...base } = mapped;
      let kbRest: Record<string, unknown> = {};
      if (kb) {
        const { id: _kb, ...rest } = mapKbToSchoolFields(kb);
        kbRest = rest;
      }
      const data = { ...kbRest, ...base } as Prisma.SchoolUpdateInput;
      delete (data as { id?: string }).id;
      this.mergeResearch(data, name, row);
      await this.prisma.school.upsert({
        where: { id },
        create: { ...(data as Prisma.SchoolCreateInput), id },
        update: data,
      });
      await this.prisma.schoolChangeLog.create({
        data: {
          schoolId: id,
          actorId,
          summary: 'Imported from universities list',
        },
      });
      return;
    }
    const name = row['INSTITUTION']?.trim();
    if (!name) return;
    const kb = findKbByName(name);
    const id = kb?.id ?? slugifyId(name);
    const partnership = listedInToPartnership(row['LISTED IN']);
    const countries = parseCountries(row['COUNTRY']);
    const fee = parseFeeUsdBand(row['INTERNATIONAL HEADLINE']);
    const csvData = {
      name,
      kind: row['CATEGORY']?.trim() || null,
      partnership,
      status: defaultStatus(),
      countries,
      location: row['LOCATION']?.trim() || null,
      level: row['LEVEL']?.trim() || null,
      localFeeHeadline: row['LOCAL / HOME HEADLINE']?.trim() || null,
      intlFeeHeadline: row['INTERNATIONAL HEADLINE']?.trim() || null,
      dataConfidence: row['DATA CONFIDENCE']?.trim() || null,
      listedIn: row['LISTED IN']?.trim() || null,
      services: inferServices(row['LEVEL']),
      confidenceScore: confidenceScoreFromLabel(row['DATA CONFIDENCE']),
      feeCurrency: fee.currency ?? null,
      feeUsdLo: fee.lo ?? null,
      feeUsdHi: fee.hi ?? fee.lo ?? null,
      raw: row as unknown as Prisma.InputJsonValue,
    };
    const data = kb
      ? {
          ...mapKbToSchoolFields(kb),
          listedIn: row['LISTED IN']?.trim() || null,
          localFeeHeadline: csvData.localFeeHeadline,
        }
      : csvData;
    this.mergeResearch(data, name, row);
    delete (data as { id?: string }).id;

    await this.prisma.school.upsert({
      where: { id },
      create: { ...(data as Prisma.SchoolCreateInput), id },
      update: data,
    });

    await this.prisma.schoolChangeLog.create({
      data: {
        schoolId: id,
        actorId,
        summary: 'Imported from universities sheet',
        detail: row['LISTED IN'] ?? undefined,
      },
    });
  }

  async importFromCsvPath(csvPath: string, actorId?: string) {
    const text = this.readCsvText(csvPath);
    return this.confirmCsvText(text, actorId);
  }

  /** Attach a matching HTML research sheet. CSV fees and website stay as published. */
  private mergeResearch(
    data: Prisma.SchoolUpdateInput,
    name: string,
    row: CsvRow,
  ) {
    const profile = matchHtmlProfile(this.researchProfiles(), name, {
      level: row.education_level ?? row.LEVEL,
      city: row.city ?? row.LOCATION,
    });
    if (!profile) return;
    const feeLo = typeof data.feeLo === 'number' ? data.feeLo : null;
    const verifyLink = typeof data.verifyLink === 'string' ? data.verifyLink : null;
    const merged = fieldsFromHtmlProfile(profile, {
      city: row.city ?? (typeof data.location === 'string' ? data.location : null),
      feeLo,
      verifyLink,
    });
    Object.assign(data, merged.fields);
    const raw =
      data.raw && typeof data.raw === 'object' && !Array.isArray(data.raw)
        ? (data.raw as Record<string, unknown>)
        : {};
    data.raw = { ...raw, profile: merged.profile } as Prisma.InputJsonValue;
    this.researchMatches++;
  }

  /** Default file is api/data/universities_ai_portal.csv. */
  async importDefaultCsv(actorId?: string) {
    const path = portalCsvCandidates().find((p) => existsSync(p));
    if (!path) {
      throw new BadRequestException(
        'No schools CSV found. Add api/data/universities_ai_portal.csv',
      );
    }
    return this.importFromCsvPath(path, actorId);
  }

  /** Merge full research fields from prototype js/data.js (KB). */
  async enrichFromDataJs(actorId?: string) {
    const kb = loadKbFromDataJs();
    let upserted = 0;
    for (const row of kb) {
      const data = mapKbToSchoolFields(row);
      await this.prisma.school.upsert({
        where: { id: row.id },
        create: data,
        update: data,
      });
      await this.prisma.schoolChangeLog.create({
        data: {
          schoolId: row.id,
          actorId,
          summary: 'Enriched from data.js knowledge base',
        },
      });
      upserted++;
    }
    return { upserted };
  }
}
