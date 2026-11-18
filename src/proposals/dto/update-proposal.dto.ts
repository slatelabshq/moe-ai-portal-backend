import { IsArray, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateProposalDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  message?: string;

  @IsOptional()
  @IsString()
  coverKey?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  schoolIds?: string[];

  @IsOptional()
  @IsString()
  status?: string;
}