import { IsOptional, IsString, MinLength } from 'class-validator';

export class IntakeUploadDto {
  @IsString()
  @MinLength(1)
  filename!: string;

  @IsString()
  mimeType!: string;

  @IsString()
  @MinLength(1)
  contentBase64!: string;

  @IsOptional()
  @IsString()
  studentId?: string;

  @IsOptional()
  @IsString()
  formType?: string;
}
