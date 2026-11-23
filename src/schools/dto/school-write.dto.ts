import { PartnershipType, PartnerStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Min,
  MinLength,
} from 'class-validator';

export class SchoolWriteDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsOptional()
  @IsEnum(PartnershipType)
  partnership?: PartnershipType;

  @IsOptional()
  @IsEnum(PartnerStatus)
  status?: PartnerStatus;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  countries?: string[];

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  schoolGroup?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  services?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  faculties?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  curricula12?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  courses?: string[];

  @IsOptional()
  @IsString()
  overview?: string;

  @IsOptional()
  @IsString()
  level?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  feeLo?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  feeHi?: number;

  @IsOptional()
  @IsString()
  feeCurrency?: string;

  @IsOptional()
  @IsString()
  verifyLink?: string;

  @IsOptional()
  @IsString()
  intake?: string;

  @IsOptional()
  @IsString()
  deadline?: string;

  @IsOptional()
  @IsString()
  entryRequirements?: string;

  @IsOptional()
  @IsString()
  scholarships?: string;

  @IsOptional()
  @IsString()
  contractSignedAt?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  studentsPlaced?: number;
}

export class ImportTextDto {
  @IsString()
  @MinLength(1)
  text!: string;
}
