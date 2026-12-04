import { Module } from '@nestjs/common';
import { PermissionsController, RolesController } from './roles.controller';
import { RolesService } from './roles.service';

@Module({
  controllers: [PermissionsController, RolesController],
  providers: [RolesService],
})
export class RolesModule {}
