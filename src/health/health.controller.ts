import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

@ApiTags('health')
@Controller('health')
export class HealthController {
  @Get()
  check() {
    return {
      ok: true,
      service: 'moe-portal-api',
      time: new Date().toISOString(),
    };
  }
}
