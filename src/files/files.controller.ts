import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { CompleteUploadDto } from './dto/complete.dto';
import { IntakeUploadDto } from './dto/intake.dto';
import { CoverUploadDto } from './dto/cover.dto';
import { PresignDto } from './dto/presign.dto';
import { FilesService } from './files.service';

@ApiTags('files')
@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Post('cover')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  cover(
    @Body() body: CoverUploadDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.files.uploadCover(body.contentBase64, body.mimeType, user.id);
  }

  @Post('presign')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  presign(@Body() dto: PresignDto, @CurrentUser() user: { id: string }) {
    return this.files.createPresignedUpload(
      dto.purpose,
      dto.mimeType,
      dto.sizeBytes,
      user.id,
      dto.studentId,
    );
  }

  @Post('intake')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  intake(@Body() dto: IntakeUploadDto, @CurrentUser() user: { id: string }) {
    return this.files.intakeUpload(dto, user.id);
  }

  @Post(':id/complete')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  complete(@Param('id') id: string, @Body() dto: CompleteUploadDto) {
    return this.files.completeUpload(id, dto.extractedText);
  }
}
