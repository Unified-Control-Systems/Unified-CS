import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import bcrypt from 'bcrypt';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is not configured');
}

const adapter = new PrismaPg({
  connectionString,
});

const prisma = new PrismaClient({
  adapter,
});

const PERMISSIONS = [
  {
    resource: 'organization',
    action: 'read',
    description: 'View organization information',
  },
  {
    resource: 'organization',
    action: 'update',
    description: 'Update organization information',
  },
  {
    resource: 'users',
    action: 'read',
    description: 'View users',
  },
  {
    resource: 'users',
    action: 'create',
    description: 'Create users',
  },
  {
    resource: 'users',
    action: 'update',
    description: 'Update users',
  },
  {
    resource: 'users',
    action: 'delete',
    description: 'Delete users',
  },
  {
    resource: 'roles',
    action: 'read',
    description: 'View roles',
  },
  {
    resource: 'roles',
    action: 'create',
    description: 'Create roles',
  },
  {
    resource: 'roles',
    action: 'update',
    description: 'Update roles',
  },
  {
    resource: 'roles',
    action: 'delete',
    description: 'Delete roles',
  },
  {
    resource: 'hr',
    action: 'read',
    description: 'View HR records',
  },
  {
    resource: 'hr',
    action: 'create',
    description: 'Create HR records',
  },
  {
    resource: 'hr',
    action: 'update',
    description: 'Update HR records',
  },
  {
    resource: 'hr',
    action: 'delete',
    description: 'Delete HR records',
  },
  {
    resource: 'hr',
    action: 'approve',
    description: 'Approve or reject HR leave requests',
  },
  {
    resource: 'crm',
    action: 'read',
    description: 'View CRM records',
  },
  {
    resource: 'crm',
    action: 'create',
    description: 'Create CRM records',
  },
  {
    resource: 'crm',
    action: 'update',
    description: 'Update CRM records',
  },
  {
    resource: 'crm',
    action: 'delete',
    description: 'Delete CRM records',
  },
  {
    resource: 'inventory',
    action: 'read',
    description: 'View inventory, products, warehouses, and stock movements',
  },
  {
    resource: 'inventory',
    action: 'create',
    description: 'Create products, categories, warehouses, and suppliers',
  },
  {
    resource: 'inventory',
    action: 'update',
    description: 'Update inventory master data',
  },
  {
    resource: 'inventory',
    action: 'delete',
    description: 'Delete or deactivate inventory master data',
  },
  {
    resource: 'inventory',
    action: 'adjust',
    description: 'Create stock adjustments',
  },
  {
    resource: 'inventory',
    action: 'transfer',
    description: 'Create, complete, and cancel stock transfers',
  },
  {
    resource: 'sales',
    action: 'read',
    description: 'View quotations, sales orders, invoices, and customer payments',
  },
  {
    resource: 'sales',
    action: 'create',
    description: 'Create quotations and sales orders',
  },
  {
    resource: 'sales',
    action: 'update',
    description: 'Update quotations and cancel sales orders',
  },
  {
    resource: 'sales',
    action: 'delete',
    description: 'Delete draft sales records',
  },
  {
    resource: 'sales',
    action: 'confirm',
    description: 'Confirm and fulfill sales orders (reserves and deducts stock)',
  },
  {
    resource: 'sales',
    action: 'invoice',
    description: 'Issue sales invoices and record customer payments',
  },
  {
    resource: 'purchasing',
    action: 'read',
    description: 'View purchase requests, orders, receipts, and supplier invoices',
  },
  {
    resource: 'purchasing',
    action: 'create',
    description: 'Create purchase requests, purchase orders, and supplier invoices',
  },
  {
    resource: 'purchasing',
    action: 'update',
    description: 'Submit purchase requests and send/cancel purchase orders',
  },
  {
    resource: 'purchasing',
    action: 'delete',
    description: 'Delete draft purchasing records',
  },
  {
    resource: 'purchasing',
    action: 'approve',
    description: 'Approve or reject purchase requests',
  },
  {
    resource: 'purchasing',
    action: 'receive',
    description: 'Record goods receipts against purchase orders',
  },
  {
    resource: 'files',
    action: 'read',
    description: 'View and download uploaded files',
  },
  {
    resource: 'files',
    action: 'create',
    description: 'Upload business and employee documents',
  },
  {
    resource: 'files',
    action: 'delete',
    description: 'Delete uploaded files',
  },
];

const ROLES = [
  {
    name: 'ADMIN',
    description: 'Full administrative access',
  },
  {
    name: 'HR_MANAGER',
    description: 'Human resources management access',
  },
  {
    name: 'INVENTORY_MANAGER',
    description: 'Inventory management access',
  },
  {
    name: 'SALES_MANAGER',
    description: 'Sales management access',
  },
  {
    name: 'ACCOUNTANT',
    description: 'Finance and accounting access',
  },
];

async function main() {
  console.log('🌱 Starting database seed...');

  /*
   * ------------------------------------------------------------
   * Organization
   * ------------------------------------------------------------
   */

  const organization = await prisma.organization.upsert({
    where: {
      slug: 'demo-organization',
    },
    update: {
      name: 'Demo Organization',
      description: 'Default development organization for Unified-CS',
      isActive: true,
    },
    create: {
      name: 'Demo Organization',
      slug: 'demo-organization',
      description: 'Default development organization for Unified-CS',
      isActive: true,
    },
  });

  console.log(`✓ Organization: ${organization.name}`);

  /*
   * ------------------------------------------------------------
   * Branch
   * ------------------------------------------------------------
   */

  const branch = await prisma.branch.upsert({
    where: {
      organizationId_code: {
        organizationId: organization.id,
        code: 'HQ',
      },
    },
    update: {
      name: 'Head Office',
      city: 'Bhopal',
      state: 'Madhya Pradesh',
      country: 'India',
      isActive: true,
    },
    create: {
      organizationId: organization.id,
      name: 'Head Office',
      code: 'HQ',
      city: 'Bhopal',
      state: 'Madhya Pradesh',
      country: 'India',
      isActive: true,
    },
  });

  console.log(`✓ Branch: ${branch.name}`);

  /*
   * ------------------------------------------------------------
   * Departments
   * ------------------------------------------------------------
   */

  const departments = [
    {
      name: 'Human Resources',
      code: 'HR',
      description: 'Human resources and employee management',
    },
    {
      name: 'Inventory',
      code: 'INV',
      description: 'Inventory and warehouse management',
    },
    {
      name: 'Sales',
      code: 'SALES',
      description: 'Sales and customer management',
    },
    {
      name: 'Finance',
      code: 'FIN',
      description: 'Finance and accounting',
    },
  ];

  for (const department of departments) {
    await prisma.department.upsert({
      where: {
        organizationId_code: {
          organizationId: organization.id,
          code: department.code,
        },
      },
      update: {
        name: department.name,
        description: department.description,
        branchId: branch.id,
        isActive: true,
      },
      create: {
        organizationId: organization.id,
        branchId: branch.id,
        name: department.name,
        code: department.code,
        description: department.description,
        isActive: true,
      },
    });
  }

  console.log(`✓ Departments: ${departments.length}`);

  /*
   * ------------------------------------------------------------
   * Permissions
   * ------------------------------------------------------------
   */

  const permissions = new Map<string, string>();

  for (const permission of PERMISSIONS) {
    const record = await prisma.permission.upsert({
      where: {
        resource_action: {
          resource: permission.resource,
          action: permission.action,
        },
      },
      update: {
        description: permission.description,
      },
      create: permission,
    });

    permissions.set(
      `${permission.resource}.${permission.action}`,
      record.id,
    );
  }

  console.log(`✓ Permissions: ${PERMISSIONS.length}`);

  /*
   * ------------------------------------------------------------
   * Roles
   * ------------------------------------------------------------
   */

  const roles = new Map<string, string>();

  for (const role of ROLES) {
    const record = await prisma.role.upsert({
      where: {
        organizationId_name: {
          organizationId: organization.id,
          name: role.name,
        },
      },
      update: {
        description: role.description,
        isSystemRole: true,
      },
      create: {
        organizationId: organization.id,
        name: role.name,
        description: role.description,
        isSystemRole: true,
      },
    });

    roles.set(role.name, record.id);
  }

  console.log(`✓ Roles: ${ROLES.length}`);

  /*
   * ------------------------------------------------------------
   * ADMIN permissions
   * ------------------------------------------------------------
   */

  const adminRoleId = roles.get('ADMIN');

  if (!adminRoleId) {
    throw new Error('ADMIN role was not created');
  }

  for (const permissionId of permissions.values()) {
    await prisma.rolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId: adminRoleId,
          permissionId,
        },
      },
      update: {},
      create: {
        roleId: adminRoleId,
        permissionId,
      },
    });
  }

  console.log('✓ ADMIN permissions assigned');

  /*
   * ------------------------------------------------------------
   * Development Admin User
   * ------------------------------------------------------------
   */

  const passwordHash = await bcrypt.hash('Admin@12345', 12);

  const adminUser = await prisma.user.upsert({
    where: {
      organizationId_email: {
        organizationId: organization.id,
        email: 'admin@unified-cs.local',
      },
    },
    update: {
      firstName: 'System',
      lastName: 'Administrator',
      passwordHash,
      status: 'ACTIVE',
      isActive: true,
      branchId: branch.id,
    },
    create: {
      organizationId: organization.id,
      email: 'admin@unified-cs.local',
      passwordHash,
      firstName: 'System',
      lastName: 'Administrator',
      status: 'ACTIVE',
      isActive: true,
      branchId: branch.id,
    },
  });

  console.log(`✓ Admin user: ${adminUser.email}`);

  /*
   * ------------------------------------------------------------
   * ADMIN role assignment
   * ------------------------------------------------------------
   */

  await prisma.userRole.upsert({
    where: {
      userId_roleId: {
        userId: adminUser.id,
        roleId: adminRoleId,
      },
    },
    update: {},
    create: {
      userId: adminUser.id,
      roleId: adminRoleId,
    },
  });

  console.log('✓ ADMIN role assigned');

  const hrRoleId = roles.get('HR_MANAGER');
  if (hrRoleId) {
    for (const key of [
      'hr.read',
      'hr.create',
      'hr.update',
      'hr.delete',
      'hr.approve',
      'files.read',
      'files.create',
      'files.delete',
    ]) {
      const permissionId = permissions.get(key);
      if (permissionId) {
        await prisma.rolePermission.upsert({
          where: { roleId_permissionId: { roleId: hrRoleId, permissionId } },
          update: {},
          create: { roleId: hrRoleId, permissionId },
        });
      }
    }
  }

  const salesRoleId = roles.get('SALES_MANAGER');
  if (salesRoleId) {
    for (const key of [
      'crm.read',
      'crm.create',
      'crm.update',
      'crm.delete',
      'inventory.read',
      'sales.read',
      'sales.create',
      'sales.update',
      'sales.delete',
      'sales.confirm',
      'sales.invoice',
    ]) {
      const permissionId = permissions.get(key);
      if (permissionId) {
        await prisma.rolePermission.upsert({
          where: { roleId_permissionId: { roleId: salesRoleId, permissionId } },
          update: {},
          create: { roleId: salesRoleId, permissionId },
        });
      }
    }
  }

  const inventoryRoleId = roles.get('INVENTORY_MANAGER');
  if (inventoryRoleId) {
    for (const key of [
      'inventory.read',
      'inventory.create',
      'inventory.update',
      'inventory.delete',
      'inventory.adjust',
      'inventory.transfer',
      'purchasing.read',
      'purchasing.create',
      'purchasing.update',
      'purchasing.receive',
    ]) {
      const permissionId = permissions.get(key);
      if (permissionId) {
        await prisma.rolePermission.upsert({
          where: {
            roleId_permissionId: { roleId: inventoryRoleId, permissionId },
          },
          update: {},
          create: { roleId: inventoryRoleId, permissionId },
        });
      }
    }
  }

  const accountantRoleId = roles.get('ACCOUNTANT');
  if (accountantRoleId) {
    for (const key of [
      'sales.read',
      'sales.invoice',
      'purchasing.read',
      'purchasing.approve',
      'purchasing.create',
    ]) {
      const permissionId = permissions.get(key);
      if (permissionId) {
        await prisma.rolePermission.upsert({
          where: {
            roleId_permissionId: { roleId: accountantRoleId, permissionId },
          },
          update: {},
          create: { roleId: accountantRoleId, permissionId },
        });
      }
    }
  }

  /*
   * ------------------------------------------------------------
   * Sample HR & CRM Data (Idempotent)
   * ------------------------------------------------------------
   */

  const hrDepartment = await prisma.department.findUnique({
    where: {
      organizationId_code: { organizationId: organization.id, code: 'HR' },
    },
  });
  const salesDepartment = await prisma.department.findUnique({
    where: {
      organizationId_code: { organizationId: organization.id, code: 'SALES' },
    },
  });

  const designations = [
    { title: 'HR Manager', code: 'HR-MGR', description: 'Leads human resources operations' },
    { title: 'Sales Executive', code: 'SLS-EXE', description: 'Manages leads and client accounts' },
    { title: 'Software Engineer', code: 'ENG-SWE', description: 'Builds and maintains platform software' },
  ];

  const designationMap = new Map<string, string>();
  for (const d of designations) {
    const rec = await prisma.designation.upsert({
      where: { organizationId_code: { organizationId: organization.id, code: d.code } },
      update: { title: d.title, description: d.description, isActive: true },
      create: { organizationId: organization.id, ...d, isActive: true },
    });
    designationMap.set(d.code, rec.id);
  }

  const employeesData = [
    {
      employeeCode: 'EMP-001',
      firstName: 'System',
      lastName: 'Administrator',
      email: 'admin@unified-cs.local',
      phone: '+91-9876543210',
      userId: adminUser.id,
      departmentId: hrDepartment?.id,
      designationId: designationMap.get('HR-MGR'),
    },
    {
      employeeCode: 'EMP-002',
      firstName: 'Aarav',
      lastName: 'Sharma',
      email: 'aarav.sharma@unified-cs.local',
      phone: '+91-9876501122',
      departmentId: salesDepartment?.id,
      designationId: designationMap.get('SLS-EXE'),
    },
    {
      employeeCode: 'EMP-003',
      firstName: 'Priya',
      lastName: 'Nair',
      email: 'priya.nair@unified-cs.local',
      phone: '+91-9876503344',
      departmentId: hrDepartment?.id,
      designationId: designationMap.get('ENG-SWE'),
    },
  ];

  const employeeMap = new Map<string, string>();
  for (const emp of employeesData) {
    const rec = await prisma.employee.upsert({
      where: {
        organizationId_employeeCode: {
          organizationId: organization.id,
          employeeCode: emp.employeeCode,
        },
      },
      update: {
        firstName: emp.firstName,
        lastName: emp.lastName,
        email: emp.email,
        phone: emp.phone,
        branchId: branch.id,
        departmentId: emp.departmentId ?? null,
        designationId: emp.designationId ?? null,
      },
      create: {
        organizationId: organization.id,
        branchId: branch.id,
        ...emp,
      },
    });
    employeeMap.set(emp.employeeCode, rec.id);
  }

  const emp2Id = employeeMap.get('EMP-002');
  if (emp2Id) {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    await prisma.attendance.upsert({
      where: {
        organizationId_employeeId_date: {
          organizationId: organization.id,
          employeeId: emp2Id,
          date: today,
        },
      },
      update: {},
      create: {
        organizationId: organization.id,
        employeeId: emp2Id,
        date: today,
        checkIn: new Date(),
        status: 'PRESENT',
        notes: 'Checked in at office',
      },
    });

    const existingLeave = await prisma.leaveRequest.findFirst({
      where: { organizationId: organization.id, employeeId: emp2Id },
    });
    if (!existingLeave) {
      await prisma.leaveRequest.create({
        data: {
          organizationId: organization.id,
          employeeId: emp2Id,
          leaveType: 'CASUAL',
          startDate: new Date(Date.now() + 86400000 * 3),
          endDate: new Date(Date.now() + 86400000 * 4),
          reason: 'Family function out of town',
          status: 'PENDING',
        },
      });
    }
  }

  const existingLead = await prisma.lead.findFirst({
    where: { organizationId: organization.id },
  });
  if (!existingLead) {
    const lead = await prisma.lead.create({
      data: {
        organizationId: organization.id,
        name: 'Vikram Mehta',
        email: 'vikram@techvista.in',
        phone: '+91-9811122233',
        company: 'TechVista Solutions',
        source: 'Website',
        status: 'QUALIFIED',
        assignedToId: adminUser.id,
        notes: 'Interested in multi-branch inventory & HR rollout',
      },
    });

    const customer = await prisma.customer.create({
      data: {
        organizationId: organization.id,
        name: 'Apex Manufacturing Pvt Ltd',
        email: 'contact@apexmfg.com',
        phone: '+91-9822233344',
        industry: 'Manufacturing',
        address: 'Plot 14, Industrial Area, Bhopal',
      },
    });

    await prisma.contact.create({
      data: {
        organizationId: organization.id,
        customerId: customer.id,
        firstName: 'Neha',
        lastName: 'Kapoor',
        email: 'neha.kapoor@apexmfg.com',
        phone: '+91-9822233345',
        title: 'Operations Director',
        isPrimary: true,
      },
    });

    const opp = await prisma.opportunity.create({
      data: {
        organizationId: organization.id,
        customerId: customer.id,
        title: 'Annual ERP Enterprise License',
        value: 450000,
        stage: 'NEGOTIATION',
        expectedCloseDate: new Date(Date.now() + 86400000 * 14),
        ownerId: adminUser.id,
      },
    });

    await prisma.interaction.create({
      data: {
        organizationId: organization.id,
        customerId: customer.id,
        leadId: lead.id,
        type: 'CALL',
        summary: 'Discussed onboarding timeline and RBAC requirements',
        createdById: adminUser.id,
      },
    });

    await prisma.followUp.create({
      data: {
        organizationId: organization.id,
        customerId: customer.id,
        opportunityId: opp.id,
        title: 'Send revised commercial proposal',
        dueDate: new Date(Date.now() + 86400000 * 2),
        assignedToId: adminUser.id,
      },
    });
  }

  console.log('✓ HR & CRM sample data seeded');

  /*
   * ------------------------------------------------------------
   * Sample Inventory Data (Idempotent)
   * ------------------------------------------------------------
   */

  const categoryHardware = await prisma.category.upsert({
    where: {
      organizationId_code: { organizationId: organization.id, code: 'ELEC' },
    },
    update: { name: 'Electronics & Hardware', isActive: true },
    create: {
      organizationId: organization.id,
      name: 'Electronics & Hardware',
      code: 'ELEC',
      description: 'Barcode scanners, terminals, and warehouse hardware',
    },
  });

  const mainWarehouse = await prisma.warehouse.upsert({
    where: {
      organizationId_code: { organizationId: organization.id, code: 'WH-HQ' },
    },
    update: { name: 'Central Warehouse', branchId: branch.id, isDefault: true },
    create: {
      organizationId: organization.id,
      branchId: branch.id,
      name: 'Central Warehouse',
      code: 'WH-HQ',
      city: 'Bhopal',
      address: 'Plot 7, Logistics Park, Bhopal',
      isDefault: true,
    },
  });

  await prisma.warehouse.upsert({
    where: {
      organizationId_code: { organizationId: organization.id, code: 'WH-WEST' },
    },
    update: { name: 'West Fulfillment Hub', isDefault: false },
    create: {
      organizationId: organization.id,
      name: 'West Fulfillment Hub',
      code: 'WH-WEST',
      city: 'Indore',
      address: 'Sector B, Industrial Estate, Indore',
      isDefault: false,
    },
  });

  const sampleProducts = [
    {
      sku: 'HW-SCAN-01',
      name: 'Wireless Barcode Scanner',
      unitOfMeasure: 'UNIT',
      costPrice: 2400,
      sellingPrice: 3600,
      reorderLevel: 10,
      openingQty: 35,
    },
    {
      sku: 'HW-PRNT-02',
      name: 'Thermal Label Printer',
      unitOfMeasure: 'UNIT',
      costPrice: 7800,
      sellingPrice: 11200,
      reorderLevel: 5,
      openingQty: 14,
    },
    {
      sku: 'SUP-LBL-03',
      name: 'Thermal Label Roll (1000 pcs)',
      unitOfMeasure: 'ROLL',
      costPrice: 180,
      sellingPrice: 320,
      reorderLevel: 25,
      openingQty: 18,
    },
  ];

  for (const prod of sampleProducts) {
    const product = await prisma.product.upsert({
      where: {
        organizationId_sku: { organizationId: organization.id, sku: prod.sku },
      },
      update: {
        name: prod.name,
        categoryId: categoryHardware.id,
        costPrice: prod.costPrice,
        sellingPrice: prod.sellingPrice,
        reorderLevel: prod.reorderLevel,
        isActive: true,
      },
      create: {
        organizationId: organization.id,
        categoryId: categoryHardware.id,
        sku: prod.sku,
        name: prod.name,
        unitOfMeasure: prod.unitOfMeasure,
        costPrice: prod.costPrice,
        sellingPrice: prod.sellingPrice,
        reorderLevel: prod.reorderLevel,
      },
    });

    const existingStock = await prisma.stock.findUnique({
      where: {
        organizationId_productId_warehouseId: {
          organizationId: organization.id,
          productId: product.id,
          warehouseId: mainWarehouse.id,
        },
      },
    });

    if (!existingStock) {
      await prisma.stock.create({
        data: {
          organizationId: organization.id,
          productId: product.id,
          warehouseId: mainWarehouse.id,
          quantityOnHand: prod.openingQty,
          quantityReserved: 0,
        },
      });

      await prisma.stockMovement.create({
        data: {
          organizationId: organization.id,
          productId: product.id,
          warehouseId: mainWarehouse.id,
          type: 'ADJUSTMENT_IN',
          quantityDelta: prod.openingQty,
          balanceAfter: prod.openingQty,
          referenceType: 'SEED_OPENING',
          notes: 'Initial seeded opening balance',
          createdById: adminUser.id,
        },
      });
    }
  }

  await prisma.supplier.upsert({
    where: {
      organizationId_code: { organizationId: organization.id, code: 'SUP-001' },
    },
    update: { name: 'Bharat Industrial Supplies', isActive: true },
    create: {
      organizationId: organization.id,
      code: 'SUP-001',
      name: 'Bharat Industrial Supplies',
      contactName: 'Rajesh Verma',
      email: 'orders@bharatindustrial.in',
      phone: '+91-9893011223',
      address: 'MIDC Phase II, Pune',
      paymentTerms: 'Net 30',
    },
  });

  console.log('✓ Inventory sample data seeded');

  console.log('🌱 Database seed completed successfully.');
}

main()
  .catch((error) => {
    console.error('❌ Database seed failed:');
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });