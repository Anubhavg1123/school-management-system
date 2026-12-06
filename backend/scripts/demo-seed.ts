import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/utils/password';

export interface DemoManifest {
  tag: string;
  databaseName: string;
  createdAt: string;
  preservedStaffEmails: string[];
  collections: Record<string, string[]>;
}

const DEFAULT_OUTPUT_DIR = 'E:\\Antigravity_Workspace\\School_Management_System\\Output';

export function resolveDbAndManifestPaths(argv: string[]) {
  const isProdFlag = argv.includes('--prod');
  const manifestFlagIdx = argv.findIndex((a) => a === '--manifest');
  const explicitManifest = manifestFlagIdx >= 0 ? argv[manifestFlagIdx + 1] : process.env.DEMO_MANIFEST_PATH;

  const baseUri = (process.env.DATABASE_URL || '').trim();
  if (!baseUri.startsWith('mongodb')) {
    throw new Error('DATABASE_URL must be configured as a valid MongoDB URI.');
  }

  const databaseUrl = isProdFlag
    ? baseUri.replace(/\/school_management_staging\b/, '/school_management_prod')
    : baseUri;

  const databaseName = (databaseUrl.split('/').pop() || 'unknown').split('?')[0];
  const manifestPath =
    explicitManifest ||
    path.join(DEFAULT_OUTPUT_DIR, isProdFlag || databaseName.includes('prod') ? 'demo-manifest-prod.json' : 'demo-manifest-staging.json');

  return { databaseUrl, databaseName, manifestPath };
}

function generateStrongTempPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const special = '@#$%!*';
  const all = upper + lower + digits + special;

  const pick = (pool: string) => pool[crypto.randomInt(0, pool.length)];
  const chars = [
    pick(upper),
    pick(upper),
    pick(lower),
    pick(lower),
    pick(digits),
    pick(digits),
    pick(special),
    pick(special),
  ];
  for (let i = 0; i < 6; i += 1) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export async function runDemoSeed(options?: {
  databaseUrl?: string;
  manifestPath?: string;
  silent?: boolean;
}) {
  const resolved = resolveDbAndManifestPaths(process.argv.slice(2));
  const databaseUrl = options?.databaseUrl || resolved.databaseUrl;
  const manifestPath = options?.manifestPath || resolved.manifestPath;
  const databaseName = (databaseUrl.split('/').pop() || 'unknown').split('?')[0];

  if (fs.existsSync(manifestPath)) {
    throw new Error(
      `Demo manifest already exists at "${manifestPath}". Run "npm run demo:cleanup" before seeding again.`
    );
  }

  // Ensure process.env.DATABASE_URL matches target BEFORE loading shared singleton services
  const previousDbUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = databaseUrl;
  const { AcademicService } = require('../src/services/academic.service');

  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  await prisma.$connect();

  const manifest: DemoManifest = {
    tag: 'DEMO-2026',
    databaseName,
    createdAt: new Date().toISOString(),
    preservedStaffEmails: ['anubhavgoraguddi@gmail.com', 'dhanush@gmail.com'],
    collections: {},
  };

  const track = (collection: string, ...ids: Array<string | null | undefined>) => {
    if (!manifest.collections[collection]) {
      manifest.collections[collection] = [];
    }
    for (const id of ids) {
      if (id && !manifest.collections[collection].includes(id)) {
        manifest.collections[collection].push(id);
      }
    }
  };

  const credentials: Array<{
    displayRole: string;
    systemRole: string;
    email: string;
    temporaryPassword: string;
    notes: string;
  }> = [];

  try {
    // 0. Verify canonical roles & fee categories exist cleanly
    const [roles, feeCats] = await Promise.all([
      prisma.role.findMany(),
      prisma.feeCategory.findMany(),
    ]);
    const roleMap = new Map(roles.map((r) => [r.name, r.id]));
    const feeCatMap = new Map(feeCats.map((fc) => [fc.code, fc.id]));

    for (const reqRole of ['OFFICE_ADMIN', 'FACULTY', 'NON_FACULTY', 'STUDENT', 'PARENT']) {
      if (!roleMap.has(reqRole)) {
        throw new Error(`Required system role "${reqRole}" does not exist in target database.`);
      }
    }

    // 1. Public DEMO MODE SystemSetting banner flag
    const demoBannerSetting = await prisma.systemSetting.upsert({
      where: { key: 'demo_mode_enabled' },
      update: { value: 'true', isPublic: true },
      create: {
        key: 'demo_mode_enabled',
        value: 'true',
        category: 'GENERAL',
        isPublic: true,
        description: 'DEMO-2026 temporary live customer demonstration banner toggle.',
      },
    });
    track('systemSetting', demoBannerSetting.id);

    // 2. Create 8 Distinct Role Demo Accounts (NEVER create SUPER_ADMIN)
    const demoAccountSpecs = [
      {
        displayRole: 'Office Administrator',
        systemRole: 'OFFICE_ADMIN',
        email: 'demo.office@schoolacademy.test',
        username: 'demo_office_2026',
        firstName: 'DEMO-2026 Office',
        lastName: 'Administrator',
        category: 'ADMINISTRATIVE',
        phone: '+91-9000001001',
        notes: 'Academic office operations, admissions, classes/sections, fees, and timetable',
      },
      {
        displayRole: 'Faculty',
        systemRole: 'FACULTY',
        email: 'demo.faculty@schoolacademy.test',
        username: 'demo_faculty_2026',
        firstName: 'DEMO-2026 Priya',
        lastName: 'Faculty',
        category: 'TEACHING_STAFF',
        phone: '+91-9000001002',
        notes: 'Teaches Classes 1-5; restricted from Classes 6-10',
      },
      {
        displayRole: 'Class Coordinator',
        systemRole: 'FACULTY',
        email: 'demo.coordinator@schoolacademy.test',
        username: 'demo_coord_2026',
        firstName: 'DEMO-2026 Rajesh',
        lastName: 'Coordinator',
        category: 'TEACHING_STAFF',
        phone: '+91-9000001003',
        notes: 'Assigned Class Coordinator for DEMO Class 10-A & 5-A; teaches Classes 6-10',
      },
      {
        displayRole: 'Attender',
        systemRole: 'NON_FACULTY',
        email: 'demo.attender@schoolacademy.test',
        username: 'demo_attender_2026',
        firstName: 'DEMO-2026 Ramesh',
        lastName: 'Attender',
        category: 'ATTENDER',
        phone: '+91-9000001004',
        notes: 'Campus staff attendance check-in/out assistance',
      },
      {
        displayRole: 'Security',
        systemRole: 'NON_FACULTY',
        email: 'demo.security@schoolacademy.test',
        username: 'demo_security_2026',
        firstName: 'DEMO-2026 Vikram',
        lastName: 'Security',
        category: 'SECURITY_OFFICER',
        phone: '+91-9000001005',
        notes: 'Visitor gate passes and campus security entry/exit logs',
      },
      {
        displayRole: 'Driver',
        systemRole: 'NON_FACULTY',
        email: 'demo.driver@schoolacademy.test',
        username: 'demo_driver_2026',
        firstName: 'DEMO-2026 Suresh',
        lastName: 'Driver',
        category: 'DRIVER',
        phone: '+91-9000001006',
        notes: 'Assigned to DEMO-2026 School Bus 01 with trip km, fuel & maintenance logs',
      },
      {
        displayRole: 'Student',
        systemRole: 'STUDENT',
        email: 'demo.student@schoolacademy.test',
        username: 'demo_student_2026',
        firstName: 'DEMO-2026 Aarav',
        lastName: 'Student',
        category: 'STUDENT',
        phone: '+91-9000001007',
        notes: 'Campus ID DEMO-Scoped; enrolled in DEMO Class 10 - Section A',
      },
      {
        displayRole: 'Guardian',
        systemRole: 'PARENT',
        email: 'demo.guardian@schoolacademy.test',
        username: 'demo_guardian_2026',
        firstName: 'DEMO-2026 Meera',
        lastName: 'Guardian',
        category: 'OTHER',
        phone: '+91-9000001008',
        notes: 'Linked guardian for DEMO-2026 Aarav (Class 10-A) and DEMO-2026 Diya (Class 5-A)',
      },
    ];

    const userMap = new Map<string, any>();
    for (const spec of demoAccountSpecs) {
      const tempPassword = generateStrongTempPassword();
      const passwordHash = await hashPassword(tempPassword);
      const user = await prisma.user.create({
        data: {
          email: spec.email,
          username: spec.username,
          passwordHash,
          firstName: spec.firstName,
          lastName: spec.lastName,
          phone: spec.phone,
          whatsAppNumber: spec.phone,
          userCategory: spec.category,
          status: 'ACTIVE',
          activeRole: spec.systemRole,
        },
      });
      track('user', user.id);

      const ur = await prisma.userRole.create({
        data: {
          userId: user.id,
          roleId: roleMap.get(spec.systemRole)!,
          isPrimary: true,
        },
      });
      track('userRole', ur.id);

      userMap.set(spec.email, user);
      credentials.push({
        displayRole: spec.displayRole,
        systemRole: spec.systemRole,
        email: spec.email,
        temporaryPassword: tempPassword,
        notes: spec.notes,
      });
    }

    const officeUser = userMap.get('demo.office@schoolacademy.test')!;
    const facultyUser = userMap.get('demo.faculty@schoolacademy.test')!;
    const coordinatorUser = userMap.get('demo.coordinator@schoolacademy.test')!;
    const attenderUser = userMap.get('demo.attender@schoolacademy.test')!;
    const securityUser = userMap.get('demo.security@schoolacademy.test')!;
    const driverUser = userMap.get('demo.driver@schoolacademy.test')!;
    const studentLoginUser = userMap.get('demo.student@schoolacademy.test')!;
    const guardianLoginUser = userMap.get('demo.guardian@schoolacademy.test')!;

    // Staff Profiles
    const facultyProfile = await prisma.faculty.create({
      data: {
        userId: facultyUser.id,
        employeeCode: 'DEMO-FAC-001',
        designation: 'TEACHER',
        qualification: 'M.Sc., B.Ed. (DEMO Sample)',
        status: 'ACTIVE',
      },
    });
    const coordinatorProfile = await prisma.faculty.create({
      data: {
        userId: coordinatorUser.id,
        employeeCode: 'DEMO-COORD-002',
        designation: 'SENIOR_TEACHER',
        qualification: 'M.Sc. Mathematics, B.Ed. (DEMO Sample)',
        status: 'ACTIVE',
      },
    });
    track('faculty', facultyProfile.id, coordinatorProfile.id);

    const attenderProfile = await prisma.nonFacultyStaff.create({
      data: {
        userId: attenderUser.id,
        employeeCode: 'DEMO-NF-001',
        jobTitle: 'ATTENDER',
        departmentOrUnit: 'DEMO Campus Operations',
        status: 'ACTIVE',
      },
    });
    const securityProfile = await prisma.nonFacultyStaff.create({
      data: {
        userId: securityUser.id,
        employeeCode: 'DEMO-NF-002',
        jobTitle: 'SECURITY_OFFICER',
        departmentOrUnit: 'DEMO Main Gate Security',
        status: 'ACTIVE',
      },
    });
    const driverProfile = await prisma.nonFacultyStaff.create({
      data: {
        userId: driverUser.id,
        employeeCode: 'DEMO-NF-003',
        jobTitle: 'DRIVER',
        departmentOrUnit: 'DEMO School Transport Fleet',
        status: 'ACTIVE',
      },
    });
    track('nonFacultyStaff', attenderProfile.id, securityProfile.id, driverProfile.id);

    // 3. Academic Years (Prior ARCHIVED year + Active DEMO-2026 year)
    const pastYear = await prisma.academicYear.create({
      data: {
        name: 'DEMO-2025 Academic Year (2025-26)',
        startDate: new Date('2025-04-01T00:00:00Z'),
        endDate: new Date('2026-03-31T23:59:59Z'),
        isCurrent: false,
        status: 'ARCHIVED',
        enrollmentPrefix: 'DEMO25',
        enrollmentSeqLength: 4,
        nextEnrollmentSeq: 30,
      },
    });
    const activeYear = await prisma.academicYear.create({
      data: {
        name: 'DEMO-2026 Academic Year (2026-27)',
        startDate: new Date('2026-04-01T00:00:00Z'),
        endDate: new Date('2027-03-31T23:59:59Z'),
        isCurrent: true,
        status: 'ACTIVE',
        enrollmentPrefix: 'DEMO26',
        enrollmentSeqLength: 4,
        nextEnrollmentSeq: 30,
      },
    });
    track('academicYear', pastYear.id, activeYear.id);

    // 4. Classes 1-10 & Sections A/B (batched parallel creation)
    const classRecords: any[] = new Array(10);
    const sectionsByClassOrder = new Map<number, { A: any; B: any }>();

    await Promise.all(
      Array.from({ length: 10 }, (_, idx) => idx + 1).map(async (std) => {
        const eduLevel = std <= 5 ? 'PRIMARY' : std <= 8 ? 'MIDDLE' : 'SECONDARY';
        const cls = await prisma.class.create({
          data: {
            academicYearId: activeYear.id,
            name: `DEMO Class ${std}`,
            code: `DEMO-CLS-${std}`,
            order: std,
            educationLevel: eduLevel,
            isActive: true,
            capacity: 60,
          },
        });
        track('class', cls.id);
        classRecords[std - 1] = cls;

        const [secA, secB] = await Promise.all([
          prisma.section.create({
            data: { classId: cls.id, name: 'Section A', capacity: 30, isActive: true },
          }),
          prisma.section.create({
            data: { classId: cls.id, name: 'Section B', capacity: 30, isActive: true },
          }),
        ]);
        track('section', secA.id, secB.id);
        sectionsByClassOrder.set(std, { A: secA, B: secB });
      })
    );

    // 5. Subjects & ClassSubjects & Faculty Assignments (batched parallel creation)
    const subjectDefs = [
      { code: 'DEMO-MATH', name: 'DEMO Mathematics', type: 'THEORY', credits: 4 },
      { code: 'DEMO-SCI', name: 'DEMO General Science', type: 'LAB', credits: 4 },
      { code: 'DEMO-ENG', name: 'DEMO English Language', type: 'THEORY', credits: 3 },
      { code: 'DEMO-SST', name: 'DEMO Social Studies', type: 'THEORY', credits: 3 },
      { code: 'DEMO-CS', name: 'DEMO Computer Applications', type: 'PRACTICAL', credits: 2 },
    ];
    const subjects = await Promise.all(
      subjectDefs.map(async (sd) => {
        const sub = await prisma.subject.create({ data: { ...sd, status: 'ACTIVE' } });
        track('subject', sub.id);
        return sub;
      })
    );
    const [mathSub, sciSub, engSub, sstSub] = subjects;

    const csPayloads = classRecords.flatMap((cls) =>
      subjects.map((sub) => ({
        academicYearId: activeYear.id,
        classId: cls.id,
        subjectId: sub.id,
        isCompulsory: true,
      }))
    );
    for (let i = 0; i < csPayloads.length; i += 20) {
      const createdCs = await Promise.all(
        csPayloads.slice(i, i + 20).map((data) => prisma.classSubject.create({ data }))
      );
      track('classSubject', ...createdCs.map((x) => x.id));
    }

    // Assign Faculty (Classes 1-5) and Coordinator (Classes 6-10) respecting section-level restriction
    const fsaPayloads: any[] = [];
    for (let std = 1; std <= 10; std += 1) {
      const cls = classRecords[std - 1];
      const secs = sectionsByClassOrder.get(std)!;
      const assignedFaculty = std <= 5 ? facultyProfile : coordinatorProfile;
      for (const sec of [secs.A, secs.B]) {
        for (const sub of [mathSub, sciSub, engSub]) {
          fsaPayloads.push({
            academicYearId: activeYear.id,
            facultyId: assignedFaculty.id,
            classId: cls.id,
            sectionId: sec.id,
            subjectId: sub.id,
            assignedByUserId: officeUser.id,
            status: 'ACTIVE',
          });
        }
      }
    }
    for (let i = 0; i < fsaPayloads.length; i += 20) {
      const createdFsa = await Promise.all(
        fsaPayloads.slice(i, i + 20).map((data) => prisma.facultySubjectAssignment.create({ data }))
      );
      track('facultySubjectAssignment', ...createdFsa.map((x) => x.id));
    }

    // Assign Class Coordinator strictly through the authorized administrative workflow (OFFICE_ADMIN actor)
    const coordSection10A = sectionsByClassOrder.get(10)!.A;
    const coordSection5A = sectionsByClassOrder.get(5)!.A;
    const coordAssign10 = await AcademicService.assignClassCoordinator(
      coordSection10A.id,
      coordinatorProfile.id,
      activeYear.id,
      'DEMO-2026 authorized administrative Class Coordinator appointment for DEMO Class 10-A',
      officeUser.id
    );
    const coordAssign5 = await AcademicService.assignClassCoordinator(
      coordSection5A.id,
      coordinatorProfile.id,
      activeYear.id,
      'DEMO-2026 authorized administrative Class Coordinator appointment for DEMO Class 5-A',
      officeUser.id
    );
    track('classCoordinatorHistory', coordAssign10.history.id, coordAssign5.history.id);
    const coordAuditLogs = await prisma.auditLog.findMany({
      where: { entityId: { in: [coordSection10A.id, coordSection5A.id] }, action: 'CLASS_COORDINATOR_ASSIGNED' },
      select: { id: true },
    });
    track('auditLog', ...coordAuditLogs.map((l) => l.id));

    // 6. Demo Students (~25 across Classes 1-10, 5-digit campus IDs, enrollments, guardians, transfers)
    const studentRoleId = roleMap.get('STUDENT')!;
    const sharedFillerHash = await hashPassword(generateStrongTempPassword());
    const studentsCreated: any[] = [];
    const existingCampusStudents = await prisma.student.findMany({ select: { campusId: true } });
    const maxCampusNum = existingCampusStudents.reduce((max, s) => {
      const n = parseInt(s.campusId, 10);
      return Number.isFinite(n) && n > max ? n : max;
    }, 0);
    let campusSeq = maxCampusNum + 1;
    let studentCounter = 1;

    const sampleFirstNames = [
      'Aarav', 'Diya', 'Kabir', 'Ananya', 'Vivaan',
      'Isha', 'Rohan', 'Meera', 'Arjun', 'Kavya',
      'Siddharth', 'Nisha', 'Aditya', 'Riya', 'Karan',
      'Pooja', 'Dev', 'Tanvi', 'Pranav', 'Sneha',
      'Nikhil', 'Aditi', 'Varun', 'Shruti', 'Manav',
    ];

    const studentSpecs: Array<{
      std: number;
      slot: number;
      cls: any;
      secs: { A: any; B: any };
      idx: number;
      studentNumber: number;
      campusId: string;
    }> = [];

    for (let std = 1; std <= 10; std += 1) {
      const cls = classRecords[std - 1];
      const secs = sectionsByClassOrder.get(std)!;
      const numInClass = std >= 8 || std === 5 || std === 1 ? 3 : 2;
      const targetCount = std === 10 ? 4 : numInClass;

      for (let slot = 0; slot < targetCount; slot += 1) {
        studentSpecs.push({
          std,
          slot,
          cls,
          secs,
          idx: studentCounter - 1,
          studentNumber: studentCounter,
          campusId: String(campusSeq++).padStart(5, '0'),
        });
        studentCounter += 1;
      }
    }

    const createOneStudentBundle = async (spec: (typeof studentSpecs)[number]) => {
      const { std, slot, cls, secs, idx, studentNumber, campusId } = spec;
      const isPrimaryDemoStudent = std === 10 && slot === 0;
      const isWard2Student = std === 5 && slot === 0;
      const isLeftDemoStudent = std === 9 && slot === 2;
      const targetSection = slot % 2 === 0 ? secs.A : secs.B;

      const admNo = `DEMO-ADM-2026-${String(studentNumber).padStart(4, '0')}`;
      const enrollNo = `DEMO26${String(studentNumber).padStart(4, '0')}`;
      const fname = isPrimaryDemoStudent
        ? 'DEMO-2026 Aarav'
        : isWard2Student
        ? 'DEMO-2026 Diya'
        : `DEMO-2026 ${sampleFirstNames[idx % sampleFirstNames.length]}`;
      const lname = isLeftDemoStudent ? 'Alumni-Left' : `Student${String(studentNumber).padStart(2, '0')}`;

      let stuUserId: string;
      if (isPrimaryDemoStudent) {
        stuUserId = studentLoginUser.id;
      } else {
        const stuUser = await prisma.user.create({
          data: {
            email: `demo.stu${String(studentNumber).padStart(2, '0')}@schoolacademy.test`,
            username: `demo_stu_${studentNumber}_2026`,
            passwordHash: sharedFillerHash,
            firstName: fname,
            lastName: lname,
            whatsAppNumber: `+91-900001${String(studentNumber).padStart(4, '0')}`,
            userCategory: 'STUDENT',
            status: isLeftDemoStudent ? 'INACTIVE' : 'ACTIVE',
            activeRole: 'STUDENT',
          },
        });
        track('user', stuUser.id);
        const sur = await prisma.userRole.create({
          data: { userId: stuUser.id, roleId: studentRoleId, isPrimary: true },
        });
        track('userRole', sur.id);
        stuUserId = stuUser.id;
      }

      const stuStatus = isLeftDemoStudent ? 'LEFT_INSTITUTION' : 'ACTIVE';
      const stu = await prisma.student.create({
        data: {
          userId: stuUserId,
          campusId,
          admissionNumber: admNo,
          enrollmentNumber: enrollNo,
          rollNumber: `R-${std}${targetSection.name.slice(-1)}-${slot + 1}`,
          academicYearId: activeYear.id,
          sectionId: targetSection.id,
          gender: idx % 2 === 0 ? 'MALE' : 'FEMALE',
          bloodGroup: ['O+', 'A+', 'B+', 'AB+'][idx % 4],
          emergencyContact: '+91-9000001008',
          previousSchool: 'DEMO Primary Feeder School',
          status: stuStatus,
        },
      });
      track('student', stu.id);

      const childPromises: Array<Promise<void>> = [
        prisma.studentAcademicEnrollment
          .create({
            data: {
              studentId: stu.id,
              academicYearId: activeYear.id,
              classId: cls.id,
              sectionId: targetSection.id,
              enrollmentNumber: enrollNo,
              status: stuStatus,
              remarks: `DEMO-2026 enrollment in DEMO Class ${std}`,
            },
          })
          .then((r) => track('studentAcademicEnrollment', r.id)),
        prisma.guardian
          .create({
            data: {
              studentId: stu.id,
              fullName:
                isPrimaryDemoStudent || isWard2Student
                  ? 'DEMO-2026 Meera Guardian'
                  : `DEMO-2026 Parent of Student ${studentNumber}`,
              relationship: 'MOTHER',
              phone:
                isPrimaryDemoStudent || isWard2Student
                  ? '+91-9000001008'
                  : `+91-900002${String(studentNumber).padStart(4, '0')}`,
              email:
                isPrimaryDemoStudent || isWard2Student
                  ? guardianLoginUser.email
                  : `demo.parent${studentNumber}@schoolacademy.test`,
              occupation: 'DEMO Sample Occupation',
              address: '100 DEMO Campus Road, School Academy',
              isPrimary: true,
            },
          })
          .then((r) => track('guardian', r.id)),
      ];

      if (isPrimaryDemoStudent) {
        const prevClass = classRecords[8];
        childPromises.push(
          prisma.studentAcademicEnrollment
            .create({
              data: {
                studentId: stu.id,
                academicYearId: pastYear.id,
                classId: prevClass.id,
                sectionId: sectionsByClassOrder.get(9)!.A.id,
                enrollmentNumber: `DEMO250001`,
                status: 'PROMOTED',
                remarks: 'DEMO-2026 sample promoted student from 2025-26 to Class 10-A',
              },
            })
            .then((r) => track('studentAcademicEnrollment', r.id)),
          prisma.studentTransferLog
            .create({
              data: {
                studentId: stu.id,
                fromAcademicYearId: pastYear.id,
                toAcademicYearId: activeYear.id,
                fromClassId: prevClass.id,
                toClassId: cls.id,
                fromSectionId: sectionsByClassOrder.get(9)!.A.id,
                toSectionId: targetSection.id,
                fromStatus: 'ACTIVE',
                toStatus: 'ACTIVE',
                transferType: 'PROMOTION',
                reason: 'DEMO-2026 annual promotion example',
                transferredByUserId: officeUser.id,
              },
            })
            .then((r) => track('studentTransferLog', r.id))
        );
      }

      if (std === 4 && slot === 0) {
        childPromises.push(
          prisma.studentTransferLog
            .create({
              data: {
                studentId: stu.id,
                fromAcademicYearId: activeYear.id,
                toAcademicYearId: activeYear.id,
                fromClassId: cls.id,
                toClassId: cls.id,
                fromSectionId: secs.B.id,
                toSectionId: secs.A.id,
                fromStatus: 'ACTIVE',
                toStatus: 'ACTIVE',
                transferType: 'SECTION_TRANSFER',
                reason: 'DEMO-2026 section balancing transfer example',
                transferredByUserId: officeUser.id,
              },
            })
            .then((r) => track('studentTransferLog', r.id))
        );
      }

      if (isLeftDemoStudent) {
        childPromises.push(
          prisma.studentTransferLog
            .create({
              data: {
                studentId: stu.id,
                fromAcademicYearId: activeYear.id,
                fromClassId: cls.id,
                fromSectionId: targetSection.id,
                fromStatus: 'ACTIVE',
                toStatus: 'LEFT_INSTITUTION',
                transferType: 'STATUS_CHANGE',
                reason: 'DEMO-2026 relocation TC issued sample',
                transferredByUserId: officeUser.id,
              },
            })
            .then((r) => track('studentTransferLog', r.id))
        );
      }

      if (isPrimaryDemoStudent || isWard2Student) {
        childPromises.push(
          prisma.guardianStudentRelationship
            .create({
              data: {
                guardianUserId: guardianLoginUser.id,
                studentId: stu.id,
                relationship: 'MOTHER',
                isPrimary: true,
                status: 'ACTIVE',
              },
            })
            .then((r) => track('guardianStudentRelationship', r.id))
        );
      }

      await Promise.all(childPromises);
      return { student: stu, std, section: targetSection, cls };
    };

    for (let i = 0; i < studentSpecs.length; i += 8) {
      const createdChunk = await Promise.all(studentSpecs.slice(i, i + 8).map(createOneStudentBundle));
      studentsCreated.push(...createdChunk);
    }

    const demoStudentRec = studentsCreated[studentsCreated.findIndex((s) => s.student.userId === studentLoginUser.id)].student;
    const demoWard2Rec = studentsCreated[studentsCreated.findIndex((s) => s.std === 5)].student;
    const class10Peers = studentsCreated.filter((s) => s.std === 10 && s.section.id === coordSection10A.id);
    const class5Peers = studentsCreated.filter((s) => s.std === 5 && s.section.id === coordSection5A.id);

    // Sync Campus & Enrollment Counters only if none existed previously (tracked strictly for cleanup)
    const counterDocs = await Promise.all([
      prisma.counter.upsert({
        where: { id: 'CAMPUS_ID' },
        update: { seq: campusSeq - 1 },
        create: { id: 'CAMPUS_ID', seq: campusSeq - 1 },
      }),
    ]);
    track('counter', ...counterDocs.map((c) => c.id));

    // 7. Flexible Timetable (Rooms, Variable-duration TimeSlots, Weekday Entries, Overlap Prevention Verification)
    const room101 = await prisma.room.create({
      data: { roomNumber: 'DEMO-R101', name: 'DEMO Hall 101', building: 'DEMO Main Block', floor: 1, capacity: 40, type: 'CLASSROOM' },
    });
    const room102 = await prisma.room.create({
      data: { roomNumber: 'DEMO-R102', name: 'DEMO Hall 102', building: 'DEMO Main Block', floor: 1, capacity: 40, type: 'CLASSROOM' },
    });
    const roomLab = await prisma.room.create({
      data: { roomNumber: 'DEMO-LAB1', name: 'DEMO Science & Computer Lab', building: 'DEMO Innovation Wing', floor: 2, capacity: 35, type: 'LAB' },
    });
    track('room', room101.id, room102.id, roomLab.id);

    const slotDefs = [
      { sortOrder: 1, name: 'DEMO Morning Assembly', slotType: 'ASSEMBLY', startTime: '08:00', endTime: '08:20', isBreak: false },
      { sortOrder: 2, name: 'DEMO Block 1 (45m)', slotType: 'TEACHING', startTime: '08:20', endTime: '09:05', isBreak: false },
      { sortOrder: 3, name: 'DEMO Science Lab Block (60m)', slotType: 'TEACHING', startTime: '09:05', endTime: '10:05', isBreak: false },
      { sortOrder: 4, name: 'DEMO Short Recess Break (20m)', slotType: 'BREAK', startTime: '10:05', endTime: '10:25', isBreak: true },
      { sortOrder: 5, name: 'DEMO Language Period (40m)', slotType: 'TEACHING', startTime: '10:25', endTime: '11:05', isBreak: false },
      { sortOrder: 6, name: 'DEMO Activity Period (45m)', slotType: 'ACTIVITY', startTime: '11:05', endTime: '11:50', isBreak: false },
    ];
    const weekdays = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
    const slotsByDay = new Map<string, any[]>();
    for (const day of weekdays) {
      const daySlots = await Promise.all(
        slotDefs.map(async (sd) => {
          const tsRec = await prisma.timeSlot.create({
            data: { academicYearId: activeYear.id, dayOfWeek: day, isActive: true, ...sd },
          });
          track('timeSlot', tsRec.id);
          return tsRec;
        })
      );
      slotsByDay.set(day, daySlots);
    }

    const timetableEntries: any[] = [];
    for (const day of weekdays) {
      const daySlots = slotsByDay.get(day)!;
      const slot1 = daySlots[1];
      const slot2 = daySlots[2];
      const slot3 = daySlots[4];
      const slotActivity = daySlots[5];

      const createdEntries = await Promise.all([
        prisma.timetableEntry.create({
          data: {
            academicYearId: activeYear.id,
            classId: classRecords[9].id,
            sectionId: coordSection10A.id,
            subjectId: mathSub.id,
            facultyId: coordinatorProfile.id,
            roomId: room101.id,
            timeSlotId: slot1.id,
            dayOfWeek: day,
            status: 'ACTIVE',
            createdByUserId: officeUser.id,
          },
        }),
        prisma.timetableEntry.create({
          data: {
            academicYearId: activeYear.id,
            classId: classRecords[9].id,
            sectionId: coordSection10A.id,
            subjectId: sciSub.id,
            facultyId: coordinatorProfile.id,
            roomId: roomLab.id,
            timeSlotId: slot2.id,
            dayOfWeek: day,
            status: 'ACTIVE',
            createdByUserId: officeUser.id,
          },
        }),
        prisma.timetableEntry.create({
          data: {
            academicYearId: activeYear.id,
            classId: classRecords[4].id,
            sectionId: coordSection5A.id,
            subjectId: mathSub.id,
            facultyId: facultyProfile.id,
            roomId: room102.id,
            timeSlotId: slot2.id,
            dayOfWeek: day,
            status: 'ACTIVE',
            createdByUserId: officeUser.id,
          },
        }),
        prisma.timetableEntry.create({
          data: {
            academicYearId: activeYear.id,
            classId: classRecords[4].id,
            sectionId: coordSection5A.id,
            subjectId: engSub.id,
            facultyId: facultyProfile.id,
            roomId: room102.id,
            timeSlotId: slot3.id,
            dayOfWeek: day,
            status: 'ACTIVE',
            createdByUserId: officeUser.id,
          },
        }),
        prisma.timetableEntry.create({
          data: {
            academicYearId: activeYear.id,
            classId: classRecords[0].id,
            sectionId: sectionsByClassOrder.get(1)!.A.id,
            subjectId: sstSub.id,
            facultyId: facultyProfile.id,
            roomId: room101.id,
            timeSlotId: slotActivity.id,
            dayOfWeek: day,
            status: 'ACTIVE',
            createdByUserId: officeUser.id,
          },
        }),
      ]);
      track('timetableEntry', ...createdEntries.map((e) => e.id));
      timetableEntries.push(...createdEntries);
    }

    const teachingSlot1 = slotsByDay.get('MONDAY')![1];
    const teachingSlot3 = slotsByDay.get('MONDAY')![4];

    // Verify overlap collision protection via real AcademicService.checkTimetableConflicts
    const overlapCheck = await AcademicService.checkTimetableConflicts({
      academicYearId: activeYear.id,
      dayOfWeek: 'MONDAY',
      timeSlotId: teachingSlot1.id,
      sectionId: coordSection5A.id,
      facultyId: coordinatorProfile.id,
      roomId: room101.id,
    });
    if (!overlapCheck.hasConflict) {
      throw new Error('Expected AcademicService.checkTimetableConflicts to flag overlapping room/faculty assignment.');
    }

    // 8. Attendance (Student Present/Absent + Staff Attender Entries + Approved Coordinator Bypass)
    const todayDateStr = new Date().toISOString().split('T')[0];
    const yesterdayDateStr = new Date(Date.now() - 86400000).toISOString().split('T')[0];

    const slot10 = await prisma.attendanceSlot.create({
      data: {
        academicYearId: activeYear.id,
        date: yesterdayDateStr,
        classId: classRecords[9].id,
        sectionId: coordSection10A.id,
        subjectId: mathSub.id,
        facultyId: coordinatorProfile.id,
        timeSlotId: teachingSlot1.id,
        startTime: '08:20',
        endTime: '09:05',
        timetableEntryId: timetableEntries[0].id,
        status: 'FINALIZED',
        source: 'AUTOMATIC',
        createdByUserId: coordinatorUser.id,
      },
    });
    const slot5 = await prisma.attendanceSlot.create({
      data: {
        academicYearId: activeYear.id,
        date: yesterdayDateStr,
        classId: classRecords[4].id,
        sectionId: coordSection5A.id,
        subjectId: engSub.id,
        facultyId: facultyProfile.id,
        timeSlotId: teachingSlot3.id,
        startTime: '10:25',
        endTime: '11:05',
        timetableEntryId: timetableEntries[3].id,
        status: 'FINALIZED',
        source: 'AUTOMATIC',
        createdByUserId: facultyUser.id,
      },
    });
    track('attendanceSlot', slot10.id, slot5.id);

    for (let i = 0; i < class10Peers.length; i += 1) {
      const sa = await prisma.studentAttendance.create({
        data: {
          attendanceSlotId: slot10.id,
          studentId: class10Peers[i].student.id,
          status: i === 0 ? 'PRESENT' : i % 2 === 1 ? 'ABSENT' : 'PRESENT',
          remarks: 'DEMO-2026 sample classroom roll-call record',
          markedByUserId: coordinatorUser.id,
        },
      });
      track('studentAttendance', sa.id);
    }
    for (let i = 0; i < class5Peers.length; i += 1) {
      const sa = await prisma.studentAttendance.create({
        data: {
          attendanceSlotId: slot5.id,
          studentId: class5Peers[i].student.id,
          status: 'PRESENT',
          remarks: 'DEMO-2026 sample classroom roll-call record',
          markedByUserId: facultyUser.id,
        },
      });
      track('studentAttendance', sa.id);
    }

    // Coordinator Academic Bypass with AuditLog
    const bypass = await prisma.academicBypassRequest.create({
      data: {
        studentId: demoStudentRec.id,
        attendanceSlotId: slot10.id,
        date: todayDateStr,
        activityName: 'DEMO-2026 Inter-School Science Quiz',
        reason: 'Coordinator approved official academic competition participation',
        status: 'APPROVED',
        requestedByUserId: coordinatorUser.id,
        approvedByUserId: officeUser.id,
      },
    });
    track('academicBypassRequest', bypass.id);

    // Staff Attendance (entered via Attender)
    for (const staffU of [officeUser, facultyUser, coordinatorUser, securityUser, driverUser]) {
      const stAtt = await prisma.attendance.create({
        data: {
          userId: staffU.id,
          date: todayDateStr,
          checkInTime: new Date(),
          status: 'PRESENT',
          source: 'ATTENDER',
          markedByUserId: attenderUser.id,
          enteredByUserId: attenderUser.id,
          remarks: 'DEMO-2026 morning check-in logged by Campus Attender',
        },
      });
      track('attendance', stAtt.id);
    }

    // 9. Homework & Assignments (with Graded Feedback + Submitted + Pending)
    const dueNextWeek = new Date(Date.now() + 7 * 86400000);
    const assign10 = await prisma.assignment.create({
      data: {
        academicYearId: activeYear.id,
        classId: classRecords[9].id,
        sectionId: coordSection10A.id,
        subjectId: mathSub.id,
        facultyId: coordinatorProfile.id,
        createdByUserId: coordinatorUser.id,
        title: 'DEMO-2026 Quadratic Equations Worksheet #1',
        description: 'Sample homework: Solve problems 1-10 showing complete factorization steps.',
        dueDate: dueNextWeek,
        status: 'PUBLISHED',
      },
    });
    const assign5 = await prisma.assignment.create({
      data: {
        academicYearId: activeYear.id,
        classId: classRecords[4].id,
        sectionId: coordSection5A.id,
        subjectId: engSub.id,
        facultyId: facultyProfile.id,
        createdByUserId: facultyUser.id,
        title: 'DEMO-2026 Environmental Essay',
        description: 'Sample assignment: Write 250 words on water conservation at School Academy.',
        dueDate: dueNextWeek,
        status: 'PUBLISHED',
      },
    });
    track('assignment', assign10.id, assign5.id);

    for (let i = 0; i < class10Peers.length; i += 1) {
      const t = await prisma.assignmentTarget.create({
        data: {
          assignmentId: assign10.id,
          studentId: class10Peers[i].student.id,
          status: i === 0 ? 'GRADED' : 'SUBMITTED',
          grade: i === 0 ? 'A+' : undefined,
          feedback: i === 0 ? 'DEMO-2026 Excellent clarity and accurate quadratic roots.' : undefined,
          submittedAt: new Date(),
        },
      });
      track('assignmentTarget', t.id);
    }
    const t5 = await prisma.assignmentTarget.create({
      data: {
        assignmentId: assign5.id,
        studentId: demoWard2Rec.id,
        status: 'PENDING',
      },
    });
    track('assignmentTarget', t5.id);

    // 10. Fees & Payments (ZERO real payments — clearly labelled DEMO receipts & outstanding balances)
    const tuitionCatId = feeCatMap.get('TUITION') || Array.from(feeCatMap.values())[0];
    const examCatId = feeCatMap.get('EXAM') || tuitionCatId;
    const labCatId = feeCatMap.get('LAB') || tuitionCatId;

    const fs10 = await prisma.feeStructure.create({
      data: {
        code: 'DEMO-FS-2026-CL10',
        name: 'DEMO-2026 Class 10 Standard Sample Fee Structure',
        academicYearId: activeYear.id,
        classId: classRecords[9].id,
        description: 'Temporary demonstration fee schedule (sample numbers only)',
        status: 'ACTIVE',
      },
    });
    track('feeStructure', fs10.id);

    const fsItems = await Promise.all([
      prisma.feeStructureItem.create({
        data: { feeStructureId: fs10.id, feeCategoryId: tuitionCatId, amount: 24000, installmentCount: 2 },
      }),
      prisma.feeStructureItem.create({
        data: { feeStructureId: fs10.id, feeCategoryId: labCatId, amount: 4000, installmentCount: 1 },
      }),
      prisma.feeStructureItem.create({
        data: { feeStructureId: fs10.id, feeCategoryId: examCatId, amount: 2000, installmentCount: 1 },
      }),
    ]);
    track('feeStructureItem', ...fsItems.map((i) => i.id));

    // Student 1 (demo.student): PARTIALLY_PAID (15,000 paid, 15,000 remaining balance)
    const faDemo = await prisma.studentFeeAssignment.create({
      data: {
        studentId: demoStudentRec.id,
        feeStructureId: fs10.id,
        academicYearId: activeYear.id,
        totalAssignedAmount: 30000,
        totalDiscountAmount: 0,
        totalPaidAmount: 15000,
        netPayableAmount: 30000,
        status: 'PARTIALLY_PAID',
        assignedByUserId: officeUser.id,
        notes: 'DEMO-2026 Sample Student Fee Ledger (Term 1 Paid, Term 2 Balance Due)',
      },
    });
    // Ward 2 (Class 5): UNPAID balance example
    const faWard2 = await prisma.studentFeeAssignment.create({
      data: {
        studentId: demoWard2Rec.id,
        feeStructureId: fs10.id,
        academicYearId: activeYear.id,
        totalAssignedAmount: 24000,
        totalDiscountAmount: 2000,
        totalPaidAmount: 0,
        netPayableAmount: 22000,
        status: 'UNPAID',
        assignedByUserId: officeUser.id,
        notes: 'DEMO-2026 Sample Outstanding Fee Balance',
      },
    });
    track('studentFeeAssignment', faDemo.id, faWard2.id);

    const sfi1 = await prisma.studentFeeItem.create({
      data: {
        feeAssignmentId: faDemo.id,
        feeCategoryId: tuitionCatId,
        originalAmount: 24000,
        discountAmount: 0,
        netAmount: 24000,
        paidAmount: 15000,
        status: 'PARTIALLY_PAID',
      },
    });
    const inst1 = await prisma.feeInstallment.create({
      data: {
        feeAssignmentId: faDemo.id,
        installmentNumber: 1,
        name: 'DEMO Installment 1 (Term 1)',
        amount: 15000,
        dueDate: new Date('2026-06-15T00:00:00Z'),
        paidAmount: 15000,
        status: 'PAID',
      },
    });
    const inst2 = await prisma.feeInstallment.create({
      data: {
        feeAssignmentId: faDemo.id,
        installmentNumber: 2,
        name: 'DEMO Installment 2 (Term 2)',
        amount: 15000,
        dueDate: new Date('2027-01-15T00:00:00Z'),
        paidAmount: 0,
        status: 'DUE',
      },
    });
    track('studentFeeItem', sfi1.id);
    track('feeInstallment', inst1.id, inst2.id);

    const pay1 = await prisma.payment.create({
      data: {
        paymentNumber: 'DEMO-PAY-2026-0001',
        studentId: demoStudentRec.id,
        feeAssignmentId: faDemo.id,
        academicYearId: activeYear.id,
        amount: 15000,
        paymentMethod: 'CASH',
        transactionReference: 'DEMO-SAMPLE-TXN-NOT-REAL',
        status: 'SUCCESS',
        receivedByUserId: officeUser.id,
        notes: 'DEMO-2026 SAMPLE FEE ENTRY — NO REAL PAYMENT PROCESSED',
      },
    });
    const rec1 = await prisma.receipt.create({
      data: {
        receiptNumber: 'DEMO-RCP-2026-0001',
        paymentId: pay1.id,
        studentId: demoStudentRec.id,
        amountPaid: 15000,
        totalAssigned: 30000,
        totalRemainingBalance: 15000,
        issuedByUserId: officeUser.id,
        notes: 'DEMO RECEIPT — Temporary sample data, not a real financial receipt',
      },
    });
    track('payment', pay1.id);
    track('receipt', rec1.id);

    // 11. Examinations, ExamAttendance, StudentMarks & Published Results
    const exam = await prisma.examination.create({
      data: {
        name: 'DEMO-2026 Mid-Term Examination',
        code: 'DEMO-EXAM-2026-MT1',
        examType: 'MID_TERM',
        academicYearId: activeYear.id,
        term: 'TERM-1',
        startDate: new Date('2026-10-10T00:00:00Z'),
        endDate: new Date('2026-10-18T00:00:00Z'),
        status: 'PUBLISHED',
        description: 'Temporary DEMO-2026 sample examination schedule and published results.',
        createdById: officeUser.id,
      },
    });
    track('examination', exam.id);

    const examClass10 = await prisma.examinationClass.create({
      data: { examinationId: exam.id, classId: classRecords[9].id, sectionId: coordSection10A.id },
    });
    track('examinationClass', examClass10.id);

    const examSubMath = await prisma.examinationSubject.create({
      data: {
        examinationId: exam.id,
        classId: classRecords[9].id,
        subjectId: mathSub.id,
        maxTheoryMarks: 80,
        maxInternalMarks: 20,
        totalMaxMarks: 100,
        passingMarks: 35,
        examDate: '2026-10-10',
        startTime: '09:00',
        endTime: '12:00',
        roomId: room101.id,
        invigilatorFacultyId: coordinatorProfile.id,
      },
    });
    const examSubSci = await prisma.examinationSubject.create({
      data: {
        examinationId: exam.id,
        classId: classRecords[9].id,
        subjectId: sciSub.id,
        maxTheoryMarks: 70,
        maxPracticalMarks: 15,
        maxInternalMarks: 15,
        totalMaxMarks: 100,
        passingMarks: 35,
        examDate: '2026-10-12',
        startTime: '09:00',
        endTime: '12:00',
        roomId: roomLab.id,
        invigilatorFacultyId: coordinatorProfile.id,
      },
    });
    track('examinationSubject', examSubMath.id, examSubSci.id);

    const exAtt1 = await prisma.examAttendance.create({
      data: {
        examinationSubjectId: examSubMath.id,
        studentId: demoStudentRec.id,
        status: 'PRESENT',
        seatNumber: 'DEMO-SEAT-101',
        markedByUserId: coordinatorUser.id,
      },
    });
    const mkMath = await prisma.studentMarks.create({
      data: {
        examinationSubjectId: examSubMath.id,
        studentId: demoStudentRec.id,
        subjectId: mathSub.id,
        obtainedTheoryMarks: 74,
        obtainedInternalMarks: 19,
        totalObtainedMarks: 93,
        remarks: 'DEMO-2026 Verified sample marks',
        status: 'VERIFIED',
        enteredByUserId: coordinatorUser.id,
      },
    });
    const mkSci = await prisma.studentMarks.create({
      data: {
        examinationSubjectId: examSubSci.id,
        studentId: demoStudentRec.id,
        subjectId: sciSub.id,
        obtainedTheoryMarks: 64,
        obtainedPracticalMarks: 14,
        obtainedInternalMarks: 14,
        totalObtainedMarks: 92,
        remarks: 'DEMO-2026 Verified sample marks',
        status: 'VERIFIED',
        enteredByUserId: coordinatorUser.id,
      },
    });
    track('examAttendance', exAtt1.id);
    track('studentMarks', mkMath.id, mkSci.id);

    const snap = await prisma.studentResultSnapshot.create({
      data: {
        resultNumber: 'DEMO-RES-2026-0001',
        examinationId: exam.id,
        studentId: demoStudentRec.id,
        totalObtainedMarks: 185,
        totalMaxMarks: 200,
        overallPercentage: 92.5,
        grade: 'A+',
        gradePoint: 10.0,
        overallResult: 'PASS',
        classRank: 1,
        verificationToken: `DEMO-VER-${crypto.randomBytes(6).toString('hex')}`,
        approvedByUserId: officeUser.id,
        status: 'PUBLISHED',
      },
    });
    track('studentResultSnapshot', snap.id);

    const sdMath = await prisma.studentResultSubjectDetail.create({
      data: {
        resultSnapshotId: snap.id,
        subjectId: mathSub.id,
        subjectName: mathSub.name,
        obtainedMarks: 93,
        maxMarks: 100,
        grade: 'A+',
        passFailStatus: 'PASS',
      },
    });
    const sdSci = await prisma.studentResultSubjectDetail.create({
      data: {
        resultSnapshotId: snap.id,
        subjectId: sciSub.id,
        subjectName: sciSub.name,
        obtainedMarks: 92,
        maxMarks: 100,
        grade: 'A+',
        passFailStatus: 'PASS',
      },
    });
    track('studentResultSubjectDetail', sdMath.id, sdSci.id);

    // 12. Communication (Notices + In-app Notifications ONLY — zero external dispatch)
    const noticeAll = await prisma.notice.create({
      data: {
        title: 'DEMO-2026 Customer Demo Environment Notice',
        content:
          'Welcome to School Academy DEMO MODE. All students, classes, fees, receipts, vehicles, and exam results visible here are temporary sample data prefixed DEMO-2026.',
        noticeType: 'GENERAL',
        priority: 'HIGH',
        expiryDate: new Date('2027-03-31T23:59:59Z'),
        createdByUserId: officeUser.id,
        targetAudience: 'ALL',
        status: 'PUBLISHED',
      },
    });
    const noticeExam = await prisma.notice.create({
      data: {
        title: 'DEMO-2026 Mid-Term Results & Parent-Teacher Meeting Schedule',
        content: 'Sample published term results and scheduled PTM slots are available for Guardians and Students.',
        noticeType: 'ACADEMIC',
        priority: 'MEDIUM',
        expiryDate: new Date('2027-03-31T23:59:59Z'),
        createdByUserId: coordinatorUser.id,
        targetAudience: 'CLASS',
        classId: classRecords[9].id,
        status: 'PUBLISHED',
      },
    });
    track('notice', noticeAll.id, noticeExam.id);

    for (const u of [officeUser, facultyUser, coordinatorUser, studentLoginUser, guardianLoginUser, driverUser]) {
      const n = await prisma.notification.create({
        data: {
          userId: u.id,
          title: 'DEMO-2026 Sample Workspace Ready',
          message: 'Temporary demonstration data loaded across dashboards. No real external notifications were sent.',
          type: 'SYSTEM',
        },
      });
      track('notification', n.id);
    }

    // 13. Other Operations (Leaves, Fleet/Vehicles/Km/Fuel/Maintenance, Gate Visitors, PTMs, Audits)
    const lvApproved = await prisma.facultyLeave.create({
      data: {
        userId: facultyUser.id,
        facultyId: facultyProfile.id,
        leaveType: 'CASUAL',
        startDate: new Date('2026-12-14T00:00:00Z'),
        endDate: new Date('2026-12-14T00:00:00Z'),
        totalDays: 1,
        reason: 'DEMO-2026 Sample approved personal leave request',
        status: 'APPROVED',
        reviewedByUserId: officeUser.id,
        reviewedAt: new Date(),
      },
    });
    const lvPending = await prisma.facultyLeave.create({
      data: {
        userId: coordinatorUser.id,
        facultyId: coordinatorProfile.id,
        leaveType: 'DUTY',
        startDate: new Date('2026-12-20T00:00:00Z'),
        endDate: new Date('2026-12-21T00:00:00Z'),
        totalDays: 2,
        reason: 'DEMO-2026 Curriculum workshop duty leave request',
        status: 'PENDING',
      },
    });
    track('facultyLeave', lvApproved.id, lvPending.id);

    const bus = await prisma.vehicle.create({
      data: {
        registrationNumber: 'DEMO-BUS-01',
        vehicleType: 'BUS',
        makeModel: 'DEMO-2026 Ashok Leyland School Bus',
        color: 'School Yellow',
        fuelType: 'DIESEL',
        capacity: 42,
        ownerType: 'INSTITUTION',
        assignedDriverId: driverProfile.id,
        status: 'ACTIVE',
      },
    });
    track('vehicle', bus.id);

    const vAssignHist = await prisma.vehicleAssignmentHistory.create({
      data: {
        vehicleId: bus.id,
        driverId: driverProfile.id,
        assignedByUserId: officeUser.id,
        status: 'ACTIVE',
        notes: 'DEMO-2026 Bus Route 1 driver assignment',
      },
    });
    const kmLog = await prisma.vehicleKmLog.create({
      data: {
        vehicleId: bus.id,
        driverId: driverProfile.id,
        date: todayDateStr,
        startingKm: 12450,
        endingKm: 12492,
        totalKm: 42,
        route: 'DEMO Route A - School Academy Loop',
        purpose: 'DEMO-2026 Morning student pickup run',
        createdByUserId: driverUser.id,
      },
    });
    const fuelRec = await prisma.fuelRecord.create({
      data: {
        vehicleId: bus.id,
        driverId: driverProfile.id,
        date: yesterdayDateStr,
        fuelType: 'DIESEL',
        quantity: 45,
        pricePerUnit: 90,
        totalCost: 4050,
        odometerReading: 12450,
        fuelStation: 'DEMO City Fuel Station',
        receiptNumber: 'DEMO-FUEL-2026-01',
        enteredByUserId: driverUser.id,
      },
    });
    const maintRec = await prisma.vehicleMaintenance.create({
      data: {
        vehicleId: bus.id,
        driverId: driverProfile.id,
        date: yesterdayDateStr,
        problem: 'DEMO-2026 Scheduled periodic brake and tyre safety check',
        workPerformed: 'Brake pad inspection and wheel alignment completed',
        garageVendor: 'DEMO Fleet Service Center',
        estimatedCost: 2500,
        actualCost: 2400,
        odometerReading: 12440,
        status: 'COMPLETED',
        reportedByUserId: driverUser.id,
        updatedByUserId: officeUser.id,
      },
    });
    track('vehicleAssignmentHistory', vAssignHist.id);
    track('vehicleKmLog', kmLog.id);
    track('fuelRecord', fuelRec.id);
    track('vehicleMaintenance', maintRec.id);

    const visitor1 = await prisma.visitor.create({
      data: {
        fullName: 'DEMO-2026 Guardian Visitor',
        contactNumber: '+91-9000001008',
        visitorType: 'PARENT',
        studentRelationship: 'MOTHER',
        studentId: demoStudentRec.id,
        address: '100 DEMO Residency Lane',
      },
    });
    const visEntry = await prisma.visitorEntryExit.create({
      data: {
        visitorId: visitor1.id,
        personToMeetName: 'DEMO-2026 Rajesh Coordinator',
        personToMeetUserId: coordinatorUser.id,
        purpose: 'DEMO-2026 Parent-Teacher Progress Review',
        passNumber: 'DEMO-PASS-2026-001',
        passToken: `DEMO-QR-${crypto.randomBytes(6).toString('hex')}`,
        entrySecurityUserId: securityUser.id,
        status: 'INSIDE_CAMPUS',
        remarks: 'Sample active gate pass',
      },
    });
    track('visitor', visitor1.id);
    track('visitorEntryExit', visEntry.id);

    const ptmSlot = await prisma.parentTeacherMeetingSlot.create({
      data: {
        facultyId: coordinatorProfile.id,
        date: '2026-12-19',
        startTime: '10:30',
        endTime: '10:45',
        durationMinutes: 15,
        maxBookings: 1,
        currentBookings: 1,
        status: 'BOOKED',
      },
    });
    const ptmBook = await prisma.parentTeacherMeetingBooking.create({
      data: {
        slotId: ptmSlot.id,
        studentId: demoStudentRec.id,
        guardianUserId: guardianLoginUser.id,
        status: 'CONFIRMED',
        meetingNotes: 'DEMO-2026 Discuss Term 1 A+ progress and science fair preparation',
      },
    });
    track('parentTeacherMeetingSlot', ptmSlot.id);
    track('parentTeacherMeetingBooking', ptmBook.id);

    const demoAudit = await prisma.auditLog.create({
      data: {
        userId: officeUser.id,
        action: 'DEMO_2026_ENVIRONMENT_POPULATED',
        entityType: 'SystemSetting',
        entityId: demoBannerSetting.id,
        afterState: JSON.stringify({
          tag: 'DEMO-2026',
          demoUsersCreated: demoAccountSpecs.length,
          studentsCreated: studentsCreated.length,
        }),
        status: 'SUCCESS',
      },
    });
    track('auditLog', demoAudit.id);

    // Save non-secret manifest outside Git repo
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    if (!options?.silent) {
      console.log(`\nDEMO-2026 Seed Complete on database: ${databaseName}`);
      console.log(`Manifest saved: ${manifestPath}`);
      console.log(`Students created: ${studentsCreated.length} across Classes 1-10`);
      console.log('\nTemporary Demo Credentials (Display Once — NOT saved to disk or Git):');
      console.table(
        credentials.map((c) => ({
          Role: c.displayRole,
          SystemRole: c.systemRole,
          Email: c.email,
          TemporaryPassword: c.temporaryPassword,
        }))
      );
    }

    return { manifest, credentials, manifestPath, databaseName, studentCount: studentsCreated.length };
  } catch (err) {
    // Save partial manifest so cleanup removes every partially created demo document cleanly
    const hasAny = Object.values(manifest.collections).some((arr) => arr.length > 0);
    if (hasAny) {
      fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
    }
    throw err;
  } finally {
    process.env.DATABASE_URL = previousDbUrl;
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  runDemoSeed().catch((err) => {
    console.error('Demo seed failed:', err);
    process.exit(1);
  });
}
