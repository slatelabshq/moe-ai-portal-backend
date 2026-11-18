import { IsEmail, IsEnum, IsOptional, IsString } from 'class-validator';
import { UserRole } from '@prisma/client';

export class CreateAccessRequestDto {
  @IsString()
  fullName!: string;

  @IsEmail()
  email!: string;

  @IsOptional()
  @IsString()
  agency?: string;

  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;
}