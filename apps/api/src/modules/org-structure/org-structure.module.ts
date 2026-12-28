import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import {
  BranchesController,
  DepartmentsController,
} from './org-structure.controller.js';
import { OrgStructureService } from './org-structure.service.js';

@Module({
  imports: [AuthModule, AuthorizationModule],
  controllers: [BranchesController, DepartmentsController],
  providers: [OrgStructureService],
})
export class OrgStructureModule {}
