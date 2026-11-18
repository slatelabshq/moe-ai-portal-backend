import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { JwtAuthGuard } from './jwt-auth.guard';
import { CurrentUser } from './current-user.decorator';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.email.toLowerCase(), dto.password);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  me(
    @CurrentUser()
    user: {
      id: string;
      email: string;
      displayName: string;
      role: string;
      agency: string | null;
      permissions: string[];
      applySlug?: string | null;
    },
  ) {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      agency: user.agency,
      permissions: user.permissions,
      applySlug: user.applySlug,
    };
  }
}
