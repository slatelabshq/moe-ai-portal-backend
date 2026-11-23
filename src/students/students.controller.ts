import {
  Body,
  Controller,
  Delete,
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
import { AssignCounsellorDto } from './dto/assign-counsellor.dto';
import { AssignManyDto } from './dto/assign-many.dto';
import { UpdateStageDto } from './dto/update-stage.dto';
import { UpdateStudentDto } from './dto/update-student.dto';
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

  @Post('assign')
  assignMany(@Body() dto: AssignManyDto, @CurrentUser() user: AuthUser) {
    return this.students.assignMany(dto, user);
  }

  @Get(':id')
  one(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.students.findOne(id, user);
  }

  @Post()
  create(@Body() dto: CreateStudentDto, @CurrentUser() user: AuthUser) {
    return this.students.create(dto, user);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.students.remove(id, user);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateStudentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.students.update(id, dto, user);
  }

  @Patch(':id/counsellor')
  assignCounsellor(
    @Param('id') id: string,
    @Body() dto: AssignCounsellorDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.students.assignCounsellor(id, dto, user);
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
