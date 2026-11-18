import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, School } from '@prisma/client';
import { readFileSync } from 'fs';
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
  slugifyId,
} from './school-import.util';
import {
  findKbByName,
  loadKbFromDataJs,
  mapKbToSchoolFields,
} from './load-kb';

type CsvRow = Record<string, string>;

@Injectable()
export class SchoolsService {
  constructor(private readonly prisma: PrismaService) {}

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

  async findOne(id: string): Promise<School> {
    const school = await this.prisma.school.findUnique({ where: { id } });
    if (!school) throw new NotFoundException('School not found');
    return school;
  }

  /** Strip UTF-8 BOM and normalize first header cell when CSV starts with `#`. */
  private readCsvText(csvPath: string): string {
    let text = readFileSync(csvPath, 'utf8');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    return text;
  }

  async importFromCsvPath(csvPath: string, actorId?: string) {
    const text = this.readCsvText(csvPath);
    const rows = parse(text, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    }) as CsvRow[];

    let upserted = 0;
    for (const row of rows) {
      const name = row['INSTITUTION']?.trim();
      if (!name) continue;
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

      await this.prisma.school.upsert({
        where: { id },
        create: { id, ...data },
        update: data,
      });

      await this.prisma.schoolChangeLog.create({
        data: {
          schoolId: id,
          actorId,
          summary: 'Imported from universities CSV',
          detail: row['LISTED IN'] ?? undefined,
        },
      });
      upserted++;
    }
    return { upserted, totalRows: rows.length };
  }

  /** Default path: repo root universities_main.csv (sibling of api/). */
  async importDefaultCsv(actorId?: string) {
    const path = join(process.cwd(), '..', 'universities_main.csv');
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
