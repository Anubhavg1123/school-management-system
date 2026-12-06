import 'dotenv/config';
import { beforeAll, afterAll } from 'vitest';
import { prisma } from '../src/prisma';
import { hashPassword } from '../src/utils/password';

beforeAll(async () => {
  await prisma.$connect();
  const superAdminRole = await prisma.role.upsert({
    where: { name: 'SUPER_ADMIN' },
    update: {},
    create: { name: 'SUPER_ADMIN', displayName: 'Principal / Super Admin', description: 'Institutional Head' },
  });

  const passwordHash = await hashPassword('Admin@SecurePassword2026!');
  const existing = await prisma.user.findUnique({ where: { email: 'principal@school.edu' } });
  if (!existing) {
    const admin = await prisma.user.create({
      data: {
        email: 'principal@school.edu',
        username: 'principal_test_admin',
        passwordHash,
        firstName: 'Test',
        lastName: 'Principal',
        whatsAppNumber: '+91-9000000001',
        userCategory: 'ADMINISTRATIVE',
        status: 'ACTIVE',
        activeRole: 'SUPER_ADMIN',
      },
    });
    await prisma.userRole.create({
      data: { userId: admin.id, roleId: superAdminRole.id, isPrimary: true },
    });
  } else {
    await prisma.user.update({
      where: { id: existing.id },
      data: { status: 'ACTIVE', activeRole: 'SUPER_ADMIN', failedLoginAttempts: 0, lockoutUntil: null, passwordHash },
    });
    const hasRole = await prisma.userRole.findUnique({
      where: { userId_roleId: { userId: existing.id, roleId: superAdminRole.id } },
    });
    if (!hasRole) {
      await prisma.userRole.create({
        data: { userId: existing.id, roleId: superAdminRole.id, isPrimary: true },
      });
    }
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});
