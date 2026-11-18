import { Injectable } from '@nestjs/common';
import { AuthUser } from '../auth/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateBrandingDto } from './dto/update-branding.dto';

@Injectable()
export class BrandingService {
  constructor(private readonly prisma: PrismaService) {}

  async getForUser(user: AuthUser) {
    const row = await this.prisma.brandingProfile.findUnique({
      where: { userId: user.id },
    });
    return row ?? { defaultCover: 'oxford-spires-dusk' };
  }

  async update(user: AuthUser, dto: UpdateBrandingDto) {
    return this.prisma.brandingProfile.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...dto },
      update: dto,
    });
  }
}