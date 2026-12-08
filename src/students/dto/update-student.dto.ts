import {
  IsArray,
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Min,
  MinLength,
} from 'class-validator';

export class UpdateStudentDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  service?: string;

  @IsOptional()
  @IsString()
  faculty?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  destinations?: string[];

  @IsOptional()
  @IsInt()
  @Min(1)
  budgetUsd?: number;

  @IsOptional()
  @IsString()
  budgetCurrency?: string;

  @IsOptional()
  @IsBoolean()
  consultationDone?: boolean;

  @IsOptional()
  @IsString()
  yearGroup?: string;

  @IsOptional()
  @IsString()
  sport?: string;

  @IsOptional()
  @IsString()
  formType?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  curriculum?: string[];

  @IsOptional()
  @IsObject()
  application?: Record<string, string>;

  /** Schools kept for the proposal. Must be ids from the latest search. */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  selectedSchoolIds?: string[];
}