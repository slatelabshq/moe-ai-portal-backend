import { Module } from '@nestjs/common';
import { GroqModule } from '../groq/groq.module';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';

@Module({
  imports: [GroqModule],
  controllers: [FilesController],
  providers: [FilesService],
  exports: [FilesService],
})
export class FilesModule {}
