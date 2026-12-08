import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
  OnModuleInit,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { User, UserRole } from '@prisma/client';
import { compare, hash } from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';

const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  Counsellor: [
    'students',
    'search',
    'compare',
    'proposals',
    'pipeline',
    'brand',
  ],
  Agent: ['students', 'search', 'compare', 'proposals', 'pipeline', 'brand'],
  BD: ['schools', 'addschool', 'partners'],
  Admin: [
    'overview',
    'admissions',
    'schools',
    'addschool',
    'partners',
    'assign',
    'access',
    'students',
    'search',
    'compare',
    'proposals',
    'pipeline',
    'brand',
  ],
};

@Injectable()
export class AuthService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async onModuleInit() {
    try {
      await this.bootstrapAdmin();
    } catch (err) {
      console.error(
        'Bootstrap admin skipped. Confirm DATABASE_URL and that prisma db push has run.',
        err instanceof Error ? err.message : err,
      );
    }
  }

  /** One real admin, only when BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD are set and that email does not exist yet. */
  private async bootstrapAdmin() {
    const email = this.config.get<string>('BOOTSTRAP_ADMIN_EMAIL')?.toLowerCase();
    const password = this.config.get<string>('BOOTSTRAP_ADMIN_PASSWORD');
    const name = this.config.get<string>('BOOTSTRAP_ADMIN_NAME') ?? 'Administrator';
    if (!email || !password) return;
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) return;
    await this.prisma.user.create({
      data: {
        email,
        passwordHash: await hash(password, 10),
        displayName: name,
        role: 'Admin',
        permissions: ROLE_PERMISSIONS.Admin,
        applySlug: email.split('@')[0],
      },
    });
  }

  async validateUser(email: string, password: string): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      throw new UnauthorizedException('Invalid email or password.');
    }
    const ok = await compare(password, user.passwordHash);
    if (!ok) throw new UnauthorizedException('Invalid email or password.');
    if (!user.active) {
      throw new UnauthorizedException(
        'This account has been removed. Contact an administrator if you need access.',
      );
    }
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastSeenAt: new Date() },
    });
    return user;
  }

  async login(email: string, password: string) {
    const user = await this.validateUser(email, password);
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
      role: user.role,
      permissions: user.permissions,
    });
    return {
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        agency: user.agency,
        permissions: user.permissions,
        applySlug: user.applySlug,
        mustChangePassword: user.mustChangePassword,
      },
    };
  }

  async changePassword(
    userId: string,
    newPassword: string,
    confirmPassword: string,
  ) {
    if (newPassword !== confirmPassword) {
      throw new BadRequestException('Passwords do not match.');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash: await hash(newPassword, 10),
        mustChangePassword: false,
      },
    });
    return { ok: true };
  }

  serializeUser(user: User) {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      agency: user.agency,
      permissions: user.permissions,
      applySlug: user.applySlug,
      mustChangePassword: user.mustChangePassword,
    };
  }

  jwtSecret(): string {
    return this.config.get<string>('JWT_SECRET') ?? 'dev-only-change-me';
  }
}
