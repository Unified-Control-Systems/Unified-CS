import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { CustomFieldsModule } from '../custom-fields/custom-fields.module.js';
import { InventoryController } from './inventory.controller.js';
import { InventoryService } from './inventory.service.js';
import { StockLedgerService } from './stock-ledger.service.js';

@Module({
  imports: [AuthModule, AuthorizationModule, CustomFieldsModule],
  controllers: [InventoryController],
  providers: [InventoryService, StockLedgerService],
  exports: [InventoryService, StockLedgerService],
})
export class InventoryModule {}
