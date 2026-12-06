import 'dotenv/config';
import fs from 'fs';
import { PrismaClient } from '@prisma/client';
import { DemoManifest, resolveDbAndManifestPaths } from './demo-seed';

const PRESERVED_REAL_EMAILS = new Set(['anubhavgoraguddi@gmail.com', 'dhanush@gmail.com']);

/**
 * Manifest-scoped ordered deletion (leaf -> parent).
 * Never runs broad deleteMany({}) across collections; deletes ONLY exact IDs recorded in the manifest.
 */
const DELETION_ORDER: Array<[string, string]> = [
  ['auditLog', 'auditLog'],
  ['parentTeacherMeetingBooking', 'parentTeacherMeetingBooking'],
  ['parentTeacherMeetingSlot', 'parentTeacherMeetingSlot'],
  ['visitorEntryExit', 'visitorEntryExit'],
  ['visitor', 'visitor'],
  ['vehicleMaintenance', 'vehicleMaintenance'],
  ['fuelRecord', 'fuelRecord'],
  ['vehicleKmLog', 'vehicleKmLog'],
  ['vehicleAssignmentHistory', 'vehicleAssignmentHistory'],
  ['vehicle', 'vehicle'],
  ['facultyLeave', 'facultyLeave'],
  ['notification', 'notification'],
  ['noticeTarget', 'noticeTarget'],
  ['notice', 'notice'],
  ['studentResultSubjectDetail', 'studentResultSubjectDetail'],
  ['studentResultSnapshot', 'studentResultSnapshot'],
  ['studentMarks', 'studentMarks'],
  ['examAttendance', 'examAttendance'],
  ['examinationSubject', 'examinationSubject'],
  ['examinationClass', 'examinationClass'],
  ['examination', 'examination'],
  ['receipt', 'receipt'],
  ['payment', 'payment'],
  ['feeInstallment', 'feeInstallment'],
  ['studentFeeItem', 'studentFeeItem'],
  ['studentFeeAssignment', 'studentFeeAssignment'],
  ['feeStructureItem', 'feeStructureItem'],
  ['feeStructure', 'feeStructure'],
  ['assignmentTarget', 'assignmentTarget'],
  ['assignment', 'assignment'],
  ['academicBypassRequest', 'academicBypassRequest'],
  ['studentAttendance', 'studentAttendance'],
  ['attendanceSlot', 'attendanceSlot'],
  ['attendance', 'attendance'],
  ['timetableEntry', 'timetableEntry'],
  ['timeSlot', 'timeSlot'],
  ['room', 'room'],
  ['guardianStudentRelationship', 'guardianStudentRelationship'],
  ['guardian', 'guardian'],
  ['studentTransferLog', 'studentTransferLog'],
  ['studentAcademicEnrollment', 'studentAcademicEnrollment'],
  ['student', 'student'],
  ['classCoordinatorHistory', 'classCoordinatorHistory'],
  ['facultySubjectAssignment', 'facultySubjectAssignment'],
  ['classSubject', 'classSubject'],
  ['subject', 'subject'],
  ['section', 'section'],
  ['class', 'class'],
  ['academicYear', 'academicYear'],
  ['faculty', 'faculty'],
  ['nonFacultyStaff', 'nonFacultyStaff'],
  ['counter', 'counter'],
  ['userRole', 'userRole'],
  ['user', 'user'],
  ['systemSetting', 'systemSetting'],
];

export async function runDemoCleanup(options?: { databaseUrl?: string; manifestPath?: string }) {
  const resolved = resolveDbAndManifestPaths(process.argv.slice(2));
  const databaseUrl = options?.databaseUrl || resolved.databaseUrl;
  const manifestPath = options?.manifestPath || resolved.manifestPath;

  if (!fs.existsSync(manifestPath)) {
    console.log(`No demo manifest found at "${manifestPath}". Nothing to clean up (idempotent exit).`);
    return { deletedTotal: 0, cleaned: false };
  }

  const manifest: DemoManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  await prisma.$connect();

  let deletedTotal = 0;
  try {
    // Clean any dependent audit/token rows created while demo accounts were tested
    const demoUserIds = manifest.collections.user || [];
    if (demoUserIds.length > 0) {
      // Safeguard: never delete genuine production staff IDs
      const genuine = await prisma.user.findMany({
        where: { email: { in: Array.from(PRESERVED_REAL_EMAILS) } },
        select: { id: true },
      });
      const genuineSet = new Set(genuine.map((g) => g.id));
      const safeDemoUserIds = demoUserIds.filter((id) => !genuineSet.has(id));
      manifest.collections.user = safeDemoUserIds;

      const rtDel = await prisma.refreshToken.deleteMany({ where: { userId: { in: safeDemoUserIds } } });
      const prDel = await prisma.passwordResetToken.deleteMany({ where: { userId: { in: safeDemoUserIds } } });
      const acDel = await prisma.adminRecoveryCode.deleteMany({ where: { userId: { in: safeDemoUserIds } } });
      const auDel = await prisma.auditLog.deleteMany({ where: { userId: { in: safeDemoUserIds } } });
      deletedTotal += rtDel.count + prDel.count + acDel.count + auDel.count;
    }

    for (const [manifestKey, prismaDelegateName] of DELETION_ORDER) {
      const ids = manifest.collections[manifestKey];
      if (!ids || ids.length === 0) continue;

      const delegate = (prisma as any)[prismaDelegateName];
      if (!delegate || typeof delegate.deleteMany !== 'function') {
        continue;
      }

      const res = await delegate.deleteMany({
        where: { id: { in: ids } },
      });
      deletedTotal += res.count || 0;
    }

    fs.unlinkSync(manifestPath);
    console.log(
      `Demo cleanup complete on ${manifest.databaseName}. Deleted ${deletedTotal} manifest-tracked records; preserved real staff accounts.`
    );
    return { deletedTotal, cleaned: true };
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  runDemoCleanup().catch((err) => {
    console.error('Demo cleanup failed:', err);
    process.exit(1);
  });
}
