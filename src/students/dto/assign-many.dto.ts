import { ArrayNotEmpty, IsArray, IsString, MinLength } from 'class-validator';

export class AssignManyDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  studentIds!: string[];

  @IsString()
  @MinLength(1)
  counsellorId!: string;
}
