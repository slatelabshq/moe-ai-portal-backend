import { Module } from '@nestjs/common';
import { GroqModule } from '../groq/groq.module';
import { SearchService } from './search.service';

@Module({
  imports: [GroqModule],
  providers: [SearchService],
  exports: [SearchService],
})
export class SearchModule {}