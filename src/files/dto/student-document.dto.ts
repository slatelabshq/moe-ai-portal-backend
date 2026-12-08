import { Type } from 'class-transformer';
import { IsArray, IsOptional, IsString, MinLength, ValidateNested } from 'class-validator';

export class StudentDocumentDto {
  @IsString()
  filename!: string;

  @IsString()
  mimeType!: string;

  @IsString()
  @MinLength(8)
  contentBase64!: string;
}

export class StudentDocumentsField {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => StudentDocumentDto)
  documents?: StudentDocumentDto[];
}
