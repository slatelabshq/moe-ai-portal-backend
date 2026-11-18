import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { SchoolsService } from '../src/schools/schools.service';
import { join } from 'path';

async function run() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  const schools = app.get(SchoolsService);
  const csvArg = process.argv[2];
  const csvPath = csvArg
    ? csvArg
    : join(process.cwd(), '..', 'universities_main.csv');
  const result = await schools.importFromCsvPath(csvPath);
  console.log(result);
  await app.close();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
