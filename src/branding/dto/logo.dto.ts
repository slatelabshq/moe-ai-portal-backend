import { IsOptional, IsString, MinLength } from 'class-validator';

export class LogoUploadDto {
  @IsString()
  @MinLength(8)
  contentBase64!: string;

  @IsString()
  mimeType!: string;

  @IsOptional()
  @IsString()
  originalBase64?: string;

  @IsOptional()
  @IsString()
  originalMimeType?: string;
}
