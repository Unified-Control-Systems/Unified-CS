import {
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import {
  AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { RequirePermissions } from '../authorization/decorators/require-permissions.decorator.js';
import { PermissionsGuard } from '../authorization/guards/permissions.guard.js';
import {
  FilesService,
  type UploadedFilePayload,
} from './files.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('files')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  @Get()
  @RequirePermissions('files.read')
  findAll(@Req() req: AuthenticatedRequest) {
    return this.filesService.findAll(req.user.organizationId);
  }

  @Post('upload')
  @RequirePermissions('files.create')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  uploadFile(
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file: UploadedFilePayload | undefined,
  ) {
    return this.filesService.uploadFile(
      req.user.organizationId,
      req.user.sub,
      file,
    );
  }

  @Get(':id/download')
  @RequirePermissions('files.read')
  async downloadFile(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { name, mimeType, stream } = await this.filesService.getDownloadStream(
      req.user.organizationId,
      id,
    );
    res.set({
      'Content-Type': mimeType,
      'Content-Disposition': `attachment; filename="${name}"`,
    });
    return new StreamableFile(stream);
  }

  @Delete(':id')
  @RequirePermissions('files.delete')
  deleteFile(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.filesService.deleteFile(
      req.user.organizationId,
      req.user.sub,
      id,
    );
  }
}
