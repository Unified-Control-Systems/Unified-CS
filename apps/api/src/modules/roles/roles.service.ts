
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '../../generated/prisma/client.js';

import { PrismaService } from '../../common/database/prisma.service.js';

import { CreateRoleDto } from './dto/create-role.dto.js';
import { UpdateRoleDto } from './dto/update-role.dto.js';

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Converts Prisma unique constraint violations
   * into appropriate HTTP conflict exceptions.
   */
  private handleDatabaseError(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'A role with this name already exists',
      );
    }

    throw error;
  }

  async findAll(organizationId: string) {
    return this.prisma.role.findMany({
      where: {
        organizationId,
      },
      orderBy: {
        name: 'asc',
      },
      include: {
        _count: {
          select: {
            users: true,
            permissions: true,
          },
        },
      },
    });
  }

  async findOne(
    organizationId: string,
    roleId: string,
  ) {
    const role = await this.prisma.role.findFirst({
      where: {
        id: roleId,
        organizationId,
      },
      include: {
        permissions: {
          include: {
            permission: true,
          },
        },
        _count: {
          select: {
            users: true,
          },
        },
      },
    });

    if (!role) {
      throw new NotFoundException('Role not found');
    }

    return role;
  }

  async create(
    organizationId: string,
    dto: CreateRoleDto,
  ) {
    const existingRole = await this.prisma.role.findUnique({
      where: {
        organizationId_name: {
          organizationId,
          name: dto.name,
        },
      },
      select: {
        id: true,
      },
    });

    if (existingRole) {
      throw new ConflictException(
        'A role with this name already exists',
      );
    }

    try {
      return await this.prisma.role.create({
        data: {
          organizationId,
          name: dto.name,
          description: dto.description,
          isSystemRole: false,
        },
      });
    } catch (error) {
      this.handleDatabaseError(error);
    }
  }

  async update(
    organizationId: string,
    roleId: string,
    dto: UpdateRoleDto,
  ) {
    const role = await this.findOne(
      organizationId,
      roleId,
    );

    if (role.isSystemRole && dto.name !== undefined) {
      if (dto.name !== role.name) {
        throw new ConflictException(
          'System role names cannot be changed',
        );
      }
    }

    if (
      dto.name !== undefined &&
      dto.name !== role.name
    ) {
      const existingRole =
        await this.prisma.role.findUnique({
          where: {
            organizationId_name: {
              organizationId,
              name: dto.name,
            },
          },
          select: {
            id: true,
          },
        });

      if (existingRole) {
        throw new ConflictException(
          'A role with this name already exists',
        );
      }
    }

    try {
      return await this.prisma.role.update({
        where: {
          id: roleId,
        },
        data: {
          ...(dto.name !== undefined && {
            name: dto.name,
          }),
          ...(dto.description !== undefined && {
            description: dto.description,
          }),
        },
      });
    } catch (error) {
      this.handleDatabaseError(error);
    }
  }

  async delete(
    organizationId: string,
    roleId: string,
  ) {
    const role = await this.findOne(
      organizationId,
      roleId,
    );

    if (role.isSystemRole) {
      throw new ConflictException(
        'System roles cannot be deleted',
      );
    }

    if (role._count.users > 0) {
      throw new ConflictException(
        'Cannot delete a role assigned to users',
      );
    }

    await this.prisma.role.delete({
      where: {
        id: roleId,
      },
    });

    return {
      message: 'Role deleted successfully',
    };
  }

  async updatePermissions(
    organizationId: string,
    roleId: string,
    permissionIds: string[],
  ) {
    const role = await this.findOne(
      organizationId,
      roleId,
    );

    // System roles are protected from permission changes.
    if (role.isSystemRole) {
      throw new ConflictException(
        'Permissions of system roles cannot be modified',
      );
    }

    const uniquePermissionIds = [
      ...new Set(permissionIds),
    ];

    const permissions =
      await this.prisma.permission.findMany({
        where: {
          id: {
            in: uniquePermissionIds,
          },
        },
        select: {
          id: true,
        },
      });

    if (
      permissions.length !== uniquePermissionIds.length
    ) {
      throw new NotFoundException(
        'One or more permissions do not exist',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({
        where: {
          roleId: role.id,
        },
      });

      if (uniquePermissionIds.length > 0) {
        await tx.rolePermission.createMany({
          data: uniquePermissionIds.map(
            (permissionId) => ({
              roleId: role.id,
              permissionId,
            }),
          ),
        });
      }

      return tx.role.findUnique({
        where: {
          id: role.id,
        },
        include: {
          permissions: {
            include: {
              permission: true,
            },
          },
        },
      });
    });
  }
}
