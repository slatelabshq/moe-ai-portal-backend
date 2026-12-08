import {
  Body,
  Controller,
  Get,
  Header,
  Patch,
  Post,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { BrandingService } from './branding.service';
import { LogoUploadDto } from './dto/logo.dto';
import { UpdateBrandingDto } from './dto/update-branding.dto';

@ApiTags('branding')
@Controller('branding')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class BrandingController {
  constructor(private readonly branding: BrandingService) {}

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.branding.getForUser(user);
  }

  @Patch('me')
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateBrandingDto) {
    return this.branding.update(user, dto);
  }

  @Get('me/logo-original')
  @Header('Cache-Control', 'private, max-age=60')
  async logoOriginal(@CurrentUser() user: AuthUser) {
    const file = await this.branding.readOriginal(user);
    return new StreamableFile(file.bytes, { type: file.mimeType });
  }

  @Post('me/logo')
  logo(
    @CurrentUser() user: AuthUser,
    @Body() body: LogoUploadDto,
  ) {
    return this.branding.uploadLogo(user, body);
  }
}