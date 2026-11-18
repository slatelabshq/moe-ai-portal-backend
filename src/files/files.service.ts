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
import { GroqService } from '../groq/groq.service';
import { PrismaService } from '../prisma/prisma.service';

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
      if (profile) {
        await this.prisma.student.update({
          where: { id: file.studentId },
          data: {
            intakeProfile: profile,
            ...(profile.service ? { service: profile.service } : {}),
            ...(profile.faculty ? { faculty: profile.faculty } : {}),
            ...(profile.destinations ? { destinations: profile.destinations } : {}),
            ...(profile.budgetUsd ? { budgetUsd: profile.budgetUsd } : {}),
            ...(profile.curriculum ? { curriculum: profile.curriculum } : {}),
          },
        });
      }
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
          if (profile) {
            await this.prisma.student.update({
              where: { id: file.studentId },
              data: {
                intakeProfile: profile,
                ...(profile.service ? { service: profile.service } : {}),
                ...(profile.faculty ? { faculty: profile.faculty } : {}),
                ...(profile.destinations
                  ? { destinations: profile.destinations }
                  : {}),
                ...(profile.budgetUsd ? { budgetUsd: profile.budgetUsd } : {}),
                ...(profile.curriculum ? { curriculum: profile.curriculum } : {}),
              },
            });
          }
        }
      } catch {
        /* R2 read optional */
      }
    }

    return {
      ok: true,
      fileId: file.id,
      bucketKey: file.bucketKey,
      intakeJob: intakeStarted,
    };
  }

  async presignedDownload(fileId: string) {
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
    const url = await getSignedUrl(this.client, command, { expiresIn: 3600 });
    return { url };
  }
}
