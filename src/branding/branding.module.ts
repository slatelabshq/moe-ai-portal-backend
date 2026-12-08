import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { BrandingController } from './branding.controller';
import { BrandingService } from './branding.service';

@Module({
  imports: [FilesModule],
  exports: [BrandingService],
  controllers: [BrandingController],
  providers: [BrandingService],
})
export class BrandingModule {}