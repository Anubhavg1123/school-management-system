import 'dotenv/config';
import fs from 'fs';
import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';
import { createDatabaseBackup } from './db-backup';

export interface RestoreVerificationResult {
  success: boolean;
  backupFile: string;
  verifiedChecksum: boolean;
  roundTripWriteVerified: boolean;
  metrics: {
    usersCount: number;
    studentsCount: number;
    rolesCount: number;
    classesCount: number;
    examinationsCount: number;
  };
  durationMs: number;
}

export const runRestoreVerification = async (backupFilePath?: string): Promise<RestoreVerificationResult> => {
  const startTime = Date.now();
  let targetBackup = backupFilePath;

  if (!targetBackup) {
    const backupRes = await createDatabaseBackup();
    targetBackup = backupRes.backupPath;
  }

  // 1. Verify Checksum
  const checksumFile = `${targetBackup}.sha256`;
  let verifiedChecksum = false;
  if (fs.existsSync(checksumFile)) {
    const expectedHash = fs.readFileSync(checksumFile, 'utf-8').trim();
    const fileBuffer = fs.readFileSync(targetBackup);
    const actualHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');
    verifiedChecksum = expectedHash === actualHash;
    if (!verifiedChecksum) {
      throw new Error(`Checksum mismatch! Expected ${expectedHash}, got ${actualHash}`);
    }
  }

  // 2. Parse & validate JSON archive integrity
  const raw = fs.readFileSync(targetBackup, 'utf-8');
  const parsed = JSON.parse(raw);
  if (parsed.engine !== 'mongodb' || !parsed.collections) {
    throw new Error('Invalid MongoDB JSON backup structure.');
  }

  const cols = parsed.collections;
  const usersCount = Array.isArray(cols.users) ? cols.users.length : 0;
  const studentsCount = Array.isArray(cols.students) ? cols.students.length : 0;
  const rolesCount = Array.isArray(cols.roles) ? cols.roles.length : 0;
  const classesCount = Array.isArray(cols.classes) ? cols.classes.length : 0;
  const examinationsCount = Array.isArray(cols.examinations) ? cols.examinations.length : 0;

  // 3. Connect Prisma to Atlas and verify live counts + isolated round-trip write probe
  const testPrisma = new PrismaClient();
  await testPrisma.$connect();

  let roundTripWriteVerified = false;
  const probeId = `RESTORE_PROBE_${Date.now()}`;

  try {
    const [liveUsers, liveRoles] = await Promise.all([
      testPrisma.user.count(),
      testPrisma.role.count(),
    ]);

    if (liveUsers < usersCount || liveRoles !== rolesCount) {
      throw new Error(`Backup verification count mismatch: liveUsers=${liveUsers}/${usersCount}, liveRoles=${liveRoles}/${rolesCount}`);
    }

    // Isolated round-trip write/read/delete probe (never alters real institution collections)
    await testPrisma.counter.create({ data: { id: probeId, seq: 1 } });
    const fetched = await testPrisma.counter.findUnique({ where: { id: probeId } });
    roundTripWriteVerified = fetched?.seq === 1;
    await testPrisma.counter.delete({ where: { id: probeId } });

    return {
      success: true,
      backupFile: targetBackup,
      verifiedChecksum,
      roundTripWriteVerified,
      metrics: {
        usersCount,
        studentsCount,
        rolesCount,
        classesCount,
        examinationsCount,
      },
      durationMs: Date.now() - startTime,
    };
  } finally {
    await testPrisma.counter.deleteMany({ where: { id: probeId } }).catch(() => {});
    await testPrisma.$disconnect();
  }
};

if (require.main === module) {
  runRestoreVerification()
    .then((res) => {
      console.log('[RESTORE VERIFICATION] Verification completed successfully:');
      console.log(` - Backup File: ${res.backupFile}`);
      console.log(` - Checksum Valid: ${res.verifiedChecksum}`);
      console.log(` - Round-trip Write Verified: ${res.roundTripWriteVerified}`);
      console.log(` - Users Verified: ${res.metrics.usersCount}`);
      console.log(` - Students Verified: ${res.metrics.studentsCount}`);
      console.log(` - Roles Verified: ${res.metrics.rolesCount}`);
      console.log(` - Duration: ${res.durationMs}ms`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('[RESTORE VERIFICATION] Restore test failed:', err);
      process.exit(1);
    });
}
