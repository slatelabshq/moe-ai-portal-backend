import { Injectable, NotFoundException } from '@nestjs/common';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import { stageLabel } from '../students/stages';
import { PublicApplyDto } from './dto/public-apply.dto';

@Injectable()
export class PublicService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
  ) {}

  async resolveCounsellorToken(token: string) {
    const bySlug = await this.prisma.user.findFirst({
      where: { applySlug: token, active: true },
      select: {
        id: true,
        displayName: true,
        agency: true,
        branding: true,
      },
    });
    if (bySlug) return bySlug;

    const byId = await this.prisma.user.findFirst({
      where: { id: token, active: true },
      select: {
        id: true,
        displayName: true,
        agency: true,
        branding: true,
      },
    });
    if (byId) return byId;

    throw new NotFoundException('Counsellor link not found');
  }

  async submitApplication(token: string, dto: PublicApplyDto) {
    const counsellor = await this.resolveCounsellorToken(token);
  const stage = 0;
    const student = await this.prisma.student.create({
      data: {
        name: dto.name,
        phone: dto.phone,
        service: dto.service ?? "Bachelor's",
        destinations: dto.destinations ?? [],
        formType: dto.formType ?? 'General',
        counsellorId: counsellor.id,
        application: {
          ...(dto.application ?? {}),
          ...(dto.email ? { email: dto.email } : {}),
        },
        faculty:
          dto.application?.course?.trim() ||
          dto.application?.courseInterest?.trim() ||
          null,
        stage,
        stageHistory: {
          create: {
            stage,
            label: stageLabel(stage),
            reason: 'Public application form',
          },
        },
      },
    });
    if (dto.documents?.length) {
      await this.files.saveStudentFiles(student.id, dto.documents, counsellor.id);
    }
    return { studentId: student.id, counsellor: counsellor.displayName };
  }
}