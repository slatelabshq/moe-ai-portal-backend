import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { SchoolsService } from '../src/schools/schools.service';

async function run() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  const schools = app.get(SchoolsService);
  const result = await schools.enrichFromDataJs();
  console.log(result);
  await app.close();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
