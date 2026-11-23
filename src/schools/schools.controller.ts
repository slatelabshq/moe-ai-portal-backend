import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ImportTextDto, SchoolWriteDto } from './dto/school-write.dto';
import { SchoolsService } from './schools.service';

@ApiTags('schools')
@Controller('schools')
export class SchoolsController {
  constructor(private readonly schools: SchoolsService) {}

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  list(
    @Query('q') q?: string,
    @Query('partnership') partnership?: string,
    @Query('skip') skip?: string,
    @Query('take') take?: string,
  ) {
    return this.schools.findAll({
      q,
      partnership,
      skip: skip ? parseInt(skip, 10) : undefined,
      take: take ? parseInt(take, 10) : undefined,
    });
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  create(
    @CurrentUser() user: { id: string; role: UserRole },
    @Body() body: SchoolWriteDto,
  ) {
    this.assertWriter(user);
    return this.schools.create(body, user.id);
  }

  @Post('import/preview')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  previewImport(
    @CurrentUser() user: { id: string; role: UserRole },
    @Body() body: ImportTextDto,
  ) {
    this.assertWriter(user);
    return this.schools.previewCsvText(body.text);
  }

  @Post('import/confirm')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  confirmImport(
    @CurrentUser() user: { id: string; role: UserRole },
    @Body() body: ImportTextDto,
  ) {
    this.assertWriter(user);
    return this.schools.confirmCsvText(body.text, user.id);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  one(@Param('id') id: string) {
    return this.schools.findOne(id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  update(
    @CurrentUser() user: { id: string; role: UserRole },
    @Param('id') id: string,
    @Body() body: SchoolWriteDto,
  ) {
    this.assertWriter(user);
    return this.schools.update(id, body, user.id);
  }

  private assertWriter(user: { role: UserRole }) {
    if (user.role !== UserRole.Admin && user.role !== UserRole.BD) {
      throw new ForbiddenException();
    }
  }

  @Post('import/csv')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  importCsv(@CurrentUser() user: { id: string; role: UserRole }) {
    if (user.role !== UserRole.Admin && user.role !== UserRole.BD) {
      throw new ForbiddenException();
    }
    return this.schools.importDefaultCsv(user.id);
  }

  @Post('import/enrich-data-js')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  enrichKb(@CurrentUser() user: { id: string; role: UserRole }) {
    if (user.role !== UserRole.Admin && user.role !== UserRole.BD) {
      throw new ForbiddenException();
    }
    return this.schools.enrichFromDataJs(user.id);
  }
}
