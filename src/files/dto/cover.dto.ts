import { IsString, MinLength } from 'class-validator';

export class CoverUploadDto {
  @IsString()
  @MinLength(8)
  contentBase64!: string;

  @IsString()
  mimeType!: string;
}
