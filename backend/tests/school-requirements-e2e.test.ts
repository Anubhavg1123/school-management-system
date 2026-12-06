import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import fs from 'fs';
import path from 'path';
import { createApp } from '../src/app';
import { prisma } from '../src/prisma';
import { generateAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';
import { AcademicService } from '../src/services/academic.service';

const app = createApp();

describe('School Management System — Complete End-to-End Business Requirements', () => {
  const ts = Date.now();
  let adminUser: any;
  let adminToken: string;

  let facultyUser1: any;
  let faculty1: any;
  let facultyToken1: string;

  let facultyUser2: any;
  let faculty2: any;
  let facultyToken2: string;

  let year26: any;
  let year27: any;
  let class5: any;
  let class6: any;
  let section5A: any;
  let section5B: any;
  let section6A: any;
  let subjectMath: any;
  let subjectSci: any;
  let room101: any;

  let slotMorning: any;
  let slotBreak: any;
  let slotLate: any;

  let student1: any;
  let student2: any;
  let guardian1: any;
  let docRecord: any;
  let tempDocPath: string;

  beforeAll(async () => {
    const pwHash = await hashPassword('SchoolTest@2026!');

    const ensureRole = async (name: string, displayName: string) => {
      let role = await prisma.role.findUnique({ where: { name } });
      if (!role) {
        role = await prisma.role.create({ data: { name, displayName } });
      }
      return role;
    };

    const superAdminRole = await ensureRole('SUPER_ADMIN', 'Principal / Super Admin');
    const facultyRole = await ensureRole('FACULTY', 'Teacher / Faculty');
    await ensureRole('OFFICE_ADMIN', 'Office Administration');
    await ensureRole('STUDENT', 'Student');
    await ensureRole('PARENT', 'Parent / Guardian');

    adminUser = await prisma.user.create({
      data: {
        email: `e2e.principal.${ts}@school.edu`,
        username: `e2e_principal_${ts}`,
        passwordHash: pwHash,
        firstName: 'E2E',
        lastName: 'Principal',
        activeRole: 'SUPER_ADMIN',
        status: 'ACTIVE',
      },
    });
    await prisma.userRole.create({
      data: { userId: adminUser.id, roleId: superAdminRole.id, isPrimary: true },
    });
    adminToken = generateAccessToken({ userId: adminUser.id, activeRole: 'SUPER_ADMIN' });

    facultyUser1 = await prisma.user.create({
      data: {
        email: `e2e.teacher1.${ts}@school.edu`,
        username: `e2e_teacher1_${ts}`,
        passwordHash: pwHash,
        firstName: 'Anita',
        lastName: 'Sharma',
        activeRole: 'FACULTY',
        status: 'ACTIVE',
        userCategory: 'TEACHING_STAFF',
      },
    });
    await prisma.userRole.create({
      data: { userId: facultyUser1.id, roleId: facultyRole.id, isPrimary: true },
    });
    faculty1 = await prisma.faculty.create({
      data: {
        userId: facultyUser1.id,
        employeeCode: `EMP-E2E1-${ts}`,
        designation: 'Senior Mathematics Teacher',
        status: 'ACTIVE',
      },
    });
    facultyToken1 = generateAccessToken({ userId: facultyUser1.id, activeRole: 'FACULTY' });

    facultyUser2 = await prisma.user.create({
      data: {
        email: `e2e.teacher2.${ts}@school.edu`,
        username: `e2e_teacher2_${ts}`,
        passwordHash: pwHash,
        firstName: 'Rahul',
        lastName: 'Verma',
        activeRole: 'FACULTY',
        status: 'ACTIVE',
        userCategory: 'TEACHING_STAFF',
      },
    });
    await prisma.userRole.create({
      data: { userId: facultyUser2.id, roleId: facultyRole.id, isPrimary: true },
    });
    faculty2 = await prisma.faculty.create({
      data: {
        userId: facultyUser2.id,
        employeeCode: `EMP-E2E2-${ts}`,
        designation: 'Science Teacher',
        status: 'ACTIVE',
      },
    });
    facultyToken2 = generateAccessToken({ userId: facultyUser2.id, activeRole: 'FACULTY' });

    const uploadsDir = path.resolve(__dirname, '../uploads');
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
    tempDocPath = path.join(uploadsDir, `e2e-birth-cert-${ts}.txt`);
    fs.writeFileSync(tempDocPath, `Verified School Admission Document ${ts}`, 'utf8');
  });

  afterAll(async () => {
    if (tempDocPath && fs.existsSync(tempDocPath)) {
      try {
        fs.unlinkSync(tempDocPath);
      } catch {
        // Ignore cleanup errors
      }
    }
  });

  it('1. Blocks forbidden self-registration roles (HOD/SUPER_ADMIN/CLASS_COORDINATOR) and enforces APPROVED_PENDING_ROLE login gate', async () => {
    for (const forbidden of ['HOD', 'SUPER_ADMIN', 'CLASS_COORDINATOR']) {
      const blockedRes = await request(app)
        .post('/api/auth/register')
        .send({
          email: `bad.${forbidden.toLowerCase()}.${ts}@school.edu`,
          username: `bad_${forbidden.toLowerCase()}_${ts}`,
          password: 'ValidPassword123!',
          firstName: 'Blocked',
          lastName: 'Applicant',
          whatsAppNumber: '+919876543210',
          requestedRole: forbidden,
        });
      expect(blockedRes.status).toBe(400);
      expect(blockedRes.body.error.code).toBe('UNAUTHORIZED_ROLE_REQUEST');
    }

    const applicantEmail = `pending.role.${ts}@school.edu`;
    const applicantPassword = 'PendingRole@2026!';
    const regRes = await request(app)
      .post('/api/auth/register')
      .send({
        email: applicantEmail,
        username: `pending_role_${ts}`,
        password: applicantPassword,
        firstName: 'Kavita',
        lastName: 'Joshi',
        whatsAppNumber: '+919800112233',
        userCategory: 'TEACHING_STAFF',
      });
    expect(regRes.status).toBe(201);
    const registrationId = regRes.body.data.registrationId;

    // Approve WITHOUT operational role -> APPROVED_PENDING_ROLE
    const deferRes = await request(app)
      .post(`/api/registrations/${registrationId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reviewerNotes: 'Approved identity, deferring role allocation.' });
    expect(deferRes.status).toBe(200);
    expect(deferRes.body.data.status).toBe('APPROVED_PENDING_ROLE');
    const applicantUserId = deferRes.body.data.userId;
    expect(applicantUserId).toBeDefined();

    // Verify user CANNOT log in until an administrator assigns a concrete operational role
    const blockedLoginRes = await request(app)
      .post('/api/auth/login')
      .send({ identifier: applicantEmail, password: applicantPassword });
    expect(blockedLoginRes.status).toBe(403);

    // Assign operational role FACULTY via Super Admin
    const assignRes = await request(app)
      .post(`/api/users/${applicantUserId}/roles`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        roles: [{ roleName: 'FACULTY', isPrimary: true }],
        reason: 'Assigned as primary school teacher',
      });
    expect(assignRes.status).toBe(200);

    // Verify user CAN now log in successfully
    const okLoginRes = await request(app)
      .post('/api/auth/login')
      .send({ identifier: applicantEmail, password: applicantPassword });
    expect(okLoginRes.status).toBe(200);
    expect(okLoginRes.body.data.tokens.accessToken).toBeDefined();
    expect(okLoginRes.body.data.user.activeRole).toBe('FACULTY');
  }, 150000);

  it('2. Requires academic year enrollment prefix and supports 3/4-digit sequence configuration', async () => {
    const missingPrefixRes = await request(app)
      .post('/api/academic/years')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `NoPrefix-${ts}`,
        startDate: '2026-04-01',
        endDate: '2027-03-31',
      });
    expect(missingPrefixRes.status).toBe(422);

    const blankPrefixRes = await request(app)
      .post('/api/academic/years')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `BlankPrefix-${ts}`,
        startDate: '2026-04-01',
        endDate: '2027-03-31',
        enrollmentPrefix: '   ',
      });
    expect(blankPrefixRes.status).toBe(400);
    expect(blankPrefixRes.body.error.code).toBe('ENROLLMENT_PREFIX_REQUIRED');

    const y26Res = await request(app)
      .post('/api/academic/years')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `AY-2026-27-${ts}`,
        startDate: '2026-04-01',
        endDate: '2027-03-31',
        enrollmentPrefix: '26',
        enrollmentSeqLength: 4,
        isCurrent: false,
      });
    expect(y26Res.status).toBe(201);
    year26 = y26Res.body.data;
    expect(year26.enrollmentPrefix).toBe('26');
    expect(year26.enrollmentSeqLength).toBe(4);

    const y27Res = await request(app)
      .post('/api/academic/years')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `AY-2027-28-${ts}`,
        startDate: '2027-04-01',
        endDate: '2028-03-31',
        enrollmentPrefix: '27',
        enrollmentSeqLength: 3,
        isCurrent: false,
      });
    expect(y27Res.status).toBe(201);
    year27 = y27Res.body.data;
    expect(year27.enrollmentPrefix).toBe('27');
    expect(year27.enrollmentSeqLength).toBe(3);
  }, 150000);

  it('3. Enforces School-Only Classes 1-10, rejects Class 11/12/B.Tech/Semesters, prevents duplicates, and supports manual section + edit/status lifecycle', async () => {
    for (const invalidItem of [
      { name: 'Class 11', order: 11 },
      { name: 'Class 12', order: 12 },
      { name: 'B.Tech CSE', order: 5 },
      { name: 'Diploma Mechanical', order: 5 },
      { name: 'Semester 1', order: 5 },
    ]) {
      const badClass = await request(app)
        .post('/api/academic/classes')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: invalidItem.name,
          code: `BAD-${ts}`,
          order: invalidItem.order,
          academicYearId: year26.id,
        });
      expect([400, 422]).toContain(badClass.status);
    }

    const cls5Res = await request(app)
      .post('/api/academic/classes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Class 5',
        code: `CLS-5-${ts}`,
        order: 5,
        capacity: 40,
        educationLevel: 'PRIMARY',
        academicYearId: year26.id,
      });
    expect(cls5Res.status).toBe(201);
    class5 = cls5Res.body.data;

    // Duplicate prevention in same academic year
    const dupCls5Res = await request(app)
      .post('/api/academic/classes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Class 5',
        code: `CLS-5-DUP-${ts}`,
        order: 5,
        academicYearId: year26.id,
      });
    expect(dupCls5Res.status).toBe(409);

    // Edit class capacity
    const editClsRes = await request(app)
      .put(`/api/academic/classes/${class5.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ capacity: 45 });
    expect(editClsRes.status).toBe(200);
    expect(editClsRes.body.data.capacity).toBe(45);

    // Deactivate & ensure creating section inside deactivated class is blocked, then reactivate
    const deactClsRes = await request(app)
      .patch(`/api/academic/classes/${class5.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deactClsRes.status).toBe(200);
    expect(deactClsRes.body.data.isActive).toBe(false);

    const blockedSecRes = await request(app)
      .post('/api/academic/sections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ classId: class5.id, name: 'A', capacity: 35 });
    expect(blockedSecRes.status).toBe(400);

    const reactClsRes = await request(app)
      .patch(`/api/academic/classes/${class5.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true });
    expect(reactClsRes.status).toBe(200);

    // Manual section creation (no auto A/B/C) + duplicate rejection + edit/status
    const secARes = await request(app)
      .post('/api/academic/sections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ classId: class5.id, name: 'A', capacity: 35 });
    expect(secARes.status).toBe(201);
    section5A = secARes.body.data;

    const dupSecRes = await request(app)
      .post('/api/academic/sections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ classId: class5.id, name: 'A', capacity: 35 });
    expect(dupSecRes.status).toBe(409);

    const secBRes = await request(app)
      .post('/api/academic/sections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ classId: class5.id, name: 'B', capacity: 30 });
    expect(secBRes.status).toBe(201);
    section5B = secBRes.body.data;

    const editSecRes = await request(app)
      .put(`/api/academic/sections/${section5B.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ capacity: 38 });
    expect(editSecRes.status).toBe(200);
    expect(editSecRes.body.data.capacity).toBe(38);

    const deactSecRes = await request(app)
      .patch(`/api/academic/sections/${section5B.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deactSecRes.status).toBe(200);
    await request(app)
      .patch(`/api/academic/sections/${section5B.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true });

    // Create Class 6 & Section 6-A in AY 2027-28 for promotion test
    const cls6Res = await request(app)
      .post('/api/academic/classes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Class 6',
        code: `CLS-6-${ts}`,
        order: 6,
        capacity: 40,
        educationLevel: 'MIDDLE',
        academicYearId: year27.id,
      });
    expect(cls6Res.status).toBe(201);
    class6 = cls6Res.body.data;

    const sec6ARes = await request(app)
      .post('/api/academic/sections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ classId: class6.id, name: 'A', capacity: 40 });
    expect(sec6ARes.status).toBe(201);
    section6A = sec6ARes.body.data;

    // Assign Faculty 1 as active Class Coordinator for Section 5-A
    await AcademicService.assignClassCoordinator(
      section5A.id,
      faculty1.id,
      year26.id,
      'E2E Coordinator Assignment',
      adminUser.id
    );
  }, 150000);

  it('4. Admits students without personal mobile, generates atomic 5-digit Campus ID & year enrollment number, enforces concurrency & exhaustion halt, edits profiles, and downloads documents', async () => {
    // Admission without personal phone/whatsAppNumber; parent guardian WhatsApp/phone provided
    const admit1 = await request(app)
      .post('/api/academic/students/admit')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Aarav',
        lastName: 'Kulkarni',
        email: `aarav.e2e.${ts}@school.edu`,
        dateOfBirth: '2016-05-12',
        gender: 'MALE',
        address: '42 School Lane, Bengaluru',
        academicYearId: year26.id,
        classId: class5.id,
        sectionId: section5A.id,
        guardian: {
          fullName: 'Suresh Kulkarni',
          relationship: 'FATHER',
          phone: '+919900112233',
          email: `suresh.e2e.${ts}@parent.org`,
        },
      });
    expect(admit1.status).toBe(201);
    student1 = admit1.body.data.student || admit1.body.data;
    expect(student1.campusId).toMatch(/^\d{5}$/);
    expect(student1.enrollmentNumber).toMatch(/^26\d{4}$/);

    // Fetch full student record to verify guardian link & enrollment history
    const detailRes = await request(app)
      .get(`/api/academic/students/${student1.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.guardians.length).toBeGreaterThan(0);
    guardian1 = detailRes.body.data.guardians[0];

    // Concurrent admissions must produce distinct sequential 5-digit Campus IDs
    const [concA, concB] = await Promise.all([
      request(app)
        .post('/api/academic/students/admit')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          firstName: 'Diya',
          lastName: 'Nair',
          email: `diya.e2e.${ts}@school.edu`,
          dateOfBirth: '2016-08-20',
          academicYearId: year26.id,
          classId: class5.id,
          sectionId: section5A.id,
          guardian: {
            fullName: 'Meera Nair',
            relationship: 'MOTHER',
            phone: '+919900445566',
          },
        }),
      request(app)
        .post('/api/academic/students/admit')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          firstName: 'Kabir',
          lastName: 'Rao',
          email: `kabir.e2e.${ts}@school.edu`,
          dateOfBirth: '2016-09-10',
          academicYearId: year26.id,
          classId: class5.id,
          sectionId: section5A.id,
          guardian: {
            fullName: 'Vikram Rao',
            relationship: 'FATHER',
            phone: '+919900778899',
          },
        }),
    ]);
    expect(concA.status).toBe(201);
    expect(concB.status).toBe(201);
    const stdA = concA.body.data.student || concA.body.data;
    const stdB = concB.body.data.student || concB.body.data;
    student2 = stdB;
    expect(stdA.campusId).toMatch(/^\d{5}$/);
    expect(stdB.campusId).toMatch(/^\d{5}$/);
    expect(stdA.campusId).not.toBe(stdB.campusId);
    expect(stdA.campusId).not.toBe(student1.campusId);

    // Edit Student & Edit Guardian endpoints
    const updStudent = await request(app)
      .put(`/api/academic/students/${student1.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        address: '88 Updated Residency, Bengaluru',
        rollNumber: '05',
      });
    expect(updStudent.status).toBe(200);

    const updGuardian = await request(app)
      .put(`/api/academic/students/${student1.id}/guardians/${guardian1.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Suresh K. Kulkarni',
        phone: '+919900112299',
      });
    expect(updGuardian.status).toBe(200);

    // Upload & Download Student Document
    const upDocRes = await request(app)
      .post(`/api/academic/students/${student1.id}/documents`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        docType: 'BIRTH_CERTIFICATE',
        title: 'Birth Certificate',
        fileUrl: `/uploads/e2e-birth-cert-${ts}.txt`,
        mimeType: 'text/plain',
      });
    expect(upDocRes.status).toBe(201);
    docRecord = upDocRes.body.data;

    const dlRes = await request(app)
      .get(`/api/academic/students/${student1.id}/documents/${docRecord.id}/download`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dlRes.status).toBe(200);

    // Campus ID 5-digit sequence exhaustion safeguard (halting cleanly & alerting SUPER_ADMIN)
    const counterFind: any = await prisma.$runCommandRaw({
      find: 'Counter',
      filter: { _id: 'STUDENT_CAMPUS_ID' },
      limit: 1,
    });
    const prevSeq: number | undefined = counterFind?.cursor?.firstBatch?.[0]?.seq;
    try {
      await prisma.$runCommandRaw({
        update: 'Counter',
        updates: [{ q: { _id: 'STUDENT_CAMPUS_ID' }, u: { $set: { seq: 99999 } }, upsert: true }],
      });

      const exhaustedRes = await request(app)
        .post('/api/academic/students/admit')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          firstName: 'Halted',
          lastName: 'Admission',
          email: `halted.e2e.${ts}@school.edu`,
          dateOfBirth: '2016-10-01',
          academicYearId: year26.id,
          classId: class5.id,
          sectionId: section5A.id,
          guardian: {
            fullName: 'Parent Guard',
            relationship: 'FATHER',
            phone: '+919988776655',
          },
        });
      expect(exhaustedRes.status).toBe(503);
      expect(exhaustedRes.body.error.code).toBe('CAMPUS_ID_EXHAUSTED');

      const alertNotif = await prisma.notification.findFirst({
        where: {
          userId: adminUser.id,
          type: 'ERROR',
          title: { contains: 'Campus ID' },
        },
      });
      expect(alertNotif).not.toBeNull();
    } finally {
      await prisma.$runCommandRaw({
        update: 'Counter',
        updates: [{ q: { _id: 'STUDENT_CAMPUS_ID' }, u: { $set: { seq: prevSeq ?? 0 } }, upsert: true }],
      });
    }
  }, 150000);

  it('5. Supports Flexible Timetable configuration, overlap checks, real faculty leave overlap rejection, audit logs, and enrolled+teacher view', async () => {
    const timingsRes = await request(app)
      .put('/api/academic/school-timings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        schoolStartTime: '08:00',
        schoolEndTime: '14:30',
        workingDays: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'],
      });
    expect(timingsRes.status).toBe(200);
    expect(timingsRes.body.data.schoolStartTime).toBe('08:00');
    expect(timingsRes.body.data.schoolEndTime).toBe('14:30');

    // Create custom variable-duration time slots on MONDAY
    const s1 = await request(app)
      .post('/api/academic/time-slots')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year26.id,
        dayOfWeek: 'MONDAY',
        sortOrder: 1,
        slotType: 'TEACHING',
        name: 'Morning Block',
        startTime: '08:00',
        endTime: '09:30',
        isBreak: false,
      });
    expect(s1.status).toBe(201);
    slotMorning = s1.body.data;

    const sBreak = await request(app)
      .post('/api/academic/time-slots')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year26.id,
        dayOfWeek: 'MONDAY',
        sortOrder: 2,
        slotType: 'BREAK',
        name: 'Recess Break',
        startTime: '09:30',
        endTime: '10:00',
        isBreak: true,
      });
    expect(sBreak.status).toBe(201);
    slotBreak = sBreak.body.data;

    const sLate = await request(app)
      .post('/api/academic/time-slots')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year26.id,
        dayOfWeek: 'MONDAY',
        sortOrder: 3,
        slotType: 'TEACHING',
        name: 'Mid-Morning Block',
        startTime: '10:00',
        endTime: '11:15',
        isBreak: false,
      });
    expect(sLate.status).toBe(201);
    slotLate = sLate.body.data;

    // Reject overlapping slot (09:15-09:45 overlaps Morning Block & Recess Break)
    const overlapSlotRes = await request(app)
      .post('/api/academic/time-slots')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year26.id,
        dayOfWeek: 'MONDAY',
        sortOrder: 4,
        slotType: 'TEACHING',
        name: 'Overlapping Slot',
        startTime: '09:15',
        endTime: '09:45',
      });
    expect(overlapSlotRes.status).toBe(409);

    // Reject outside school hours (07:00-08:00) & non-working day (SUNDAY)
    const outsideHoursRes = await request(app)
      .post('/api/academic/time-slots')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year26.id,
        dayOfWeek: 'MONDAY',
        sortOrder: 5,
        slotType: 'TEACHING',
        name: 'Too Early',
        startTime: '07:00',
        endTime: '08:00',
      });
    expect(outsideHoursRes.status).toBe(400);

    const sundaySlotRes = await request(app)
      .post('/api/academic/time-slots')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year26.id,
        dayOfWeek: 'SUNDAY',
        sortOrder: 1,
        slotType: 'TEACHING',
        name: 'Sunday Slot',
        startTime: '09:00',
        endTime: '10:00',
      });
    expect(sundaySlotRes.status).toBe(400);

    // Edit & Reorder & Delete unused custom slot
    const tempSlotRes = await request(app)
      .post('/api/academic/time-slots')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year26.id,
        dayOfWeek: 'MONDAY',
        sortOrder: 4,
        slotType: 'ACTIVITY',
        name: 'Club Activity',
        startTime: '13:00',
        endTime: '14:00',
      });
    expect(tempSlotRes.status).toBe(201);
    const tempSlot = tempSlotRes.body.data;

    const editTempRes = await request(app)
      .put(`/api/academic/time-slots/${tempSlot.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Reading Club', endTime: '14:15' });
    expect(editTempRes.status).toBe(200);
    expect(editTempRes.body.data.name).toBe('Reading Club');

    const reorderRes = await request(app)
      .post('/api/academic/time-slots/reorder')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year26.id,
        dayOfWeek: 'MONDAY',
        orderedSlotIds: [slotMorning.id, slotBreak.id, slotLate.id, tempSlot.id],
      });
    expect(reorderRes.status).toBe(200);

    const delTempRes = await request(app)
      .delete(`/api/academic/time-slots/${tempSlot.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delTempRes.status).toBe(200);

    // Setup Subjects, Room, and Teaching Assignment
    subjectMath = await AcademicService.createSubject(
      { code: `MTH-${ts}`, name: 'Mathematics', type: 'CORE' },
      adminUser.id
    );
    subjectSci = await AcademicService.createSubject(
      { code: `SCI-${ts}`, name: 'General Science', type: 'CORE' },
      adminUser.id
    );
    room101 = await AcademicService.createRoom(
      { roomNumber: `R-${ts}`, name: 'Room 101', building: 'Main School Block', floor: 1, capacity: 45 },
      adminUser.id
    );

    // Assign Faculty 1 to Section 5-A Morning Block
    const entry1Res = await request(app)
      .post('/api/academic/timetable')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year26.id,
        classId: class5.id,
        sectionId: section5A.id,
        subjectId: subjectMath.id,
        facultyId: faculty1.id,
        roomId: room101.id,
        timeSlotId: slotMorning.id,
        dayOfWeek: 'MONDAY',
      });
    expect(entry1Res.status).toBe(201);

    // Reject scheduling on a BREAK slot
    const breakEntryRes = await request(app)
      .post('/api/academic/timetable')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year26.id,
        classId: class5.id,
        sectionId: section5A.id,
        subjectId: subjectSci.id,
        facultyId: faculty2.id,
        roomId: room101.id,
        timeSlotId: slotBreak.id,
        dayOfWeek: 'MONDAY',
      });
    expect([400, 409]).toContain(breakEntryRes.status);

    // Reject faculty time collision (Faculty 1 cannot simultaneously teach Section 5-B in slotMorning)
    const collisionRes = await request(app)
      .post('/api/academic/timetable')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year26.id,
        classId: class5.id,
        sectionId: section5B.id,
        subjectId: subjectMath.id,
        facultyId: faculty1.id,
        timeSlotId: slotMorning.id,
        dayOfWeek: 'MONDAY',
      });
    expect(collisionRes.status).toBe(409);

    // Create & approve real Faculty Leave for Faculty 2 spanning today/this week, then verify leave overlap blocks scheduling
    const todayStr = new Date().toISOString().split('T')[0];
    const nextWeekDate = new Date(Date.now() + 8 * 86400000).toISOString().split('T')[0];
    const leaveReqRes = await request(app)
      .post('/api/leave/request')
      .set('Authorization', `Bearer ${facultyToken2}`)
      .send({
        leaveType: 'CASUAL',
        startDate: todayStr,
        endDate: nextWeekDate,
        reason: 'Medical conference travel for upcoming week',
      });
    expect(leaveReqRes.status).toBe(201);

    const approveLeaveRes = await request(app)
      .post(`/api/leave/${leaveReqRes.body.data.id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'APPROVED' });
    expect(approveLeaveRes.status).toBe(200);

    const leaveConflictRes = await request(app)
      .post('/api/academic/timetable')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year26.id,
        classId: class5.id,
        sectionId: section5A.id,
        subjectId: subjectSci.id,
        facultyId: faculty2.id,
        roomId: room101.id,
        timeSlotId: slotLate.id,
        dayOfWeek: 'MONDAY',
      });
    expect(leaveConflictRes.status).toBe(409);

    // Timetable View returns entries + enrolledStudents + assignedTeachers + Audit Logs
    const viewRes = await request(app)
      .get('/api/academic/timetable/view')
      .query({ academicYearId: year26.id, classId: class5.id, sectionId: section5A.id })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(viewRes.status).toBe(200);
    expect(viewRes.body.data.entries.length).toBeGreaterThanOrEqual(1);
    expect(viewRes.body.data.enrolledStudents.length).toBeGreaterThanOrEqual(3);
    expect(viewRes.body.data.assignedTeachers.length).toBeGreaterThanOrEqual(1);

    const auditLogsRes = await request(app)
      .get('/api/academic/timetable/audit-logs')
      .query({ academicYearId: year26.id })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditLogsRes.status).toBe(200);
    expect(auditLogsRes.body.data.length).toBeGreaterThanOrEqual(1);
  }, 150000);

  it('6. Enforces Coordinator-only Academic Bypass, preserves Campus ID across Promotion with new Enrollment #, and stops future attendance for LEFT_INSTITUTION while preserving records', async () => {
    const mondayDate = '2026-12-07';

    // Non-coordinator Faculty 2 must receive 403 when applying bypass
    const nonCoordBypass = await request(app)
      .post('/api/student-attendance/bypass')
      .set('Authorization', `Bearer ${facultyToken2}`)
      .send({
        studentId: student1.id,
        date: mondayDate,
        activityType: 'SPORTS',
        reason: 'Inter-school athletics meet representation',
      });
    expect(nonCoordBypass.status).toBe(403);

    // Assigned Class Coordinator (Faculty 1) for Section 5-A is allowed
    const coordBypass = await request(app)
      .post('/api/student-attendance/bypass')
      .set('Authorization', `Bearer ${facultyToken1}`)
      .send({
        studentId: student1.id,
        date: mondayDate,
        activityType: 'SPORTS',
        reason: 'Inter-school athletics meet representation',
      });
    expect(coordBypass.status).toBe(201);

    // Promote student1 from AY 2026-27 (Class 5-A) to AY 2027-28 (Class 6-A)
    const originalCampusId = student1.campusId;
    const promoteRes = await request(app)
      .post(`/api/academic/students/${student1.id}/transfer`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        toClassId: class6.id,
        toSectionId: section6A.id,
        toAcademicYearId: year27.id,
        transferType: 'PROMOTION',
        reason: 'Annual promotion to Class 6',
      });
    expect(promoteRes.status).toBe(200);

    const promotedStudentRes = await request(app)
      .get(`/api/academic/students/${student1.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(promotedStudentRes.status).toBe(200);
    const promoted = promotedStudentRes.body.data;
    expect(promoted.campusId).toBe(originalCampusId); // Permanent 5-digit Campus ID unchanged
    expect(promoted.enrollmentNumber).toMatch(/^27\d{3}$/); // Year 27 prefix + 3-digit sequence
    expect(promoted.academicEnrollments.length).toBeGreaterThanOrEqual(2);

    // Generate attendance slot for Section 5-A on Monday 2026-12-07, then mark student2 as LEFT_INSTITUTION
    const genSlotsRes = await request(app)
      .post('/api/student-attendance/generate-slots')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: mondayDate, academicYearId: year26.id });
    expect(genSlotsRes.status).toBe(201);
    const createdSlot = genSlotsRes.body.data.slots?.find((s: any) => s.sectionId === section5A.id) || genSlotsRes.body.data[0];
    expect(createdSlot).toBeDefined();

    // Mark student2 LEFT_INSTITUTION (records preserved, future attendance stopped)
    const leftRes = await request(app)
      .patch(`/api/academic/students/${student2.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: 'LEFT_INSTITUTION',
        reason: 'Family relocated to another city',
      });
    expect(leftRes.status).toBe(200);
    expect(leftRes.body.data.status).toBe('LEFT_INSTITUTION');

    // Submitting attendance for student2 after LEFT_INSTITUTION must be rejected
    const blockedAttRes = await request(app)
      .post('/api/student-attendance/submit')
      .set('Authorization', `Bearer ${facultyToken1}`)
      .send({
        slotId: createdSlot.id,
        studentRecords: [{ studentId: student2.id, status: 'PRESENT' }],
      });
    expect(blockedAttRes.status).toBe(400);
    expect(blockedAttRes.body.error.code).toBe('STUDENT_NOT_ACTIVE_IN_SECTION');

    // Historical student record & campusId remain intact (no physical deletion) and ARCHIVED status works
    const archRes = await request(app)
      .patch(`/api/academic/students/${student2.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ARCHIVED', reason: 'Post-exit archival' });
    expect(archRes.status).toBe(200);
    expect(archRes.body.data.status).toBe('ARCHIVED');
  }, 150000);
});
