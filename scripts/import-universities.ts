import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { SchoolsService } from '../src/schools/schools.service';
import { existsSync } from 'fs';
import { join } from 'path';

function defaultCsvPath(): string {
  const candidates = [
    join(process.cwd(), 'data', 'universities_catalog.csv'),
    join(process.cwd(), 'data', 'universities_main.csv'),
    join(process.cwd(), '..', 'universities_catalog.csv'),
    join(process.cwd(), '..', 'universities_main.csv'),
  ];
  const found = candidates.find((p) => existsSync(p));
  if (!found) {
    throw new Error(
      'No CSV found. Copy universities_catalog.csv to api/data/',
    );
  }
  return found;
}

async function run() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  const schools = app.get(SchoolsService);
  const csvArg = process.argv[2];
  const csvPath = csvArg ? csvArg : defaultCsvPath();
  const result = await schools.importFromCsvPath(csvPath);
  console.log(result);
  await app.close();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
