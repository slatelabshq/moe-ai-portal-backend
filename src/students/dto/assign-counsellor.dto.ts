import { IsString, MinLength } from 'class-validator';

export class AssignCounsellorDto {
  @IsString()
  @MinLength(1)
  counsellorId!: string;
}