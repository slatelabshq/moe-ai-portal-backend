import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'adaeze@morganoxford.example' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'counsel-2026' })
  @IsString()
  @MinLength(4)
  password!: string;
}
