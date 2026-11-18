import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class UpdateStageDto {
  @ApiProperty({ minimum: 0, maximum: 14 })
  @IsInt()
  @Min(0)
  @Max(14)
  stage!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}
