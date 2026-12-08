import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { StudentDocumentDto } from '../../files/dto/student-document.dto';

export class CreateStudentDto {
  @ApiPropertyOptional()
  @IsString()
  @MinLength(1)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional({ default: "Bachelor's" })
  @IsOptional()
  @IsString()
  service?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(14)
  stage?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  destinations?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  budgetUsd?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  consultationDone?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  formType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  application?: Record<string, string>;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => StudentDocumentDto)
  documents?: StudentDocumentDto[];
}
