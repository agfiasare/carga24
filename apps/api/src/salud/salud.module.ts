import { Module } from '@nestjs/common';
import { SaludController, VersionController } from './salud.controller.js';

@Module({
  controllers: [SaludController, VersionController],
})
export class SaludModule {}
