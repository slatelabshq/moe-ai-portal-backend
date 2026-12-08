import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AuthUser } from '../auth/auth-user';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateBrandingDto } from './dto/update-branding.dto';

const LOGO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function decodeLogo(contentBase64: string, mimeType: string, maxMb: number) {
  const type = (mimeType || '').toLowerCase();
  if (!LOGO_TYPES.has(type)) {
    throw new BadRequestException('Use a JPG, PNG, WebP, or GIF image.');
  }
  const raw = contentBase64.replace(/^data:[^;]+;base64,/, '');
  const bytes = Buffer.from(raw, 'base64');
  if (!bytes.length) throw new BadRequestException('The image is empty.');
  if (bytes.length > maxMb * 1024 * 1024) {
    throw new BadRequestException(`Images must be ${maxMb} MB or smaller.`);
  }
  return { bytes, mimeType: type };
}

@Injectable()
export class BrandingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
  ) {}

  async getForUser(user: AuthUser) {
    const row = await this.prisma.brandingProfile.findUnique({
      where: { userId: user.id },
    });
    if (!row) return { defaultCover: 'oxford-spires-dusk', logoUrl: null, coverUrl: null };
    return {
      ...row,
      logoUrl: await this.logoUrl(row.logoFileId),
      coverUrl: await this.files.resolveCoverUrl(row.defaultCover),
    };
  }

  async uploadLogo(
    user: AuthUser,
    input: {
      contentBase64: string;
      mimeType: string;
      originalBase64?: string;
      originalMimeType?: string;
    },
  ) {
    const cropped = decodeLogo(input.contentBase64, input.mimeType, 2);
    const file = await this.files.storeObject(
      'branding-logo',
      cropped.mimeType,
      cropped.bytes,
      user.id,
    );
    let originalId: string | undefined;
    if (input.originalBase64) {
      const original = decodeLogo(
        input.originalBase64,
        input.originalMimeType || input.mimeType,
        8,
      );
      const originalFile = await this.files.storeObject(
        'branding-logo-original',
        original.mimeType,
        original.bytes,
        user.id,
      );
      originalId = originalFile.id;
    }
    await this.prisma.brandingProfile.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        logoFileId: file.id,
        ...(originalId ? { logoOriginalFileId: originalId } : {}),
      },
      update: {
        logoFileId: file.id,
        ...(originalId ? { logoOriginalFileId: originalId } : {}),
      },
    });
    return this.getForUser(user);
  }

  async readOriginal(user: AuthUser) {
    const row = await this.prisma.brandingProfile.findUnique({
      where: { userId: user.id },
    });
    const fileId = row?.logoOriginalFileId || row?.logoFileId;
    if (!fileId) throw new NotFoundException('No logo yet');
    return this.files.readStored(fileId);
  }

  private async logoUrl(fileId: string | null) {
    if (!fileId) return null;
    try {
      const signed = await this.files.presignedDownload(fileId);
      return signed.url;
    } catch {
      return null;
    }
  }

  async update(user: AuthUser, dto: UpdateBrandingDto) {
    return this.prisma.brandingProfile.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...dto },
      update: dto,
    });
  }
}