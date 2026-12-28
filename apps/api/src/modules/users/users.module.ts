import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';

import { UsersController } from './users.controller.js';
import { UserAccountsService } from './user-accounts.service.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [AuthModule, AuthorizationModule],
  controllers: [UsersController],
  providers: [UsersService, UserAccountsService],
})
export class UsersModule {}
