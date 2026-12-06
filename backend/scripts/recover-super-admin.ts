import dotenv from 'dotenv';
import readline from 'readline';
import { Writable } from 'stream';
import { PrismaClient } from '@prisma/client';
import { hashPassword, validatePasswordStrength } from '../src/utils/password';
import { UserRoleEnum, UserStatusEnum } from '../src/types';

dotenv.config();

/**
 * Owner-operated local SUPER_ADMIN emergency recovery utility.
 * Security guarantees:
 * - Never imported or exposed via HTTP routes.
 * - Requires authorized MongoDB credentials in DATABASE_URL.
 * - Never accepts plaintext passwords on argv or sets a default password.
 * - Verifies target account already holds SUPER_ADMIN, preserves roles/permissions/status,
 *   revokes all refresh sessions, and writes a non-secret AuditLog record.
 */
export async function performSuperAdminCliRecovery(params: {
  prisma: PrismaClient;
  targetEmail: string;
  newPassword: string;
  confirmPassword: string;
}) {
  const normalizedEmail = (params.targetEmail || '').toLowerCase().trim();
  if (!normalizedEmail) {
    throw new Error('Target SUPER_ADMIN email address is required.');
  }

  if (params.newPassword !== params.confirmPassword) {
    throw new Error('New password and confirmation password do not match.');
  }

  const strength = validatePasswordStrength(params.newPassword);
  if (!strength.valid) {
    throw new Error(strength.message || 'Password does not meet security strength rules.');
  }

  const targetUser = await params.prisma.user.findUnique({
    where: { email: normalizedEmail },
    include: {
      userRoles: {
        include: {
          role: true,
        },
      },
    },
  });

  if (!targetUser) {
    throw new Error(`No existing account found for email "${normalizedEmail}". This tool never creates accounts.`);
  }

  const isSuperAdmin =
    targetUser.activeRole === UserRoleEnum.SUPER_ADMIN ||
    targetUser.userRoles.some((ur) => ur.role.name === UserRoleEnum.SUPER_ADMIN);

  if (!isSuperAdmin) {
    throw new Error(`Account "${normalizedEmail}" does not hold the SUPER_ADMIN role. Aborting recovery.`);
  }

  if (targetUser.status !== UserStatusEnum.ACTIVE && targetUser.status !== UserStatusEnum.LOCKED) {
    throw new Error(
      `Account "${normalizedEmail}" has status "${targetUser.status}". Only ACTIVE or temporarily LOCKED SUPER_ADMIN accounts can be recovered.`
    );
  }

  const newHash = await hashPassword(params.newPassword);
  const now = new Date();

  await params.prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: targetUser.id },
      data: {
        passwordHash: newHash,
        failedLoginAttempts: 0,
        lockoutUntil: null,
      },
    });

    await tx.passwordResetToken.updateMany({
      where: { userId: targetUser.id, isUsed: false },
      data: { isUsed: true, usedAt: now },
    });

    await tx.adminRecoveryCode.updateMany({
      where: { userId: targetUser.id, isUsed: false },
      data: { isUsed: true, usedAt: now },
    });

    await tx.refreshToken.updateMany({
      where: { userId: targetUser.id, isRevoked: false },
      data: { isRevoked: true },
    });
  });

  await params.prisma.auditLog.create({
    data: {
      userId: targetUser.id,
      action: 'OWNER_CLI_SUPER_ADMIN_RECOVERY',
      entityType: 'User',
      entityId: targetUser.id,
      afterState: JSON.stringify({
        targetEmail: targetUser.email,
        method: 'OWNER_LOCAL_CLI',
        sessionsRevoked: true,
        recoveredAt: now.toISOString(),
      }),
      status: 'SUCCESS',
    },
  });

  return {
    userId: targetUser.id,
    email: targetUser.email,
    activeRole: targetUser.activeRole,
    status: targetUser.status,
  };
}

function assertAuthorizedMongoUri(databaseUrl: string | undefined): string {
  const uri = (databaseUrl || '').trim();
  if (!uri || (!uri.startsWith('mongodb://') && !uri.startsWith('mongodb+srv://'))) {
    throw new Error(
      'Authorized MongoDB connection string is required in DATABASE_URL (mongodb:// or mongodb+srv://). Refusing to run.'
    );
  }
  return uri;
}

function promptQuestion(question: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

function promptHiddenPassword(promptLabel: string): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error(
      'Interactive terminal (TTY) is required for password entry. Do not pass passwords via pipes, flags, or shell history.'
    );
  }

  return new Promise((resolve, reject) => {
    let muted = false;
    const mutableStdout = new Writable({
      write(chunk, _encoding, callback) {
        if (!muted) {
          process.stdout.write(chunk);
        }
        callback();
      },
    });

    const rl = readline.createInterface({
      input: process.stdin,
      output: mutableStdout,
      terminal: true,
    });

    process.stdout.write(promptLabel);
    muted = true;

    rl.question('', (answer) => {
      muted = false;
      process.stdout.write('\n');
      rl.close();
      resolve(answer);
    });

    rl.on('SIGINT', () => {
      muted = false;
      process.stdout.write('\nAborted.\n');
      rl.close();
      reject(new Error('Cancelled by operator.'));
    });
  });
}

async function runCli() {
  const args = process.argv.slice(2);
  if (
    args.some(
      (a) =>
        a === '--password' ||
        a.startsWith('--password=') ||
        a === '-p' ||
        a === '--new-password' ||
        a.startsWith('--new-password=')
    )
  ) {
    console.error('Security error: Plaintext passwords must NEVER be supplied as CLI flags. Enter interactively only.');
    process.exit(1);
  }

  assertAuthorizedMongoUri(process.env.DATABASE_URL);

  const emailFlagIndex = args.findIndex((a) => a === '--email');
  let requestedEmail = emailFlagIndex >= 0 ? (args[emailFlagIndex + 1] || '').trim() : '';

  const prisma = new PrismaClient();
  try {
    await prisma.$connect();
    console.log('\n=== School Academy — Owner-Operated SUPER_ADMIN Recovery ===');

    const superAdmins = await prisma.user.findMany({
      where: {
        OR: [
          { activeRole: UserRoleEnum.SUPER_ADMIN },
          { userRoles: { some: { role: { name: UserRoleEnum.SUPER_ADMIN } } } },
        ],
      },
      select: {
        email: true,
        firstName: true,
        lastName: true,
        status: true,
      },
    });

    if (superAdmins.length === 0) {
      console.error('No existing SUPER_ADMIN accounts exist in this database.');
      process.exit(1);
    }

    console.log('\nExisting SUPER_ADMIN accounts:');
    superAdmins.forEach((admin, idx) => {
      console.log(`  ${idx + 1}. ${admin.email} (${admin.firstName} ${admin.lastName}) [${admin.status}]`);
    });
    console.log('');

    if (!requestedEmail) {
      requestedEmail = (await promptQuestion('Enter SUPER_ADMIN email to recover: ')).trim();
    }

    const confirmation = (
      await promptQuestion(`Type "RECOVER ${requestedEmail.toLowerCase()}" to confirm: `)
    ).trim();
    if (confirmation !== `RECOVER ${requestedEmail.toLowerCase()}`) {
      console.error('Confirmation did not match. Recovery cancelled.');
      process.exit(1);
    }

    const newPassword = await promptHiddenPassword('Enter new strong password (input hidden): ');
    const confirmPassword = await promptHiddenPassword('Confirm new password (input hidden): ');

    const result = await performSuperAdminCliRecovery({
      prisma,
      targetEmail: requestedEmail,
      newPassword,
      confirmPassword,
    });

    console.log(`\nSuccess: Password updated for SUPER_ADMIN ${result.email}.`);
    console.log('All existing refresh-token sessions and unused recovery codes/tokens have been revoked.');
  } catch (err: any) {
    console.error(`\nRecovery failed: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  runCli();
}
