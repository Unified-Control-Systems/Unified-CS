import { ListDto } from '../../common/paging/paging.dto.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';

import {
  AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { RequirePermissions } from '../authorization/decorators/require-permissions.decorator.js';
import { PermissionsGuard } from '../authorization/guards/permissions.guard.js';
import {
  CreateCategoryDto,
  CreateProductDto,
  CreateStockAdjustmentDto,
  CreateStockTransferDto,
  CreateSupplierDto,
  CreateWarehouseDto,
  ListProductsDto,
  StockMovementQueryDto,
  StockQueryDto,
  UpdateCategoryDto,
  UpdateProductDto,
  UpdateSupplierDto,
  UpdateWarehouseDto,
  ListTransfersDto,
} from './dto/inventory.dto.js';
import { InventoryService } from './inventory.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('inventory')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  // Categories
  @Get('categories')
  @RequirePermissions('inventory.read')
  findAllCategories(@Req() req: AuthenticatedRequest) {
    return this.inventoryService.findAllCategories(req.user.organizationId);
  }

  @Post('categories')
  @RequirePermissions('inventory.create')
  createCategory(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateCategoryDto,
  ) {
    return this.inventoryService.createCategory(req.user.organizationId, dto);
  }

  @Patch('categories/:id')
  @RequirePermissions('inventory.update')
  updateCategory(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.inventoryService.updateCategory(
      req.user.organizationId,
      id,
      dto,
    );
  }

  @Delete('categories/:id')
  @RequirePermissions('inventory.delete')
  deleteCategory(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.inventoryService.deleteCategory(req.user.organizationId, id);
  }

  // Products
  @Get('products')
  @RequirePermissions('inventory.read')
  findAllProducts(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListProductsDto,
  ) {
    return this.inventoryService.findAllProducts(
      req.user.organizationId,
      query,
    );
  }

  @Get('products/:id')
  @RequirePermissions('inventory.read')
  findProductById(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.inventoryService.findProductById(req.user.organizationId, id);
  }

  @Post('products')
  @RequirePermissions('inventory.create')
  createProduct(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateProductDto,
  ) {
    return this.inventoryService.createProduct(req.user.organizationId, dto);
  }

  @Patch('products/:id')
  @RequirePermissions('inventory.update')
  updateProduct(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.inventoryService.updateProduct(
      req.user.organizationId,
      id,
      dto,
    );
  }

  @Delete('products/:id')
  @RequirePermissions('inventory.delete')
  deleteProduct(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.inventoryService.deleteProduct(req.user.organizationId, id);
  }

  // Warehouses
  @Get('warehouses')
  @RequirePermissions('inventory.read')
  findAllWarehouses(@Req() req: AuthenticatedRequest) {
    return this.inventoryService.findAllWarehouses(req.user.organizationId);
  }

  @Post('warehouses')
  @RequirePermissions('inventory.create')
  createWarehouse(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateWarehouseDto,
  ) {
    return this.inventoryService.createWarehouse(req.user.organizationId, dto);
  }

  @Patch('warehouses/:id')
  @RequirePermissions('inventory.update')
  updateWarehouse(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateWarehouseDto,
  ) {
    return this.inventoryService.updateWarehouse(
      req.user.organizationId,
      id,
      dto,
    );
  }

  @Delete('warehouses/:id')
  @RequirePermissions('inventory.delete')
  deleteWarehouse(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.inventoryService.deleteWarehouse(req.user.organizationId, id);
  }

  // Suppliers
  @Get('suppliers')
  @RequirePermissions('inventory.read')
  findAllSuppliers(@Req() req: AuthenticatedRequest, @Query() query: ListDto) {
    return this.inventoryService.findAllSuppliers(
      req.user.organizationId,
      query,
    );
  }

  @Post('suppliers')
  @RequirePermissions('inventory.create')
  createSupplier(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateSupplierDto,
  ) {
    return this.inventoryService.createSupplier(req.user.organizationId, dto);
  }

  @Patch('suppliers/:id')
  @RequirePermissions('inventory.update')
  updateSupplier(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateSupplierDto,
  ) {
    return this.inventoryService.updateSupplier(
      req.user.organizationId,
      id,
      dto,
    );
  }

  @Delete('suppliers/:id')
  @RequirePermissions('inventory.delete')
  deleteSupplier(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.inventoryService.deleteSupplier(req.user.organizationId, id);
  }

  // Stock, Movements, Adjustments, Transfers & Alerts
  @Get('stock')
  @RequirePermissions('inventory.read')
  findStockLevels(
    @Req() req: AuthenticatedRequest,
    @Query() query: StockQueryDto,
  ) {
    return this.inventoryService.findStockLevels(
      req.user.organizationId,
      query,
    );
  }

  @Get('alerts/low-stock')
  @RequirePermissions('inventory.read')
  findLowStockAlerts(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListDto,
  ) {
    return this.inventoryService.findStockLevels(req.user.organizationId, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      lowStockOnly: 'true',
    });
  }

  @Get('movements')
  @RequirePermissions('inventory.read')
  findStockMovements(
    @Req() req: AuthenticatedRequest,
    @Query() query: StockMovementQueryDto,
  ) {
    return this.inventoryService.findStockMovements(
      req.user.organizationId,
      query,
    );
  }

  @Get('adjustments')
  @RequirePermissions('inventory.read')
  findAdjustments(@Req() req: AuthenticatedRequest, @Query() query: ListDto) {
    return this.inventoryService.findAdjustments(
      req.user.organizationId,
      query,
    );
  }

  @Post('adjustments')
  @RequirePermissions('inventory.adjust')
  createAdjustment(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateStockAdjustmentDto,
  ) {
    return this.inventoryService.createAdjustment(
      req.user.organizationId,
      req.user.sub,
      dto,
    );
  }

  @Get('transfers')
  @RequirePermissions('inventory.read')
  findTransfers(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListTransfersDto,
  ) {
    return this.inventoryService.findTransfers(req.user.organizationId, query);
  }

  @Post('transfers')
  @RequirePermissions('inventory.transfer')
  createTransfer(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateStockTransferDto,
  ) {
    return this.inventoryService.createTransfer(
      req.user.organizationId,
      req.user.sub,
      dto,
    );
  }

  @Post('transfers/:id/complete')
  @RequirePermissions('inventory.transfer')
  completeTransfer(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.inventoryService.completeTransfer(
      req.user.organizationId,
      req.user.sub,
      id,
    );
  }

  @Post('transfers/:id/cancel')
  @RequirePermissions('inventory.transfer')
  cancelTransfer(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.inventoryService.cancelTransfer(req.user.organizationId, id);
  }
}
