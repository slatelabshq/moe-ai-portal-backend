import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { SearchModule } from '../search/search.module';
import { StudentsController } from './students.controller';
import { StudentsService } from './students.service';

@Module({
  imports: [SearchModule, FilesModule],
  controllers: [StudentsController],
  providers: [StudentsService],
  exports: [StudentsService],
})
export class StudentsModule {}
