import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { CreateNoteDto } from './dto/create-note.dto';
import { CreateStudentDto } from './dto/create-student.dto';
import { UpdateStageDto } from './dto/update-stage.dto';
import { SearchService } from '../search/search.service';
import { StudentsService } from './students.service';
import { stageLabel } from './stages';

@ApiTags('students')
@Controller('students')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class StudentsController {
  constructor(
    private readonly students: StudentsService,
    private readonly search: SearchService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('q') q?: string) {
    return this.students.listForUser(user, q);
  }

  @Get('meta/stages')
  stagesMeta() {
    return {
      stages: Array.from({ length: 15 }, (_, i) => ({
        index: i,
        label: stageLabel(i),
      })),
    };
  }

  @Get(':id')
  one(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.students.findOne(id, user);
  }

  @Post()
  create(@Body() dto: CreateStudentDto, @CurrentUser() user: AuthUser) {
    return this.students.create(dto, user);
  }

  @Patch(':id/stage')
  updateStage(
    @Param('id') id: string,
    @Body() dto: UpdateStageDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.students.updateStage(id, dto.stage, dto.reason, user);
  }

  @Post(':id/notes')
  addNote(
    @Param('id') id: string,
    @Body() dto: CreateNoteDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.students.addNote(id, dto, user);
  }

  @Post(':id/search')
  runSearch(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.search.runForStudent(id, user);
  }
}
