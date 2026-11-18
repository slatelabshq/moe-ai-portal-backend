import { NestFactory } from '@nestjs/core';
import { PartnershipType, PartnerStatus } from '@prisma/client';
import { readFileSync } from 'fs';
import { join } from 'path';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

type PartnerRow = { name: string; type?: string; country?: string; note?: string };
type GroupRow = {
  name: string;
  pt?: string;
  members?: string[];
  count?: string | number;
  note?: string;
};
type MemRow = { name: string; note?: string };

function loadConsts() {
  const path = join(process.cwd(), '..', 'js', 'data.js');
  const code = readFileSync(path, 'utf8');
  const fn = new Function(
    `${code}\nreturn { PARTNERS, GROUPS, MEMBERSHIPS };`,
  ) as () => {
    PARTNERS: PartnerRow[];
    GROUPS: GroupRow[];
    MEMBERSHIPS: MemRow[];
  };
  return fn();
}

async function run() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  const prisma = app.get(PrismaService);
  const { PARTNERS, GROUPS, MEMBERSHIPS } = loadConsts();

  for (const p of PARTNERS) {
    const existing = await prisma.partner.findFirst({ where: { name: p.name } });
    if (existing) continue;
    await prisma.partner.create({
      data: {
        name: p.name,
        partnerType: p.type ?? null,
        country: p.country ?? null,
        notes: p.note ?? null,
        status: PartnerStatus.Active,
      },
    });
  }

  for (const g of GROUPS) {
    const existing = await prisma.schoolGroup.findFirst({ where: { name: g.name } });
    if (existing) continue;
    await prisma.schoolGroup.create({
      data: {
        name: g.name,
        partnership: g.pt === 'Direct' ? PartnershipType.Direct : PartnershipType.Indirect,
        memberNames: g.members ?? [],
        countLabel: g.count != null ? String(g.count) : null,
        notes: g.note ?? null,
        status: PartnerStatus.Active,
      },
    });
  }

  for (const m of MEMBERSHIPS) {
    const existing = await prisma.membershipOrg.findFirst({ where: { name: m.name } });
    if (existing) continue;
    await prisma.membershipOrg.create({
      data: {
        name: m.name,
        notes: m.note ?? null,
        status: PartnerStatus.Active,
      },
    });
  }

  console.log({ partners: PARTNERS.length, groups: GROUPS.length, memberships: MEMBERSHIPS.length });
  await app.close();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});