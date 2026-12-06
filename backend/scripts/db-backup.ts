import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';

export interface BackupResult {
  success: boolean;
  backupPath: string;
  checksum: string;
  sizeBytes: number;
  timestamp: string;
  counts: {
    usersCount: number;
    studentsCount: number;
    rolesCount: number;
    classesCount: number;
    examinationsCount: number;
  };
}

export const createDatabaseBackup = async (customBackupDir?: string): Promise<BackupResult> => {
  const backupDir = customBackupDir || path.resolve(__dirname, '../backups');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const dbUrl = process.env.DATABASE_URL || '';
  if (!dbUrl.startsWith('mongodb')) {
    throw new Error('DATABASE_URL must be configured as a MongoDB connection URI for Atlas backup.');
  }

  const client = new PrismaClient();
  await client.$connect();

  try {
    const [
      roles,
      permissions,
      rolePermissions,
      users,
      userRoles,
      institutionSettings,
      academicYears,
      classes,
      sections,
      subjects,
      faculty,
      nonFacultyStaff,
      students,
      guardians,
      studentAcademicEnrollments,
      counters,
      timeSlots,
      timetableEntries,
      feeCategories,
      feeStructures,
      studentFeeAssignments,
      payments,
      examinations,
      studentMarks,
    ] = await Promise.all([
      client.role.findMany(),
      client.permission.findMany(),
      client.rolePermission.findMany(),
      client.user.findMany(),
      client.userRole.findMany(),
      client.institutionSettings.findMany(),
      client.academicYear.findMany(),
      client.class.findMany(),
      client.section.findMany(),
      client.subject.findMany(),
      client.faculty.findMany(),
      client.nonFacultyStaff.findMany(),
      client.student.findMany(),
      client.guardian.findMany(),
      client.studentAcademicEnrollment.findMany(),
      client.counter.findMany(),
      client.timeSlot.findMany(),
      client.timetableEntry.findMany(),
      client.feeCategory.findMany(),
      client.feeStructure.findMany(),
      client.studentFeeAssignment.findMany(),
      client.payment.findMany(),
      client.examination.findMany(),
      client.studentMarks.findMany(),
    ]);

    const snapshot = {
      formatVersion: 2,
      engine: 'mongodb',
      exportedAt: new Date().toISOString(),
      collections: {
        roles,
        permissions,
        rolePermissions,
        users,
        userRoles,
        institutionSettings,
        academicYears,
        classes,
        sections,
        subjects,
        faculty,
        nonFacultyStaff,
        students,
        guardians,
        studentAcademicEnrollments,
        counters,
        timeSlots,
        timetableEntries,
        feeCategories,
        feeStructures,
        studentFeeAssignments,
        payments,
        examinations,
        studentMarks,
      },
    };

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFileName = `school-mongo-backup-${timestamp}.json`;
    const targetBackupPath = path.join(backupDir, backupFileName);

    const payloadJson = JSON.stringify(snapshot, null, 2);
    fs.writeFileSync(targetBackupPath, payloadJson, 'utf-8');

    const fileBuffer = fs.readFileSync(targetBackupPath);
    const hash = crypto.createHash('sha256').update(fileBuffer).digest('hex');
    const stats = fs.statSync(targetBackupPath);

    fs.writeFileSync(`${targetBackupPath}.sha256`, hash, 'utf-8');

    return {
      success: true,
      backupPath: targetBackupPath,
      checksum: hash,
      sizeBytes: stats.size,
      timestamp: snapshot.exportedAt,
      counts: {
        usersCount: users.length,
        studentsCount: students.length,
        rolesCount: roles.length,
        classesCount: classes.length,
        examinationsCount: examinations.length,
      },
    };
  } finally {
    await client.$disconnect();
  }
};

if (require.main === module) {
  console.log('[DB BACKUP] Starting MongoDB Atlas JSON snapshot...');
  createDatabaseBackup()
    .then((result) => {
      console.log('[DB BACKUP] Backup created successfully:');
      console.log(` - File: ${result.backupPath}`);
      console.log(` - Size: ${(result.sizeBytes / 1024).toFixed(2)} KB`);
      console.log(` - SHA256: ${result.checksum}`);
      console.log(` - Counts: ${JSON.stringify(result.counts)}`);
      process.exit(0);
    })
    .catch((err: any) => {
      console.error('[DB BACKUP] Backup failed:', err?.message || err);
      process.exit(1);
    });
}
