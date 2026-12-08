import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PutObjectCommand,
  S3Client,
  GetObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { GroqService, IntakeProfile } from '../groq/groq.service';
import { PrismaService } from '../prisma/prisma.service';
import { prepareDocument } from './extract-document';
import { stageLabel } from '../students/stages';

@Injectable()
export class FilesService {
  private readonly client: S3Client | null;
  private readonly bucket: string;
  private readonly configured: boolean;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly groq: GroqService,
  ) {
    const endpoint = config.get<string>('R2_ENDPOINT');
    const accessKeyId = config.get<string>('R2_ACCESS_KEY_ID');
    const secretAccessKey = config.get<string>('R2_SECRET_ACCESS_KEY');
    this.bucket = config.get<string>('R2_BUCKET') ?? 'moe-portal';
    this.configured = Boolean(
      endpoint && accessKeyId && secretAccessKey && this.bucket,
    );
    this.client = this.configured
      ? new S3Client({
          region: 'auto',
          endpoint,
          credentials: { accessKeyId: accessKeyId!, secretAccessKey: secretAccessKey! },
        })
      : null;
  }

  async createPresignedUpload(
    purpose: string,
    mimeType: string,
    sizeBytes: number,
    uploadedBy?: string,
    studentId?: string,
  ) {
    const id = randomUUID();
    const bucketKey = `${purpose}/${id}`;

    const record = await this.prisma.fileObject.create({
      data: {
        id,
        bucketKey,
        purpose,
        mimeType,
        sizeBytes,
        uploadedBy,
        studentId,
      },
    });

    if (!this.configured || !this.client) {
      return {
        fileId: record.id,
        bucketKey,
        uploadUrl: null as string | null,
        devMode: true,
        message:
          'R2 is not configured. Store metadata only; set R2_* env vars for presigned uploads.',
      };
    }

    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: bucketKey,
      ContentType: mimeType,
      ContentLength: sizeBytes,
    });
    const uploadUrl = await getSignedUrl(this.client, command, {
      expiresIn: 600,
    });
    return { fileId: record.id, bucketKey, uploadUrl, devMode: false };
  }

  async completeUpload(fileId: string, extractedText?: string) {
    const file = await this.prisma.fileObject.findUnique({
      where: { id: fileId },
    });
    if (!file) throw new NotFoundException('File not found');

    let intakeStarted = false;
    if (file.purpose === 'intake' && file.studentId && extractedText?.trim()) {
      intakeStarted = true;
      const profile = await this.groq.extractIntakeProfile(extractedText);
      if (profile) await this.applyProfile(file.studentId, profile);
    } else if (file.purpose === 'intake' && file.studentId && this.client) {
      intakeStarted = true;
      try {
        const obj = await this.client.send(
          new GetObjectCommand({
            Bucket: this.bucket,
            Key: file.bucketKey,
          }),
        );
        const text = await obj.Body?.transformToString('utf-8');
        if (text) {
          const profile = await this.groq.extractIntakeProfile(text);
          if (profile) await this.applyProfile(file.studentId, profile);
        }
      } catch {
        /* R2 read optional */
      }
    }

    if (file.studentId) {
      await this.prisma.student.update({
        where: { id: file.studentId },
        data: {
          documentNames: {
            push: file.bucketKey.split('/').pop() ?? file.id,
          },
        },
      });
    }

    return {
      ok: true,
      fileId: file.id,
      bucketKey: file.bucketKey,
      intakeJob: intakeStarted,
    };
  }

  async storeObject(
    purpose: string,
    mimeType: string,
    bytes: Buffer,
    uploadedBy?: string,
  ) {
    if (!this.client) {
      throw new BadRequestException(
        'File storage is not configured. Check the R2 settings on the API.',
      );
    }
    const id = randomUUID();
    const ext =
      mimeType === 'image/png'
        ? 'png'
        : mimeType === 'image/webp'
          ? 'webp'
          : mimeType === 'image/gif'
            ? 'gif'
            : mimeType === 'application/pdf'
              ? 'pdf'
              : mimeType.includes('word')
                ? 'docx'
                : mimeType.startsWith('text/')
                  ? 'txt'
                  : mimeType === 'image/jpeg'
                    ? 'jpg'
                    : 'bin';
    const bucketKey = `${purpose}/${id}.${ext}`;
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: bucketKey,
        Body: bytes,
        ContentType: mimeType,
      }),
    );
    return this.prisma.fileObject.create({
      data: {
        id,
        bucketKey,
        purpose,
        mimeType,
        sizeBytes: bytes.length,
        uploadedBy,
      },
    });
  }

  async readStored(fileId: string) {
    const file = await this.prisma.fileObject.findUnique({ where: { id: fileId } });
    if (!file) throw new NotFoundException('File not found');
    if (!this.client) throw new BadRequestException('File storage is not configured.');
    const obj = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: file.bucketKey }),
    );
    const bytes = Buffer.from(await obj.Body!.transformToByteArray());
    return { bytes, mimeType: file.mimeType || 'image/png' };
  }

  async presignedDownload(fileId: string, expiresIn = 3600) {
    const file = await this.prisma.fileObject.findUnique({
      where: { id: fileId },
    });
    if (!file) throw new NotFoundException('File not found');
    if (!this.client) {
      throw new BadRequestException('R2 not configured');
    }
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: file.bucketKey,
    });
    const url = await getSignedUrl(this.client, command, { expiresIn });
    return { url };
  }

  async saveStudentFiles(
    studentId: string,
    documents: { filename: string; mimeType: string; contentBase64: string }[],
    uploadedBy?: string,
  ) {
    for (const doc of documents) {
      const type = doc.mimeType || 'application/octet-stream';
      const bytes = Buffer.from(
        doc.contentBase64.replace(/^data:[^;]+;base64,/, ''),
        'base64',
      );
      if (!bytes.length) throw new BadRequestException(`${doc.filename} is empty.`);
      if (bytes.length > 8 * 1024 * 1024) {
        throw new BadRequestException(`${doc.filename} must be 8 MB or smaller.`);
      }
      const stored = await this.storeObject('student-document', type, bytes, uploadedBy);
      await this.prisma.fileObject.update({
        where: { id: stored.id },
        data: { studentId },
      });
      await this.prisma.student.update({
        where: { id: studentId },
        data: { documentNames: { push: doc.filename || 'document' } },
      });
    }
  }

  async uploadCover(contentBase64: string, mimeType: string, uploadedBy?: string) {
    const type = (mimeType || '').toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(type)) {
      throw new BadRequestException('Use a JPG, PNG, WebP, or GIF image.');
    }
    const bytes = Buffer.from(contentBase64.replace(/^data:[^;]+;base64,/, ''), 'base64');
    if (!bytes.length) throw new BadRequestException('The image is empty.');
    if (bytes.length > 8 * 1024 * 1024) {
      throw new BadRequestException('Cover images must be 8 MB or smaller.');
    }
    const file = await this.storeObject('cover', type, bytes, uploadedBy);
    const signed = await this.presignedDownload(file.id, 60 * 60 * 24 * 7);
    return { coverKey: `r2:${file.id}`, coverUrl: signed.url };
  }

  async resolveCoverUrl(coverKey?: string | null) {
    if (!coverKey?.startsWith('r2:')) return null;
    try {
      const signed = await this.presignedDownload(coverKey.slice(3), 60 * 60 * 24 * 7);
      return signed.url;
    } catch {
      return null;
    }
  }

  async intakeUpload(
    input: {
      filename: string;
      mimeType: string;
      contentBase64: string;
      studentId?: string;
      formType?: string;
    },
    userId: string,
  ) {
    const raw = input.contentBase64.replace(/^data:[^;]+;base64,/, '');
    let bytes: Buffer;
    try {
      bytes = Buffer.from(raw, 'base64');
    } catch {
      throw new BadRequestException('The file could not be read.');
    }
    if (!bytes.length) throw new BadRequestException('The file is empty.');
    if (bytes.length > 15 * 1024 * 1024) {
      throw new BadRequestException('Files must be 15 MB or smaller.');
    }

    const prepared = await prepareDocument(input.filename, input.mimeType, bytes);
    const profile =
      prepared.kind === 'text'
        ? await this.groq.extractIntakeProfile(prepared.text)
        : await this.groq.extractIntakeFromImage(prepared.base64, prepared.mimeType);

    if (!profile) {
      throw new BadRequestException(
        this.groq.configured
          ? 'The document was read, but no student fields could be extracted. Try a clearer file.'
          : 'Document reading is not configured. Set GROQ_API_KEY and try again.',
      );
    }

    const hint =
      input.formType && input.formType !== 'Detect from the document'
        ? input.formType
        : undefined;
    if (hint) profile.formType = hint;

    const student = await this.upsertFromProfile(
      profile,
      userId,
      input.studentId,
      input.filename,
    );

    const stored = await this.storeObject(
      'intake',
      input.mimeType || 'application/octet-stream',
      bytes,
      userId,
    );
    await this.prisma.fileObject.update({
      where: { id: stored.id },
      data: { studentId: student.id },
    });

    return {
      studentId: student.id,
      duplicate: student.duplicate,
      profile,
      student: {
        id: student.id,
        name: student.name,
        phone: student.phone,
        service: student.service,
        faculty: student.faculty,
        destinations: student.destinations,
        budgetUsd: student.budgetUsd,
        yearGroup: student.yearGroup,
        sport: student.sport,
        formType: student.formType,
        curriculum: student.curriculum,
        application: student.application,
      },
    };
  }

  private async applyProfile(studentId: string, profile: IntakeProfile) {
    const data = profilePatch(profile);
    await this.prisma.student.update({
      where: { id: studentId },
      data: { ...data, intakeProfile: profile as Prisma.InputJsonValue },
    });
  }

  private async upsertFromProfile(
    profile: IntakeProfile,
    userId: string,
    studentId: string | undefined,
    filename: string,
  ) {
    const patch = profilePatch(profile);
    const name = (profile.name || '').trim();
    const phone = profile.phone?.trim();

    if (studentId) {
      const existing = await this.prisma.student.findUnique({ where: { id: studentId } });
      if (!existing) throw new NotFoundException('Student not found');
      const updated = await this.prisma.student.update({
        where: { id: studentId },
        data: {
          ...patch,
          ...(name ? { name } : {}),
          documentNames: { push: filename },
          intakeProfile: profile as Prisma.InputJsonValue,
        },
      });
      return { ...updated, duplicate: false };
    }

    const or: Prisma.StudentWhereInput[] = [];
    if (phone) or.push({ phone });
    if (name) or.push({ name: { equals: name, mode: 'insensitive' } });
    const match = or.length
      ? await this.prisma.student.findFirst({
          where: { counsellorId: userId, OR: or },
          orderBy: { updatedAt: 'desc' },
        })
      : null;

    if (match) {
      const updated = await this.prisma.student.update({
        where: { id: match.id },
        data: {
          ...patch,
          ...(name ? { name } : {}),
          documentNames: { push: filename },
          intakeProfile: profile as Prisma.InputJsonValue,
        },
      });
      return { ...updated, duplicate: true };
    }

    const created = await this.prisma.student.create({
      data: {
        name: name || `Intake ${new Date().toLocaleDateString('en-GB')}`,
        phone: phone || null,
        counsellorId: userId,
        service: patch.service ?? "Bachelor's",
        faculty: patch.faculty,
        destinations: patch.destinations ?? [],
        budgetUsd: patch.budgetUsd ?? 16000,
        curriculum: patch.curriculum ?? [],
        yearGroup: patch.yearGroup,
        sport: patch.sport,
        boarding: patch.boarding,
        subject: patch.subject,
        foundationType: patch.foundationType,
        summerType: patch.summerType,
        formType: patch.formType ?? 'General',
        application: patch.application,
        intakeProfile: profile as Prisma.InputJsonValue,
        documentNames: [filename],
        stage: 0,
        stageHistory: {
          create: {
            stage: 0,
            label: stageLabel(0),
            reason: 'Created from uploaded documents',
          },
        },
      },
    });
    return { ...created, duplicate: false };
  }
}

const SERVICES = new Set([
  'Summer',
  'K–12',
  'K-12',
  'Pathways',
  'Sports Pathways',
  "Bachelor's",
  'Postgraduate',
]);

function asStrings(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value.map((v) => String(v).trim()).filter(Boolean);
  return items.length ? items : undefined;
}

type ProfileFields = {
  phone?: string;
  service?: string;
  faculty?: string;
  destinations?: string[];
  budgetUsd?: number;
  curriculum?: string[];
  yearGroup?: string;
  sport?: string;
  boarding?: string;
  subject?: string;
  foundationType?: string;
  summerType?: string;
  formType?: string;
  application?: Prisma.InputJsonValue;
};

function profilePatch(profile: IntakeProfile): ProfileFields {
  const serviceRaw = profile.service?.trim();
  const service =
    serviceRaw === 'K-12' ? 'K–12' : serviceRaw && SERVICES.has(serviceRaw) ? serviceRaw : undefined;
  const budget = Number(profile.budgetUsd);
  const application = profile.application
    ? Object.fromEntries(
        Object.entries(profile.application)
          .filter(([, v]) => v != null && String(v).trim())
          .map(([k, v]) => [k, String(v).trim()]),
      )
    : undefined;
  return {
    ...(profile.phone?.trim() ? { phone: profile.phone.trim() } : {}),
    ...(service ? { service } : {}),
    ...(profile.faculty?.trim() ? { faculty: profile.faculty.trim() } : {}),
    ...(asStrings(profile.destinations)
      ? { destinations: asStrings(profile.destinations) }
      : {}),
    ...(Number.isFinite(budget) && budget > 0 ? { budgetUsd: Math.round(budget) } : {}),
    ...(asStrings(profile.curriculum) ? { curriculum: asStrings(profile.curriculum) } : {}),
    ...(profile.yearGroup?.trim() ? { yearGroup: profile.yearGroup.trim() } : {}),
    ...(profile.sport?.trim() ? { sport: profile.sport.trim() } : {}),
    ...(profile.boarding?.trim() ? { boarding: profile.boarding.trim() } : {}),
    ...(profile.subject?.trim() ? { subject: profile.subject.trim() } : {}),
    ...(profile.foundationType?.trim()
      ? { foundationType: profile.foundationType.trim() }
      : {}),
    ...(profile.summerType?.trim() ? { summerType: profile.summerType.trim() } : {}),
    ...(profile.formType?.trim() ? { formType: profile.formType.trim() } : {}),
    ...(application && Object.keys(application).length
      ? { application }
      : {}),
  };
}
