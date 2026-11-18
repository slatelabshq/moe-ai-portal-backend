import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module';
import { FilesModule } from './files/files.module';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { SchoolsModule } from './schools/schools.module';
import { StudentsModule } from './students/students.module';
import { SearchModule } from './search/search.module';
import { ProposalsModule } from './proposals/proposals.module';
import { AccessModule } from './access/access.module';
import { PublicModule } from './public/public.module';
import { BrandingModule } from './branding/branding.module';
import { PartnersModule } from './partners/partners.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    HealthModule,
    AuthModule,
    FilesModule,
    SchoolsModule,
    StudentsModule,
    SearchModule,
    ProposalsModule,
    AccessModule,
    PublicModule,
    BrandingModule,
    PartnersModule,
  ],
})
export class AppModule {}
