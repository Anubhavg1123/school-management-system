import { prisma } from '../src/prisma';

export interface IntegrityReport {
  timestamp: string;
  totalChecks: number;
  passedChecks: number;
  issuesFound: Array<{
    category: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    description: string;
    count: number;
  }>;
}

export const runDataIntegrityCheck = async (): Promise<IntegrityReport> => {
  const issues: IntegrityReport['issuesFound'] = [];
  let totalChecks = 0;
  let passedChecks = 0;

  // 1. Check for Students without valid User link
  totalChecks++;
  const [allStudents, allUsers] = await Promise.all([
    prisma.student.findMany({ select: { id: true, userId: true } }),
    prisma.user.findMany({ select: { id: true } }),
  ]);
  const userIds = new Set(allUsers.map((u) => u.id));
  const orphanStudents = allStudents.filter((s) => !userIds.has(s.userId));
  if (orphanStudents.length > 0) {
    issues.push({
      category: 'STUDENTS',
      severity: 'CRITICAL',
      description: 'Student records found without associated User accounts.',
      count: orphanStudents.length,
    });
  } else {
    passedChecks++;
  }

  // 2. Check for Inconsistent User Roles (UserRoles without valid User or Role)
  totalChecks++;
  const [allUserRoles, allRoles] = await Promise.all([
    prisma.userRole.findMany({ select: { id: true, userId: true, roleId: true } }),
    prisma.role.findMany({ select: { id: true } }),
  ]);
  const roleIds = new Set(allRoles.map((r) => r.id));
  const orphanUserRoles = allUserRoles.filter((ur) => !userIds.has(ur.userId) || !roleIds.has(ur.roleId));
  if (orphanUserRoles.length > 0) {
    issues.push({
      category: 'AUTH_RBAC',
      severity: 'HIGH',
      description: 'UserRole records found with unlinked User or Role.',
      count: orphanUserRoles.length,
    });
  } else {
    passedChecks++;
  }

  // 3. Check for Payments with unlinked Student Fee Assignment
  totalChecks++;
  const [allPayments, allAssignments] = await Promise.all([
    prisma.payment.findMany({ select: { id: true, feeAssignmentId: true } }),
    prisma.studentFeeAssignment.findMany({ select: { id: true } }),
  ]);
  const assignmentIds = new Set(allAssignments.map((a) => a.id));
  const orphanPayments = allPayments.filter(
    (p) => p.feeAssignmentId && !assignmentIds.has(p.feeAssignmentId)
  );
  if (orphanPayments.length > 0) {
    issues.push({
      category: 'FINANCE',
      severity: 'HIGH',
      description: 'Payment transactions found without valid StudentFeeAssignment.',
      count: orphanPayments.length,
    });
  } else {
    passedChecks++;
  }

  // 4. Check for Student Attendance records without valid Student
  totalChecks++;
  const studentIds = new Set(allStudents.map((s) => s.id));
  const allAttendance = await prisma.studentAttendance.findMany({ select: { id: true, studentId: true } });
  const orphanAttendance = allAttendance.filter((a) => !studentIds.has(a.studentId));
  if (orphanAttendance.length > 0) {
    issues.push({
      category: 'ATTENDANCE',
      severity: 'HIGH',
      description: 'StudentAttendance entries found referencing non-existent Student.',
      count: orphanAttendance.length,
    });
  } else {
    passedChecks++;
  }

  // 5. Check for Student Marks without valid Examination Subject
  totalChecks++;
  const [allMarks, allExamSubjects] = await Promise.all([
    prisma.studentMarks.findMany({ select: { id: true, examinationSubjectId: true } }),
    prisma.examinationSubject.findMany({ select: { id: true } }),
  ]);
  const examSubjectIds = new Set(allExamSubjects.map((es) => es.id));
  const orphanMarks = allMarks.filter((m) => !examSubjectIds.has(m.examinationSubjectId));
  if (orphanMarks.length > 0) {
    issues.push({
      category: 'EXAMINATIONS',
      severity: 'HIGH',
      description: 'StudentMarks entries found without associated ExaminationSubject.',
      count: orphanMarks.length,
    });
  } else {
    passedChecks++;
  }

  return {
    timestamp: new Date().toISOString(),
    totalChecks,
    passedChecks,
    issuesFound: issues,
  };
};

if (require.main === module) {
  runDataIntegrityCheck()
    .then((report) => {
      console.log('==============================================');
      console.log('       INSTITUTION DATA INTEGRITY AUDIT       ');
      console.log('==============================================');
      console.log(`Timestamp: ${report.timestamp}`);
      console.log(`Checks Run: ${report.totalChecks} | Passed: ${report.passedChecks}`);
      if (report.issuesFound.length === 0) {
        console.log('STATUS: ALL INTEGRITY CHECKS PASSED (0 ANOMALIES)');
      } else {
        console.log(`STATUS: ${report.issuesFound.length} ANOMALIES DETECTED`);
        report.issuesFound.forEach((issue) => {
          console.log(` - [${issue.severity}] ${issue.category}: ${issue.description} (${issue.count} records)`);
        });
      }
      console.log('==============================================');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Integrity check failed with error:', err);
      process.exit(1);
    });
}
