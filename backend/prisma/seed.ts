import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

export async function runCleanSchoolSeed(options?: { includeBootstrapAdminIfMissing?: boolean }) {
  console.log('Starting School-Only Production Seed (K-10, Zero Demo Data)...');

  // 1. Canonical School Roles (Class Coordinator is a Section assignment, not a global role)
  const roles = [
    {
      name: 'SUPER_ADMIN',
      displayName: 'Principal / Super Administrator',
      description: 'Universal administrative access and institutional governance authority.',
    },
    {
      name: 'OFFICE_ADMIN',
      displayName: 'Administrative Office Officer',
      description: 'Manages K-10 classes, sections, student admissions, fees, and school operations.',
    },
    {
      name: 'FACULTY',
      displayName: 'Faculty / Teacher',
      description: 'Classroom teaching, student attendance, marks entry, and assigned Class Coordinator duties.',
    },
    {
      name: 'NON_FACULTY',
      displayName: 'Non-Teaching Staff',
      description: 'Operational school staff including Attenders, Security Guards, Drivers, and support roles.',
    },
    {
      name: 'STUDENT',
      displayName: 'Student',
      description: 'Student academic portal for timetable, attendance, assignments, and results.',
    },
    {
      name: 'PARENT',
      displayName: 'Parent / Guardian',
      description: 'Parent portal for ward attendance, timetable, fee ledger, PTM bookings, and report cards.',
    },
  ];

  const roleMap = new Map<string, string>();
  for (const r of roles) {
    const upserted = await prisma.role.upsert({
      where: { name: r.name },
      update: { displayName: r.displayName, description: r.description },
      create: r,
    });
    roleMap.set(r.name, upserted.id);
  }

  // Remove legacy HOD role if somehow present
  await prisma.role.deleteMany({ where: { name: 'HOD' } });

  // 2. Canonical School Permissions
  const permissions = [
    { code: 'user:create', description: 'Create user accounts', module: 'USERS' },
    { code: 'user:read', description: 'View user profiles and directories', module: 'USERS' },
    { code: 'user:update', description: 'Modify user profile information', module: 'USERS' },
    { code: 'user:delete', description: 'Deactivate user accounts', module: 'USERS' },
    { code: 'user:approve', description: 'Approve or reject user registration requests', module: 'USERS' },
    { code: 'user:lock', description: 'Lock or unlock user accounts', module: 'USERS' },
    { code: 'academic:manage', description: 'Manage academic years, Classes 1-10, sections, and subjects', module: 'ACADEMIC' },
    { code: 'student:admit', description: 'Process student admissions, promotions, and transfers', module: 'ACADEMIC' },
    { code: 'student:read', description: 'View student academic profiles and guardian contacts', module: 'ACADEMIC' },
    { code: 'attendance:mark', description: 'Mark class attendance or staff check-in/out', module: 'ATTENDANCE' },
    { code: 'attendance:read_own', description: 'View own attendance history', module: 'ATTENDANCE' },
    { code: 'attendance:read_all', description: 'View school-wide attendance records', module: 'ATTENDANCE' },
    { code: 'attendance:correct', description: 'Submit attendance correction requests', module: 'ATTENDANCE' },
    { code: 'attendance:approve_correction', description: 'Approve attendance corrections', module: 'ATTENDANCE' },
    { code: 'audit:read', description: 'Inspect security and operational audit logs', module: 'AUDIT' },
    { code: 'system:configure', description: 'Configure school settings and security policies', module: 'SETTINGS' },
    { code: 'users.view', description: 'View user accounts and rosters', module: 'USERS' },
    { code: 'users.create', description: 'Create user accounts', module: 'USERS' },
    { code: 'users.edit', description: 'Modify user profiles and attributes', module: 'USERS' },
    { code: 'users.delete', description: 'Deactivate or suspend user accounts', module: 'USERS' },
    { code: 'users.approve', description: 'Approve applicant registration requests', module: 'USERS' },
    { code: 'users.reject', description: 'Reject applicant registration requests', module: 'USERS' },
    { code: 'users.roles.manage', description: 'Assign or update operational user roles', module: 'USERS' },
    { code: 'users.unlock', description: 'Unlock locked user accounts', module: 'USERS' },
    { code: 'fees.view', description: 'View fee structures and transactions', module: 'FEES' },
    { code: 'fees.create', description: 'Create fee structures and invoices', module: 'FEES' },
    { code: 'fees.edit', description: 'Modify fee ledger and adjustments', module: 'FEES' },
    { code: 'fees.payment', description: 'Process fee payments and issue receipts', module: 'FEES' },
    { code: 'fees.refund', description: 'Process fee payment refunds', module: 'FEES' },
    { code: 'fees.discount', description: 'Apply discounts and scholarships', module: 'FEES' },
    { code: 'reports.view', description: 'View school analytics and reports', module: 'REPORTS' },
    { code: 'reports.export', description: 'Export school reports to CSV/PDF', module: 'REPORTS' },
    { code: 'notices.create', description: 'Draft school notices and bulletins', module: 'NOTICES' },
    { code: 'notices.send', description: 'Broadcast notices to school recipients', module: 'NOTICES' },
    { code: 'vehicles.register', description: 'Manage school fleet and transport logs', module: 'FACILITIES' },
    { code: 'visitors.create', description: 'Issue campus visitor gate passes', module: 'FACILITIES' },
    { code: 'audit.view', description: 'Inspect security audit trails', module: 'AUDIT' },
    { code: 'settings.manage', description: 'Configure school policies and timings', module: 'SETTINGS' },
    { code: 'faculty.assign', description: 'Assign teachers to classes, sections, and subjects', module: 'ACADEMIC' },
    { code: 'rooms.manage', description: 'Configure classrooms and room capacities', module: 'ACADEMIC' },
    { code: 'timetable.view', description: 'View school and class timetables', module: 'TIMETABLE' },
    { code: 'timetable.manage', description: 'Configure school timings, slots, and timetables', module: 'TIMETABLE' },
    { code: 'extraclass.manage', description: 'Request and review extra classes', module: 'TIMETABLE' },
    { code: 'substitute.assign', description: 'Assign substitute teachers', module: 'TIMETABLE' },
  ];

  const existingPerms = await prisma.permission.findMany();
  const permMap = new Map<string, string>(existingPerms.map((p) => [p.code, p.id]));
  const missingPerms = permissions.filter((p) => !permMap.has(p.code));
  if (missingPerms.length > 0) {
    await prisma.permission.createMany({ data: missingPerms });
    const allPermsAfter = await prisma.permission.findMany();
    for (const p of allPermsAfter) permMap.set(p.code, p.id);
  }

  // Assign RolePermissions in batch
  const existingRps = await prisma.rolePermission.findMany();
  const rpKeySet = new Set(existingRps.map((rp) => `${rp.roleId}:${rp.permissionId}`));
  const toCreateRps: Array<{ roleId: string; permissionId: string }> = [];

  const superAdminRoleId = roleMap.get('SUPER_ADMIN')!;
  for (const permId of permMap.values()) {
    if (!rpKeySet.has(`${superAdminRoleId}:${permId}`)) {
      toCreateRps.push({ roleId: superAdminRoleId, permissionId: permId });
      rpKeySet.add(`${superAdminRoleId}:${permId}`);
    }
  }

  // Assign Office Admin permissions
  const officeRoleId = roleMap.get('OFFICE_ADMIN')!;
  const officePermCodes = [
    'user:read', 'user:approve', 'academic:manage', 'student:admit', 'student:read',
    'attendance:read_all', 'attendance:approve_correction', 'users.view', 'users.approve',
    'users.reject', 'fees.view', 'fees.create', 'fees.edit', 'fees.payment', 'fees.refund',
    'fees.discount', 'reports.view', 'reports.export', 'notices.create', 'notices.send',
    'vehicles.register', 'visitors.create', 'faculty.assign', 'rooms.manage',
    'timetable.view', 'timetable.manage', 'extraclass.manage', 'substitute.assign',
  ];
  for (const code of officePermCodes) {
    const permId = permMap.get(code);
    if (permId && !rpKeySet.has(`${officeRoleId}:${permId}`)) {
      toCreateRps.push({ roleId: officeRoleId, permissionId: permId });
      rpKeySet.add(`${officeRoleId}:${permId}`);
    }
  }

  // Assign Faculty permissions
  const facultyRoleId = roleMap.get('FACULTY')!;
  const facultyPermCodes = [
    'student:read', 'attendance:mark', 'attendance:read_own', 'attendance:correct',
    'notices.create', 'timetable.view', 'extraclass.manage', 'reports.view',
  ];
  for (const code of facultyPermCodes) {
    const permId = permMap.get(code);
    if (permId && !rpKeySet.has(`${facultyRoleId}:${permId}`)) {
      toCreateRps.push({ roleId: facultyRoleId, permissionId: permId });
      rpKeySet.add(`${facultyRoleId}:${permId}`);
    }
  }

  if (toCreateRps.length > 0) {
    await prisma.rolePermission.createMany({ data: toCreateRps });
  }

  // 3. System Settings (Flexible School Timings; NO periods_per_day)
  await prisma.systemSetting.deleteMany({ where: { key: 'periods_per_day' } });
  const defaultSettings = [
    { key: 'institution_name', value: 'St. Lawrence Public School', category: 'GENERAL', description: 'Official name of the school.' },
    { key: 'institution_code', value: 'SLA-2026', category: 'GENERAL', description: 'Institutional identification code.' },
    { key: 'school_start_time', value: '08:00', category: 'TIMETABLE', description: 'School opening time (24h HH:MM).' },
    { key: 'school_end_time', value: '14:00', category: 'TIMETABLE', description: 'School closing time (24h HH:MM).' },
    { key: 'working_days', value: 'MONDAY,TUESDAY,WEDNESDAY,THURSDAY,FRIDAY,SATURDAY', category: 'TIMETABLE', description: 'Comma-separated active school working days.' },
    { key: 'attendance_late_threshold_minutes', value: '15', category: 'ATTENDANCE', description: 'Minutes after start time before staff check-in is marked Late.' },
    { key: 'max_login_attempts', value: '5', category: 'SECURITY', description: 'Maximum consecutive failed login attempts before lockout.' },
    { key: 'account_lockout_duration_minutes', value: '15', category: 'SECURITY', description: 'Temporary lockout duration in minutes.' },
    { key: 'attendance_submission_window_minutes', value: '120', category: 'ATTENDANCE', description: 'Permitted minutes after session end time to submit/finalize attendance.' },
    { key: 'minimum_required_attendance_percentage', value: '75', category: 'ATTENDANCE', description: 'School threshold percentage for low attendance & exam eligibility.' },
    { key: 'allow_extra_class_unapproved_attendance', value: 'false', category: 'ATTENDANCE', description: 'Whether attendance slots can open for unapproved extra classes.' },
  ];

  const existingSettings = await prisma.systemSetting.findMany({ select: { key: true } });
  const settingKeys = new Set(existingSettings.map((s) => s.key));
  const missingSettings = defaultSettings.filter((s) => !settingKeys.has(s.key));
  if (missingSettings.length > 0) {
    await prisma.systemSetting.createMany({ data: missingSettings });
  }

  // 4. Institution Settings Singleton
  const inst = await prisma.institutionSettings.findFirst();
  if (!inst) {
    await prisma.institutionSettings.create({
      data: {
        institutionName: 'St. Lawrence Public School',
        address: '100 Campus Avenue, Knowledge City',
        contactPhone: '+91 98765 43210',
        contactEmail: 'principal@school.edu',
        attendanceThresholdPercent: 75.0,
        attendanceSubmissionWindowMins: 120,
        visitorMaxHoursAlert: 4,
        currencySymbol: '₹',
        dateFormat: 'YYYY-MM-DD',
        timezone: 'Asia/Kolkata',
        schoolStartTime: '08:00',
        schoolEndTime: '14:00',
        workingDays: 'MONDAY,TUESDAY,WEDNESDAY,THURSDAY,FRIDAY,SATURDAY',
      },
    });
  }

  // 5. Standard Grade Scale Rules (CBSE/K-10 Grading Scale)
  const grades = [
    { gradeName: 'A+', minPercentage: 90, maxPercentage: 100, gradePoint: 10.0, passFailStatus: 'PASS', displayLabel: 'Outstanding' },
    { gradeName: 'A', minPercentage: 80, maxPercentage: 89.99, gradePoint: 9.0, passFailStatus: 'PASS', displayLabel: 'Excellent' },
    { gradeName: 'B+', minPercentage: 70, maxPercentage: 79.99, gradePoint: 8.0, passFailStatus: 'PASS', displayLabel: 'Very Good' },
    { gradeName: 'B', minPercentage: 60, maxPercentage: 69.99, gradePoint: 7.0, passFailStatus: 'PASS', displayLabel: 'Good' },
    { gradeName: 'C', minPercentage: 50, maxPercentage: 59.99, gradePoint: 6.0, passFailStatus: 'PASS', displayLabel: 'Above Average' },
    { gradeName: 'D', minPercentage: 35, maxPercentage: 49.99, gradePoint: 4.0, passFailStatus: 'PASS', displayLabel: 'Pass' },
    { gradeName: 'F', minPercentage: 0, maxPercentage: 34.99, gradePoint: 0.0, passFailStatus: 'FAIL', displayLabel: 'Needs Improvement' },
  ];
  for (const g of grades) {
    await prisma.gradeScaleRule.upsert({
      where: { gradeName: g.gradeName },
      update: {
        minPercentage: g.minPercentage,
        maxPercentage: g.maxPercentage,
        gradePoint: g.gradePoint,
        passFailStatus: g.passFailStatus,
        displayLabel: g.displayLabel,
      },
      create: g,
    });
  }

  // 6. Standard School Fee Categories (ensure baseline fee structure categories always exist)
  const feeCategories = [
    { code: 'TUITION', name: 'Tuition Fee', description: 'Standard term/monthly school tuition fee' },
    { code: 'ADMISSION', name: 'Admission Fee', description: 'One-time school admission & registration fee' },
    { code: 'EXAM', name: 'Examination Fee', description: 'Term and annual assessment examination fee' },
    { code: 'LAB', name: 'Science & Computer Lab Fee', description: 'Laboratory equipment & computer usage fee' },
    { code: 'LIBRARY', name: 'Library Fee', description: 'Annual school library access fee' },
    { code: 'TRANSPORT', name: 'School Bus Transport Fee', description: 'Optional school transport fee' },
    { code: 'ACTIVITY', name: 'Co-Curricular & Sports Fee', description: 'Sports, arts, and school activity fee' },
  ];
  for (const fc of feeCategories) {
    await prisma.feeCategory.upsert({
      where: { code: fc.code },
      update: { name: fc.name, description: fc.description, status: 'ACTIVE' },
      create: { ...fc, status: 'ACTIVE' },
    });
  }

  // 7. Optional initial admin bootstrap ONLY when explicitly provided via env var and no SUPER_ADMIN exists
  if (options?.includeBootstrapAdminIfMissing && process.env.INITIAL_PRINCIPAL_PASSWORD) {
    const adminCount = await prisma.user.count({ where: { activeRole: 'SUPER_ADMIN' } });
    if (adminCount === 0) {
      const email = (process.env.INITIAL_PRINCIPAL_EMAIL || 'principal@school.edu').toLowerCase();
      const hash = await bcrypt.hash(process.env.INITIAL_PRINCIPAL_PASSWORD, 12);
      const user = await prisma.user.create({
        data: {
          email,
          username: 'principal',
          passwordHash: hash,
          firstName: 'School',
          lastName: 'Principal',
          status: 'ACTIVE',
          activeRole: 'SUPER_ADMIN',
          userCategory: 'ADMINISTRATIVE',
        },
      });
      await prisma.userRole.create({
        data: { userId: user.id, roleId: superAdminRoleId, isPrimary: true },
      });
      console.log(`Bootstrapped initial Principal account: ${email}`);
    }
  }

  console.log('Clean School-Only Seed Completed.');
}

if (require.main === module) {
  runCleanSchoolSeed({ includeBootstrapAdminIfMissing: true })
    .catch((e) => {
      console.error('Seed failed:', e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
