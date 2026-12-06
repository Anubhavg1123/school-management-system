import { prisma } from '../prisma';
import { AppError } from '../middleware/errorHandler';
import { AuditService } from './audit.service';
import { hashPassword } from '../utils/password';
import crypto from 'crypto';
import {
  generateNextCampusId,
  generateNextEnrollmentNumber,
} from '../utils/id-generator';
import { calculateAttendanceSummary } from '../utils/attendance-math';
import {
  StudentStatusEnum,
  StudentTransferTypeEnum,
  UserRoleEnum,
  UserStatusEnum,
  DayOfWeekEnum,
  ExtraClassStatusEnum,
  SubstituteStatusEnum,
} from '../types';

function validateSchoolClassStandard(name: string, order?: number, educationLevel?: string) {
  const trimmed = (name || '').trim();
  const forbiddenCollegeRegex = /\b(b\.?tech|m\.?tech|b\.?sc|m\.?sc|b\.?com|m\.?com|bba|mba|bca|mca|diploma|degree|semester|engineering|branch|class\s*1[12]|grade\s*1[12]|11th|12th|\+1|\+2|pu[c]?\s*[12])\b/i;
  if (forbiddenCollegeRegex.test(trimmed)) {
    throw new AppError(
      `Invalid class '${trimmed}'. Only School Classes 1 to 10 are supported. Classes 11/12 and college/degree courses are prohibited.`,
      400,
      'INVALID_SCHOOL_STANDARD'
    );
  }
  const numMatch = trimmed.match(/\b(\d{1,2})\b/);
  const resolvedOrder = order ?? (numMatch ? parseInt(numMatch[1], 10) : 1);
  if (resolvedOrder < 1 || resolvedOrder > 10) {
    throw new AppError(
      `Class level '${resolvedOrder}' is out of supported range. Only Classes 1 through 10 are permitted.`,
      400,
      'INVALID_SCHOOL_STANDARD'
    );
  }
  if (educationLevel && !['PRIMARY', 'MIDDLE', 'SECONDARY'].includes(educationLevel)) {
    throw new AppError(
      `Invalid education level '${educationLevel}'. Only PRIMARY (1-5), MIDDLE (6-8), and SECONDARY (9-10) are supported.`,
      400,
      'INVALID_EDUCATION_LEVEL'
    );
  }
  return resolvedOrder;
}

function timeOverlap(s1: string, e1: string, s2: string, e2: string): boolean {
  return s1 < e2 && s2 < e1;
}

export class AcademicService {
  // ----------------------------------------------------
  // 1. SCHOOL TIMINGS & WORKING DAYS CONFIGURATION
  // ----------------------------------------------------
  static async getSchoolTimings() {
    let settings = await prisma.institutionSettings.findFirst();
    if (!settings) {
      settings = await prisma.institutionSettings.create({ data: {} });
    }
    return {
      schoolStartTime: settings.schoolStartTime || '08:00',
      schoolEndTime: settings.schoolEndTime || '14:00',
      workingDays: (settings.workingDays || 'MONDAY,TUESDAY,WEDNESDAY,THURSDAY,FRIDAY,SATURDAY')
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean),
    };
  }

  static async updateSchoolTimings(
    data: { schoolStartTime: string; schoolEndTime: string; workingDays: string[] },
    actorId: string,
    ipAddress?: string
  ) {
    if (data.schoolStartTime >= data.schoolEndTime) {
      throw new AppError('School Start Time must be earlier than School End Time.', 400, 'INVALID_SCHOOL_HOURS');
    }
    if (!data.workingDays || data.workingDays.length === 0) {
      throw new AppError('At least one working day must be configured.', 400, 'WORKING_DAYS_REQUIRED');
    }
    let settings = await prisma.institutionSettings.findFirst();
    if (!settings) {
      settings = await prisma.institutionSettings.create({ data: {} });
    }
    const updated = await prisma.institutionSettings.update({
      where: { id: settings.id },
      data: {
        schoolStartTime: data.schoolStartTime,
        schoolEndTime: data.schoolEndTime,
        workingDays: data.workingDays.join(','),
      },
    });
    await AuditService.log({
      userId: actorId,
      action: 'SCHOOL_TIMINGS_UPDATED',
      entityType: 'InstitutionSettings',
      entityId: updated.id,
      afterState: data,
      ipAddress,
    });
    return {
      schoolStartTime: updated.schoolStartTime,
      schoolEndTime: updated.schoolEndTime,
      workingDays: updated.workingDays.split(',').filter(Boolean),
    };
  }

  // ----------------------------------------------------
  // 2. ACADEMIC YEARS
  // ----------------------------------------------------
  static async getAcademicYears() {
    return prisma.academicYear.findMany({
      orderBy: { startDate: 'desc' },
      include: {
        _count: {
          select: {
            classes: true,
            students: true,
            timetableEntries: true,
          },
        },
      },
    });
  }

  static async createAcademicYear(
    data: {
      name: string;
      startDate: string;
      endDate: string;
      isCurrent?: boolean;
      enrollmentPrefix?: string;
      enrollmentSeqLength?: number;
      status?: string;
    },
    actorId: string,
    ipAddress?: string
  ) {
    const start = new Date(data.startDate);
    const end = new Date(data.endDate);

    if (start >= end) {
      throw new AppError('Start date must be before end date.', 400, 'INVALID_DATE_RANGE');
    }

    const trimmedPrefix = (data.enrollmentPrefix || '').trim();
    if (!trimmedPrefix) {
      throw new AppError(
        'Mandatory enrollment prefix must be configured for the academic year (e.g. "26").',
        400,
        'ENROLLMENT_PREFIX_REQUIRED'
      );
    }
    const seqLen = data.enrollmentSeqLength !== undefined ? Number(data.enrollmentSeqLength) : 4;
    if (seqLen !== 3 && seqLen !== 4) {
      throw new AppError('Enrollment sequence length must be either 3 or 4 digits.', 400, 'INVALID_SEQ_LENGTH');
    }

    if (data.isCurrent) {
      await prisma.academicYear.updateMany({
        where: { isCurrent: true },
        data: { isCurrent: false, status: 'UPCOMING' },
      });
    }

    const year = await prisma.academicYear.create({
      data: {
        name: data.name,
        startDate: start,
        endDate: end,
        isCurrent: data.isCurrent ?? false,
        status: data.isCurrent ? 'ACTIVE' : data.status || 'UPCOMING',
        enrollmentPrefix: trimmedPrefix,
        enrollmentSeqLength: seqLen,
        nextEnrollmentSeq: 1,
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'ACADEMIC_YEAR_CREATED',
      entityType: 'AcademicYear',
      entityId: year.id,
      afterState: year,
      ipAddress,
    });

    return year;
  }

  static async setAcademicYearStatus(
    id: string,
    isCurrent: boolean,
    actorId: string,
    ipAddress?: string
  ) {
    const year = await prisma.academicYear.findUnique({ where: { id } });
    if (!year) {
      throw new AppError('Academic year not found.', 404, 'ACADEMIC_YEAR_NOT_FOUND');
    }

    if (isCurrent) {
      if (!year.enrollmentPrefix || year.enrollmentPrefix.trim() === '') {
        throw new AppError(
          'Enrollment prefix is required before activating this academic year.',
          400,
          'ENROLLMENT_PREFIX_REQUIRED'
        );
      }

      await prisma.academicYear.updateMany({
        where: { isCurrent: true },
        data: { isCurrent: false, status: 'UPCOMING' },
      });
    }

    const updated = await prisma.academicYear.update({
      where: { id },
      data: {
        isCurrent,
        status: isCurrent ? 'ACTIVE' : 'UPCOMING',
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'ACADEMIC_YEAR_STATUS_CHANGED',
      entityType: 'AcademicYear',
      entityId: id,
      afterState: updated,
      ipAddress,
    });

    return updated;
  }

  // ----------------------------------------------------
  // 3. CLASSES, SECTIONS & COORDINATORS
  // ----------------------------------------------------
  static async getClasses(academicYearId?: string, includeInactive = true) {
    const where: any = {};
    if (academicYearId) where.academicYearId = academicYearId;
    if (includeInactive === false) where.isActive = true;

    const classes = await prisma.class.findMany({
      where,
      include: {
        academicYear: true,
        sections: {
          include: {
            students: { where: { status: 'ACTIVE' }, select: { id: true } },
            coordinatorHistories: {
              where: { status: 'ACTIVE' },
              include: { faculty: { include: { user: { select: { firstName: true, lastName: true } } } } },
            },
          },
          orderBy: { name: 'asc' },
        },
        classSubjects: {
          include: {
            subject: true,
          },
        },
        facultySubjectAssignments: {
          where: { status: 'ACTIVE' },
          include: {
            faculty: { include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } } },
            subject: { select: { id: true, code: true, name: true } },
            section: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: [{ order: 'asc' }, { name: 'asc' }],
    });

    return classes.map((c) => ({
      ...c,
      activeStudentCount: c.sections.reduce((acc, s) => acc + s.students.length, 0),
      sections: c.sections.map((s) => ({
        ...s,
        _count: { students: s.students.length },
      })),
    }));
  }

  static async createClass(
    data: {
      name: string;
      code?: string;
      academicYearId: string;
      order?: number;
      capacity?: number;
      educationLevel?: string;
    },
    actorId: string,
    ipAddress?: string
  ) {
    if (!data.name || data.name.trim().length === 0) {
      throw new AppError('Class name is required.', 400, 'INVALID_CLASS_NAME');
    }

    const validatedOrder = validateSchoolClassStandard(data.name, data.order, data.educationLevel);
    const normalizedName = data.name.trim();
    const classCode = (data.code && data.code.trim()) || `CLS-${validatedOrder}`;
    const level =
      data.educationLevel ||
      (validatedOrder <= 5 ? 'PRIMARY' : validatedOrder <= 8 ? 'MIDDLE' : 'SECONDARY');

    const existingCode = await prisma.class.findFirst({
      where: { academicYearId: data.academicYearId, code: classCode },
    });
    if (existingCode) {
      throw new AppError(`Class code '${classCode}' is already in use for this academic year.`, 409, 'CLASS_CODE_EXISTS');
    }

    const existingName = await prisma.class.findFirst({
      where: {
        academicYearId: data.academicYearId,
        name: normalizedName,
      },
    });
    if (existingName) {
      throw new AppError(
        `Class '${normalizedName}' already exists in this academic year.`,
        409,
        'CLASS_EXISTS'
      );
    }

    const newClass = await prisma.class.create({
      data: {
        name: normalizedName,
        code: classCode,
        order: validatedOrder,
        educationLevel: level,
        capacity: data.capacity ?? null,
        isActive: true,
        academicYearId: data.academicYearId,
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'CLASS_CREATED',
      entityType: 'Class',
      entityId: newClass.id,
      afterState: newClass,
      ipAddress,
    });

    return newClass;
  }

  static async updateClass(
    id: string,
    data: { name?: string; capacity?: number; educationLevel?: string },
    actorId: string,
    ipAddress?: string
  ) {
    const existing = await prisma.class.findUnique({ where: { id } });
    if (!existing) throw new AppError('Class not found.', 404, 'CLASS_NOT_FOUND');

    const nextName = data.name ? data.name.trim() : existing.name;
    const validatedOrder = validateSchoolClassStandard(nextName, existing.order, data.educationLevel || existing.educationLevel);

    if (nextName !== existing.name) {
      const dup = await prisma.class.findFirst({
        where: { academicYearId: existing.academicYearId, name: nextName, id: { not: id } },
      });
      if (dup) throw new AppError(`Class '${nextName}' already exists in this academic year.`, 409, 'CLASS_EXISTS');
    }

    const updated = await prisma.class.update({
      where: { id },
      data: {
        name: nextName,
        order: validatedOrder,
        capacity: data.capacity !== undefined ? data.capacity : existing.capacity,
        educationLevel: data.educationLevel ?? existing.educationLevel,
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'CLASS_UPDATED',
      entityType: 'Class',
      entityId: id,
      beforeState: existing,
      afterState: updated,
      ipAddress,
    });

    return updated;
  }

  static async setClassStatus(id: string, isActive: boolean, actorId: string, ipAddress?: string) {
    const existing = await prisma.class.findUnique({ where: { id } });
    if (!existing) throw new AppError('Class not found.', 404, 'CLASS_NOT_FOUND');

    const updated = await prisma.class.update({
      where: { id },
      data: { isActive },
    });

    await AuditService.log({
      userId: actorId,
      action: isActive ? 'CLASS_ACTIVATED' : 'CLASS_DEACTIVATED',
      entityType: 'Class',
      entityId: id,
      beforeState: { isActive: existing.isActive },
      afterState: { isActive },
      ipAddress,
    });

    return updated;
  }

  static async getSections(classId?: string, includeInactive = true) {
    const where: any = {};
    if (classId) where.classId = classId;
    if (includeInactive === false) where.isActive = true;

    const sections = await prisma.section.findMany({
      where,
      include: {
        class: {
          include: {
            academicYear: true,
          },
        },
        students: {
          where: { status: 'ACTIVE' },
          select: { id: true },
        },
        coordinatorHistories: {
          where: { status: 'ACTIVE' },
          include: {
            faculty: {
              include: {
                user: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    email: true,
                    phone: true,
                  },
                },
              },
            },
          },
        },
        facultySubjectAssignments: {
          where: { status: 'ACTIVE' },
          include: {
            faculty: { include: { user: { select: { firstName: true, lastName: true } } } },
            subject: { select: { name: true, code: true } },
          },
        },
      },
      orderBy: { name: 'asc' },
    });

    return sections.map((s) => ({
      ...s,
      _count: { students: s.students.length },
    }));
  }

  static async createSection(
    data: { classId: string; name: string; capacity?: number; coordinatorFacultyId?: string },
    actorId: string,
    ipAddress?: string
  ) {
    const parentClass = await prisma.class.findUnique({ where: { id: data.classId } });
    if (!parentClass) {
      throw new AppError('Parent class not found.', 404, 'CLASS_NOT_FOUND');
    }
    if (!parentClass.isActive) {
      throw new AppError('Cannot create sections inside a deactivated class.', 400, 'CLASS_INACTIVE');
    }

    const existing = await prisma.section.findUnique({
      where: {
        classId_name: {
          classId: data.classId,
          name: data.name.trim(),
        },
      },
    });

    if (existing) {
      throw new AppError(`Section '${data.name}' already exists in this class.`, 409, 'SECTION_EXISTS');
    }

    const section = await prisma.section.create({
      data: {
        classId: data.classId,
        name: data.name.trim(),
        capacity: data.capacity || 60,
        isActive: true,
        coordinatorFacultyId: data.coordinatorFacultyId || null,
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'SECTION_CREATED',
      entityType: 'Section',
      entityId: section.id,
      afterState: section,
      ipAddress,
    });

    return section;
  }

  static async updateSection(
    id: string,
    data: { name?: string; capacity?: number },
    actorId: string,
    ipAddress?: string
  ) {
    const existing = await prisma.section.findUnique({ where: { id } });
    if (!existing) throw new AppError('Section not found.', 404, 'SECTION_NOT_FOUND');

    const nextName = data.name ? data.name.trim() : existing.name;
    if (nextName !== existing.name) {
      const dup = await prisma.section.findUnique({
        where: { classId_name: { classId: existing.classId, name: nextName } },
      });
      if (dup) throw new AppError(`Section '${nextName}' already exists in this class.`, 409, 'SECTION_EXISTS');
    }

    const updated = await prisma.section.update({
      where: { id },
      data: {
        name: nextName,
        capacity: data.capacity !== undefined ? data.capacity : existing.capacity,
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'SECTION_UPDATED',
      entityType: 'Section',
      entityId: id,
      beforeState: existing,
      afterState: updated,
      ipAddress,
    });

    return updated;
  }

  static async setSectionStatus(id: string, isActive: boolean, actorId: string, ipAddress?: string) {
    const existing = await prisma.section.findUnique({ where: { id } });
    if (!existing) throw new AppError('Section not found.', 404, 'SECTION_NOT_FOUND');

    const updated = await prisma.section.update({
      where: { id },
      data: { isActive },
    });

    await AuditService.log({
      userId: actorId,
      action: isActive ? 'SECTION_ACTIVATED' : 'SECTION_DEACTIVATED',
      entityType: 'Section',
      entityId: id,
      beforeState: { isActive: existing.isActive },
      afterState: { isActive },
      ipAddress,
    });

    return updated;
  }

  static async assignClassCoordinator(
    sectionId: string,
    facultyId: string,
    academicYearId: string,
    reason: string,
    actorId: string,
    ipAddress?: string
  ) {
    const section = await prisma.section.findUnique({
      where: { id: sectionId },
      include: { class: true },
    });
    if (!section) {
      throw new AppError('Section not found.', 404, 'SECTION_NOT_FOUND');
    }

    const faculty = await prisma.faculty.findUnique({
      where: { id: facultyId },
      include: { user: true },
    });
    if (!faculty || faculty.status !== 'ACTIVE') {
      throw new AppError('The selected faculty member is invalid or inactive.', 400, 'INVALID_FACULTY');
    }

    const result = await prisma.$transaction(async (tx) => {
      // 1. Close current coordinator history
      await tx.classCoordinatorHistory.updateMany({
        where: { sectionId, status: 'ACTIVE' },
        data: {
          endDate: new Date(),
          status: 'PAST',
        },
      });

      // 2. Create new coordinator history
      const history = await tx.classCoordinatorHistory.create({
        data: {
          sectionId,
          facultyId,
          academicYearId,
          assignedByUserId: actorId,
          status: 'ACTIVE',
          reason: reason || 'Class coordinator appointment.',
        },
      });

      // 3. Update section
      const updatedSection = await tx.section.update({
        where: { id: sectionId },
        data: { coordinatorFacultyId: facultyId },
      });

      return { section: updatedSection, history };
    });

    await AuditService.log({
      userId: actorId,
      action: 'CLASS_COORDINATOR_ASSIGNED',
      entityType: 'Section',
      entityId: sectionId,
      afterState: { facultyId, reason },
      ipAddress,
    });

    return result;
  }

  static async unassignClassCoordinator(
    sectionId: string,
    actorId: string,
    reason?: string,
    ipAddress?: string
  ) {
    const section = await prisma.section.findUnique({
      where: { id: sectionId },
    });
    if (!section) {
      throw new AppError('Section not found.', 404, 'SECTION_NOT_FOUND');
    }

    const previousFacultyId = section.coordinatorFacultyId;

    const result = await prisma.$transaction(async (tx) => {
      // 1. Close current coordinator history
      await tx.classCoordinatorHistory.updateMany({
        where: { sectionId, status: 'ACTIVE' },
        data: {
          endDate: new Date(),
          status: 'PAST',
          reason: reason || 'Coordinator unassigned by administrator.',
        },
      });

      // 2. Clear section coordinator
      const updatedSection = await tx.section.update({
        where: { id: sectionId },
        data: { coordinatorFacultyId: null },
      });

      return { section: updatedSection, previousFacultyId };
    });

    await AuditService.log({
      userId: actorId,
      action: 'CLASS_COORDINATOR_REMOVED',
      entityType: 'Section',
      entityId: sectionId,
      afterState: { previousFacultyId, reason },
      ipAddress,
    });

    return result;
  }

  static async getClassCoordinatorHistory(sectionId: string) {
    return prisma.classCoordinatorHistory.findMany({
      where: { sectionId },
      include: {
        faculty: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                phone: true,
              },
            },
          },
        },
        assignedBy: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
          },
        },
        academicYear: true,
      },
      orderBy: { startDate: 'desc' },
    });
  }

  // ----------------------------------------------------
  // 4. SUBJECTS & CLASS-SUBJECT ALLOCATIONS
  // ----------------------------------------------------
  static async getSubjects() {
    return prisma.subject.findMany({
      include: {
        _count: {
          select: {
            classSubjects: true,
            facultySubjectAssignments: true,
          },
        },
      },
      orderBy: { code: 'asc' },
    });
  }

  static async createSubject(
    data: {
      code: string;
      name: string;
      type?: string;
      credits?: number;
      description?: string;
    },
    actorId: string,
    ipAddress?: string
  ) {
    const existing = await prisma.subject.findUnique({ where: { code: data.code.toUpperCase() } });
    if (existing) {
      throw new AppError(`Subject with code '${data.code}' already exists.`, 409, 'SUBJECT_CODE_EXISTS');
    }

    const subject = await prisma.subject.create({
      data: {
        code: data.code.toUpperCase(),
        name: data.name,
        type: data.type || 'THEORY',
        credits: data.credits !== undefined ? data.credits : 3.0,
        description: data.description || null,
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'SUBJECT_CREATED',
      entityType: 'Subject',
      entityId: subject.id,
      afterState: subject,
      ipAddress,
    });

    return subject;
  }

  static async updateSubject(
    id: string,
    data: { name?: string; type?: string; credits?: number; description?: string; status?: string },
    actorId: string,
    ipAddress?: string
  ) {
    const existing = await prisma.subject.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError('Subject not found.', 404, 'SUBJECT_NOT_FOUND');
    }

    const updated = await prisma.subject.update({
      where: { id },
      data: {
        name: data.name ?? existing.name,
        type: data.type ?? existing.type,
        credits: data.credits !== undefined ? data.credits : existing.credits,
        description: data.description !== undefined ? data.description : existing.description,
        status: data.status ?? existing.status,
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'SUBJECT_UPDATED',
      entityType: 'Subject',
      entityId: id,
      beforeState: existing,
      afterState: updated,
      ipAddress,
    });

    return updated;
  }

  static async assignSubjectsToClass(
    academicYearId: string,
    classId: string,
    subjectIds: string[],
    actorId: string,
    ipAddress?: string
  ) {
    const targetClass = await prisma.class.findUnique({ where: { id: classId } });
    if (!targetClass) {
      throw new AppError('Class not found.', 404, 'CLASS_NOT_FOUND');
    }

    const assignments = await prisma.$transaction(async (tx) => {
      const records = [];
      for (const subjectId of subjectIds) {
        const item = await tx.classSubject.upsert({
          where: {
            academicYearId_classId_subjectId: {
              academicYearId,
              classId,
              subjectId,
            },
          },
          update: {},
          create: {
            academicYearId,
            classId,
            subjectId,
            isCompulsory: true,
          },
        });
        records.push(item);
      }
      return records;
    });

    await AuditService.log({
      userId: actorId,
      action: 'CLASS_SUBJECTS_ASSIGNED',
      entityType: 'Class',
      entityId: classId,
      afterState: { academicYearId, count: subjectIds.length },
      ipAddress,
    });

    return assignments;
  }

  static async getClassSubjects(classId: string, academicYearId?: string) {
    const where: any = { classId };
    if (academicYearId) where.academicYearId = academicYearId;

    return prisma.classSubject.findMany({
      where,
      include: {
        subject: true,
        class: true,
        academicYear: true,
      },
      orderBy: { subject: { code: 'asc' } },
    });
  }

  // ----------------------------------------------------
  // 5. FACULTY SUBJECT ASSIGNMENT & WORKLOAD
  // ----------------------------------------------------
  static async assignFacultyToSubject(
    data: {
      academicYearId: string;
      facultyId: string;
      classId: string;
      sectionId?: string;
      subjectId: string;
    },
    actorId: string,
    ipAddress?: string
  ) {
    const faculty = await prisma.faculty.findUnique({
      where: { id: data.facultyId },
      include: { user: true },
    });
    if (!faculty || faculty.status !== 'ACTIVE') {
      throw new AppError('Faculty member not found or inactive.', 400, 'INVALID_FACULTY');
    }

    const subject = await prisma.subject.findUnique({ where: { id: data.subjectId } });
    if (!subject) {
      throw new AppError('Subject not found.', 404, 'SUBJECT_NOT_FOUND');
    }

    const assignment = await prisma.facultySubjectAssignment.create({
      data: {
        academicYearId: data.academicYearId,
        facultyId: data.facultyId,
        classId: data.classId,
        sectionId: data.sectionId || null,
        subjectId: data.subjectId,
        assignedByUserId: actorId,
      },
      include: {
        faculty: { include: { user: true } },
        class: true,
        section: true,
        subject: true,
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'FACULTY_SUBJECT_ASSIGNED',
      entityType: 'FacultySubjectAssignment',
      entityId: assignment.id,
      afterState: assignment,
      ipAddress,
    });

    return assignment;
  }

  static async getFacultyAssignments(filters: {
    academicYearId?: string;
    facultyId?: string;
    classId?: string;
  }) {
    const where: any = {};
    if (filters.academicYearId) where.academicYearId = filters.academicYearId;
    if (filters.facultyId) where.facultyId = filters.facultyId;
    if (filters.classId) where.classId = filters.classId;

    return prisma.facultySubjectAssignment.findMany({
      where,
      include: {
        faculty: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
              },
            },
          },
        },
        class: true,
        section: true,
        subject: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async deleteFacultyAssignment(id: string, actorId: string, ipAddress?: string) {
    const existing = await prisma.facultySubjectAssignment.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError('Faculty assignment not found.', 404, 'ASSIGNMENT_NOT_FOUND');
    }

    await prisma.facultySubjectAssignment.delete({ where: { id } });

    await AuditService.log({
      userId: actorId,
      action: 'FACULTY_SUBJECT_UNASSIGNED',
      entityType: 'FacultySubjectAssignment',
      entityId: id,
      beforeState: existing,
      ipAddress,
    });

    return { message: 'Faculty assignment successfully removed.' };
  }

  // ----------------------------------------------------
  // 6. ROOMS & TIME SLOTS
  // ----------------------------------------------------
  static async getRooms(type?: string, status?: string) {
    const where: any = {};
    if (type) where.type = type;
    if (status) where.status = status;

    return prisma.room.findMany({
      where,
      orderBy: { roomNumber: 'asc' },
    });
  }

  static async createRoom(
    data: {
      roomNumber: string;
      name: string;
      building: string;
      floor?: number;
      capacity?: number;
      type?: string;
      equipment?: string;
    },
    actorId: string,
    ipAddress?: string
  ) {
    const existing = await prisma.room.findUnique({ where: { roomNumber: data.roomNumber } });
    if (existing) {
      throw new AppError(`Room '${data.roomNumber}' already exists.`, 409, 'ROOM_EXISTS');
    }

    const room = await prisma.room.create({
      data: {
        roomNumber: data.roomNumber,
        name: data.name,
        building: data.building,
        floor: data.floor || 1,
        capacity: data.capacity || 60,
        type: data.type || 'CLASSROOM',
        equipment: data.equipment || null,
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'ROOM_CREATED',
      entityType: 'Room',
      entityId: room.id,
      afterState: room,
      ipAddress,
    });

    return room;
  }

  static async updateRoom(
    id: string,
    data: { name?: string; building?: string; floor?: number; capacity?: number; type?: string; equipment?: string; status?: string },
    actorId: string,
    ipAddress?: string
  ) {
    const existing = await prisma.room.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError('Room not found.', 404, 'ROOM_NOT_FOUND');
    }

    const updated = await prisma.room.update({
      where: { id },
      data: {
        name: data.name ?? existing.name,
        building: data.building ?? existing.building,
        floor: data.floor ?? existing.floor,
        capacity: data.capacity ?? existing.capacity,
        type: data.type ?? existing.type,
        equipment: data.equipment !== undefined ? data.equipment : existing.equipment,
        status: data.status ?? existing.status,
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'ROOM_UPDATED',
      entityType: 'Room',
      entityId: id,
      beforeState: existing,
      afterState: updated,
      ipAddress,
    });

    return updated;
  }

  static async getTimeSlots(academicYearId: string, dayOfWeek?: string) {
    const where: any = { academicYearId, isActive: true };
    if (dayOfWeek) where.dayOfWeek = dayOfWeek;

    return prisma.timeSlot.findMany({
      where,
      orderBy: [{ dayOfWeek: 'asc' }, { sortOrder: 'asc' }, { startTime: 'asc' }],
    });
  }

  static async createTimeSlot(
    data: {
      academicYearId: string;
      dayOfWeek: string;
      name: string;
      startTime: string;
      endTime: string;
      slotType?: 'TEACHING' | 'BREAK' | 'ASSEMBLY' | 'ACTIVITY';
      isBreak?: boolean;
      sortOrder?: number;
    },
    actorId: string,
    ipAddress?: string
  ) {
    if (data.startTime >= data.endTime) {
      throw new AppError('Slot start time must be earlier than end time.', 400, 'INVALID_SLOT_TIME');
    }

    const settings = await this.getSchoolTimings();
    const workingDaysList = Array.isArray(settings.workingDays)
      ? settings.workingDays
      : String(settings.workingDays || '').split(',').map((d) => d.trim()).filter(Boolean);

    if (workingDaysList.length > 0 && !workingDaysList.includes(data.dayOfWeek)) {
      throw new AppError(
        `${data.dayOfWeek} is not configured as an active working day in School Timings.`,
        400,
        'NON_WORKING_DAY'
      );
    }

    if (data.startTime < settings.schoolStartTime || data.endTime > settings.schoolEndTime) {
      throw new AppError(
        `Time slot (${data.startTime}–${data.endTime}) must stay within configured school timings (${settings.schoolStartTime}–${settings.schoolEndTime}).`,
        400,
        'OUTSIDE_SCHOOL_HOURS'
      );
    }

    const existingSlots = await prisma.timeSlot.findMany({
      where: {
        academicYearId: data.academicYearId,
        dayOfWeek: data.dayOfWeek,
        isActive: true,
      },
      orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
    });

    const overlapping = existingSlots.find((s) => timeOverlap(data.startTime, data.endTime, s.startTime, s.endTime));
    if (overlapping) {
      throw new AppError(
        `Time slot (${data.startTime}–${data.endTime}) overlaps with '${overlapping.name}' (${overlapping.startTime}–${overlapping.endTime}) on ${data.dayOfWeek}.`,
        409,
        'TIMESLOT_OVERLAP'
      );
    }

    const slotType = data.slotType || (data.isBreak ? 'BREAK' : 'TEACHING');
    const isBreak = data.isBreak !== undefined ? data.isBreak : slotType === 'BREAK';
    const nextOrder = data.sortOrder ?? existingSlots.length + 1;

    const timeSlot = await prisma.timeSlot.create({
      data: {
        academicYearId: data.academicYearId,
        dayOfWeek: data.dayOfWeek,
        sortOrder: nextOrder,
        slotType,
        name: data.name,
        startTime: data.startTime,
        endTime: data.endTime,
        isBreak,
        isActive: true,
      },
    });

    await prisma.timetableAuditLog.create({
      data: {
        action: 'SLOT_CREATED',
        academicYearId: data.academicYearId,
        performedByUserId: actorId,
        newState: JSON.stringify(timeSlot),
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'TIME_SLOT_CREATED',
      entityType: 'TimeSlot',
      entityId: timeSlot.id,
      afterState: timeSlot,
      ipAddress,
    });

    return timeSlot;
  }

  static async updateTimeSlot(
    id: string,
    data: {
      name?: string;
      startTime?: string;
      endTime?: string;
      slotType?: 'TEACHING' | 'BREAK' | 'ASSEMBLY' | 'ACTIVITY';
      isBreak?: boolean;
      isActive?: boolean;
      sortOrder?: number;
    },
    actorId: string,
    ipAddress?: string
  ) {
    const existing = await prisma.timeSlot.findUnique({
      where: { id },
      include: { _count: { select: { timetableEntries: true } } },
    });
    if (!existing) {
      throw new AppError('Time slot not found.', 404, 'TIMESLOT_NOT_FOUND');
    }

    const startTime = data.startTime || existing.startTime;
    const endTime = data.endTime || existing.endTime;
    if (startTime >= endTime) {
      throw new AppError('Slot start time must be earlier than end time.', 400, 'INVALID_SLOT_TIME');
    }

    const settings = await this.getSchoolTimings();
    if (startTime < settings.schoolStartTime || endTime > settings.schoolEndTime) {
      throw new AppError(
        `Time slot (${startTime}–${endTime}) must stay within configured school timings (${settings.schoolStartTime}–${settings.schoolEndTime}).`,
        400,
        'OUTSIDE_SCHOOL_HOURS'
      );
    }

    const siblingSlots = await prisma.timeSlot.findMany({
      where: {
        academicYearId: existing.academicYearId,
        dayOfWeek: existing.dayOfWeek,
        isActive: true,
        id: { not: id },
      },
    });

    const overlapping = siblingSlots.find((s) => timeOverlap(startTime, endTime, s.startTime, s.endTime));
    if (overlapping) {
      throw new AppError(
        `Updated timing (${startTime}–${endTime}) overlaps with '${overlapping.name}' (${overlapping.startTime}–${overlapping.endTime}).`,
        409,
        'TIMESLOT_OVERLAP'
      );
    }

    const nextSlotType = data.slotType ?? existing.slotType;
    const nextIsBreak = data.isBreak !== undefined ? data.isBreak : nextSlotType === 'BREAK' ? true : existing.isBreak;

    if ((nextIsBreak || nextSlotType === 'BREAK' || data.isActive === false) && existing._count.timetableEntries > 0) {
      const scheduledWithSubject = await prisma.timetableEntry.count({
        where: { timeSlotId: id, status: 'ACTIVE', subjectId: { not: null } },
      });
      if (scheduledWithSubject > 0) {
        throw new AppError(
          'Cannot deactivate or mark a slot with scheduled classes as a break. Clear assigned sessions first.',
          400,
          'SLOT_IN_USE'
        );
      }
    }

    const updated = await prisma.timeSlot.update({
      where: { id },
      data: {
        name: data.name ?? existing.name,
        startTime,
        endTime,
        slotType: nextSlotType,
        isBreak: nextIsBreak,
        isActive: data.isActive !== undefined ? data.isActive : existing.isActive,
        sortOrder: data.sortOrder ?? existing.sortOrder,
      },
    });

    await prisma.timetableAuditLog.create({
      data: {
        action: 'SLOT_UPDATED',
        academicYearId: existing.academicYearId,
        performedByUserId: actorId,
        previousState: JSON.stringify(existing),
        newState: JSON.stringify(updated),
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'TIME_SLOT_UPDATED',
      entityType: 'TimeSlot',
      entityId: id,
      beforeState: existing,
      afterState: updated,
      ipAddress,
    });

    return updated;
  }

  static async reorderTimeSlots(
    academicYearId: string,
    dayOfWeek: string,
    orderedSlotIds: string[],
    actorId: string,
    ipAddress?: string
  ) {
    const slots = await prisma.timeSlot.findMany({
      where: { academicYearId, dayOfWeek, isActive: true },
    });
    const slotMap = new Map(slots.map((s) => [s.id, s]));
    for (const id of orderedSlotIds) {
      if (!slotMap.has(id)) {
        throw new AppError(`Time slot ${id} does not belong to ${dayOfWeek} in this academic year.`, 400, 'INVALID_SLOT_ORDER');
      }
    }

    await prisma.$transaction(
      orderedSlotIds.map((id, idx) =>
        prisma.timeSlot.update({
          where: { id },
          data: { sortOrder: idx + 1 },
        })
      )
    );

    const updated = await prisma.timeSlot.findMany({
      where: { academicYearId, dayOfWeek, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
    });

    await prisma.timetableAuditLog.create({
      data: {
        action: 'SLOT_REORDERED',
        academicYearId,
        performedByUserId: actorId,
        newState: JSON.stringify({ dayOfWeek, orderedSlotIds }),
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'TIME_SLOTS_REORDERED',
      entityType: 'TimeSlot',
      entityId: academicYearId,
      afterState: { dayOfWeek, orderedSlotIds },
      ipAddress,
    });

    return updated;
  }

  static async deleteTimeSlot(id: string, actorId: string, ipAddress?: string) {
    const existing = await prisma.timeSlot.findUnique({
      where: { id },
      include: { _count: { select: { timetableEntries: true } } },
    });
    if (!existing) {
      throw new AppError('Time slot not found.', 404, 'TIMESLOT_NOT_FOUND');
    }

    if (existing._count.timetableEntries > 0) {
      throw new AppError(
        'Cannot delete time slot with active assigned timetable sessions. Remove scheduled sessions first.',
        400,
        'SLOT_IN_USE'
      );
    }

    await prisma.timeSlot.delete({ where: { id } });

    await prisma.timetableAuditLog.create({
      data: {
        action: 'SLOT_DELETED',
        academicYearId: existing.academicYearId,
        performedByUserId: actorId,
        previousState: JSON.stringify(existing),
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'TIME_SLOT_DELETED',
      entityType: 'TimeSlot',
      entityId: id,
      beforeState: existing,
      ipAddress,
    });

    return { success: true, message: 'Time slot deleted successfully.' };
  }

  static async generateTimetableGrid(
    data: {
      academicYearId: string;
      classId: string;
      sectionId: string;
      days?: string[];
      slots: Array<{
        name: string;
        startTime: string;
        endTime: string;
        slotType?: 'TEACHING' | 'BREAK' | 'ASSEMBLY' | 'ACTIVITY';
        isBreak?: boolean;
      }>;
      forceRegenerate?: boolean;
    },
    actorId: string,
    ipAddress?: string
  ) {
    const year = await prisma.academicYear.findUnique({ where: { id: data.academicYearId } });
    if (!year) {
      throw new AppError('Cannot generate timetable. Academic year not found.', 404, 'ACADEMIC_YEAR_NOT_FOUND');
    }

    const classItem = await prisma.class.findFirst({
      where: { id: data.classId, academicYearId: data.academicYearId },
    });
    if (!classItem || !classItem.isActive) {
      throw new AppError('Cannot generate timetable. Selected class was not found or is inactive.', 404, 'CLASS_NOT_FOUND');
    }

    const section = await prisma.section.findFirst({
      where: { id: data.sectionId, classId: data.classId },
    });
    if (!section || !section.isActive) {
      throw new AppError(`Cannot generate timetable. No active section found for Class ${classItem.name}.`, 404, 'SECTION_NOT_FOUND');
    }

    if (!data.slots || data.slots.length === 0) {
      throw new AppError('Custom schedule slots must be configured before generating a timetable grid.', 400, 'MISSING_TIME_SLOTS');
    }

    const settings = await this.getSchoolTimings();
    const configuredDays = Array.isArray(settings.workingDays)
      ? settings.workingDays
      : String(settings.workingDays || '').split(',').map((d) => d.trim()).filter(Boolean);

    const workingDays = data.days && data.days.length > 0 ? data.days : configuredDays;
    if (workingDays.length === 0) {
      throw new AppError('School working days are not configured. Set working days first.', 400, 'MISSING_WORKING_DAYS');
    }

    // Validate custom slot ordering, timings, and overlaps before writing
    const sortedInputSlots = [...data.slots].sort((a, b) => a.startTime.localeCompare(b.startTime));
    for (let i = 0; i < sortedInputSlots.length; i++) {
      const curr = sortedInputSlots[i];
      if (curr.startTime >= curr.endTime) {
        throw new AppError(`Slot '${curr.name}' start time must precede end time.`, 400, 'INVALID_SLOT_TIME');
      }
      if (curr.startTime < settings.schoolStartTime || curr.endTime > settings.schoolEndTime) {
        throw new AppError(
          `Slot '${curr.name}' (${curr.startTime}–${curr.endTime}) exceeds configured school hours (${settings.schoolStartTime}–${settings.schoolEndTime}).`,
          400,
          'OUTSIDE_SCHOOL_HOURS'
        );
      }
      if (i > 0 && timeOverlap(sortedInputSlots[i - 1].startTime, sortedInputSlots[i - 1].endTime, curr.startTime, curr.endTime)) {
        throw new AppError(
          `Slot '${curr.name}' (${curr.startTime}–${curr.endTime}) overlaps with '${sortedInputSlots[i - 1].name}'.`,
          409,
          'TIMESLOT_OVERLAP'
        );
      }
    }

    const existingEntries = await prisma.timetableEntry.findMany({
      where: {
        academicYearId: data.academicYearId,
        classId: data.classId,
        sectionId: data.sectionId,
        status: 'ACTIVE',
      },
      include: {
        subject: true,
        faculty: { include: { user: true } },
        room: true,
        timeSlot: true,
      },
    });

    if (existingEntries.length > 0 && !data.forceRegenerate) {
      return {
        message: 'Timetable grid already exists for this class section. Existing schedule loaded.',
        alreadyExists: true,
        totalSlots: existingEntries.length,
        entries: existingEntries,
      };
    }

    const result = await prisma.$transaction(async (tx) => {
      if (data.forceRegenerate && existingEntries.length > 0) {
        await tx.timetableEntry.deleteMany({
          where: {
            academicYearId: data.academicYearId,
            classId: data.classId,
            sectionId: data.sectionId,
          },
        });
      }

      const validActor = actorId ? await tx.user.findUnique({ where: { id: actorId }, select: { id: true } }) : null;
      const createdEntries = [];

      for (const day of workingDays) {
        for (let idx = 0; idx < sortedInputSlots.length; idx++) {
          const p = sortedInputSlots[idx];
          const slotType = p.slotType || (p.isBreak ? 'BREAK' : 'TEACHING');
          const isBreak = p.isBreak !== undefined ? p.isBreak : slotType === 'BREAK';

          let slot = await tx.timeSlot.findFirst({
            where: {
              academicYearId: data.academicYearId,
              dayOfWeek: day,
              startTime: p.startTime,
              endTime: p.endTime,
            },
          });

          if (slot) {
            slot = await tx.timeSlot.update({
              where: { id: slot.id },
              data: {
                name: p.name,
                slotType,
                isBreak,
                sortOrder: idx + 1,
                isActive: true,
              },
            });
          } else {
            slot = await tx.timeSlot.create({
              data: {
                academicYearId: data.academicYearId,
                dayOfWeek: day,
                sortOrder: idx + 1,
                slotType,
                name: p.name,
                startTime: p.startTime,
                endTime: p.endTime,
                isBreak,
                isActive: true,
              },
            });
          }

          const entry = await tx.timetableEntry.create({
            data: {
              academicYearId: data.academicYearId,
              classId: data.classId,
              sectionId: data.sectionId,
              timeSlotId: slot.id,
              dayOfWeek: day,
              status: 'ACTIVE',
              createdByUserId: validActor ? validActor.id : null,
            },
            include: {
              timeSlot: true,
              class: true,
              section: true,
            },
          });
          createdEntries.push(entry);
        }
      }

      return createdEntries;
    });

    await prisma.timetableAuditLog.create({
      data: {
        action: 'GRID_GENERATED',
        academicYearId: data.academicYearId,
        classId: data.classId,
        sectionId: data.sectionId,
        performedByUserId: actorId,
        newState: JSON.stringify({ days: workingDays, slotsCount: sortedInputSlots.length }),
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'TIMETABLE_GRID_GENERATED',
      entityType: 'TimetableEntry',
      entityId: data.sectionId,
      afterState: {
        academicYearId: data.academicYearId,
        classId: data.classId,
        sectionId: data.sectionId,
        slotsCount: result.length,
      },
      ipAddress,
    });

    return {
      message: `Successfully configured ${result.length} flexible timetable slots for ${classItem.name} (${section.name}).`,
      alreadyExists: false,
      totalSlots: result.length,
      entries: result,
    };
  }

  // ----------------------------------------------------
  // 7. FACULTY AVAILABILITY
  // ----------------------------------------------------
  static async getFacultyAvailability(facultyId: string, academicYearId: string) {
    return prisma.facultyAvailability.findMany({
      where: { facultyId, academicYearId },
      include: { timeSlot: true },
      orderBy: { dayOfWeek: 'asc' },
    });
  }

  static async setFacultyAvailability(
    data: {
      facultyId: string;
      academicYearId: string;
      dayOfWeek: string;
      timeSlotId?: string;
      startTime?: string;
      endTime?: string;
      isAvailable: boolean;
      reason?: string;
    },
    actorId: string,
    ipAddress?: string
  ) {
    const record = await prisma.facultyAvailability.create({
      data: {
        facultyId: data.facultyId,
        academicYearId: data.academicYearId,
        dayOfWeek: data.dayOfWeek,
        timeSlotId: data.timeSlotId || null,
        startTime: data.startTime || null,
        endTime: data.endTime || null,
        isAvailable: data.isAvailable,
        reason: data.reason || null,
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'FACULTY_AVAILABILITY_SET',
      entityType: 'FacultyAvailability',
      entityId: record.id,
      afterState: record,
      ipAddress,
    });

    return record;
  }

  // ----------------------------------------------------
  // 8. TIMETABLE ENGINE WITH 5-WAY CONFLICT DETECTION
  // ----------------------------------------------------
  static async checkTimetableConflicts(data: {
    academicYearId: string;
    classId?: string;
    sectionId?: string;
    subjectId?: string;
    facultyId?: string;
    roomId?: string;
    timeSlotId: string;
    dayOfWeek: string;
    excludeEntryId?: string;
    effectiveDate?: string;
  }) {
    const slot = await prisma.timeSlot.findUnique({ where: { id: data.timeSlotId } });
    if (!slot || !slot.isActive) {
      return { hasConflict: true, type: 'INVALID_SLOT', message: 'Selected time slot does not exist or is inactive.' };
    }

    if (slot.isBreak || slot.slotType === 'BREAK' || slot.slotType === 'ASSEMBLY') {
      return {
        hasConflict: true,
        type: 'BREAK_SLOT',
        message: `Cannot schedule regular academic subjects during '${slot.name}' (${slot.slotType}).`,
      };
    }

    const settings = await this.getSchoolTimings();
    const workingDaysList = Array.isArray(settings.workingDays)
      ? settings.workingDays
      : String(settings.workingDays || '').split(',').map((d) => d.trim()).filter(Boolean);

    if (workingDaysList.length > 0 && !workingDaysList.includes(data.dayOfWeek)) {
      return {
        hasConflict: true,
        type: 'NON_WORKING_DAY',
        message: `Cannot schedule on ${data.dayOfWeek}; it is outside configured school working days.`,
      };
    }

    if (slot.startTime < settings.schoolStartTime || slot.endTime > settings.schoolEndTime) {
      return {
        hasConflict: true,
        type: 'OUTSIDE_SCHOOL_HOURS',
        message: `Slot '${slot.name}' (${slot.startTime}–${slot.endTime}) is outside configured school timings (${settings.schoolStartTime}–${settings.schoolEndTime}).`,
      };
    }

    // Validate active class and section
    if (data.classId) {
      const cls = await prisma.class.findUnique({ where: { id: data.classId } });
      if (!cls || !cls.isActive) {
        return { hasConflict: true, type: 'CLASS_INACTIVE', message: 'Selected class is inactive or missing.' };
      }
    }

    if (data.sectionId) {
      const sec = await prisma.section.findUnique({
        where: { id: data.sectionId },
        include: { class: true },
      });
      if (!sec || !sec.isActive || !sec.class.isActive) {
        return { hasConflict: true, type: 'SECTION_INACTIVE', message: 'Selected class section is inactive or missing.' };
      }
    }

    if (data.subjectId) {
      const sub = await prisma.subject.findUnique({ where: { id: data.subjectId } });
      if (!sub || sub.status !== 'ACTIVE') {
        return { hasConflict: true, type: 'SUBJECT_INACTIVE', message: 'Selected subject is inactive or missing.' };
      }
    }

    const whereSameDay: any = {
      academicYearId: data.academicYearId,
      dayOfWeek: data.dayOfWeek,
      status: 'ACTIVE',
    };
    if (data.excludeEntryId) {
      whereSameDay.id = { not: data.excludeEntryId };
    }

    const dayEntries = await prisma.timetableEntry.findMany({
      where: whereSameDay,
      include: {
        class: true,
        section: true,
        subject: true,
        room: true,
        timeSlot: true,
        faculty: { include: { user: true } },
      },
    });

    const overlappingEntries = dayEntries.filter(
      (e) => e.timeSlot && timeOverlap(slot.startTime, slot.endTime, e.timeSlot.startTime, e.timeSlot.endTime)
    );

    // 1. Faculty Time-Interval Overlap Collision
    if (data.facultyId) {
      const facultyConflict = overlappingEntries.find((e) => e.facultyId === data.facultyId);
      if (facultyConflict) {
        return {
          hasConflict: true,
          type: 'FACULTY_CONFLICT',
          message: `Teacher is already scheduled for ${facultyConflict.class?.name || ''} ${facultyConflict.section?.name || ''} (${facultyConflict.timeSlot.startTime}–${facultyConflict.timeSlot.endTime}) on ${data.dayOfWeek}.`,
          conflictingEntry: facultyConflict,
        };
      }
    }

    // 2. Room Time-Interval Collision
    if (data.roomId) {
      const roomConflict = overlappingEntries.find((e) => e.roomId === data.roomId);
      if (roomConflict) {
        return {
          hasConflict: true,
          type: 'ROOM_CONFLICT',
          message: `Classroom is already occupied during ${roomConflict.timeSlot.startTime}–${roomConflict.timeSlot.endTime} on ${data.dayOfWeek}.`,
          conflictingEntry: roomConflict,
        };
      }
    }

    // 3. Section Time-Interval Collision
    if (data.sectionId) {
      const sectionConflict = overlappingEntries.find(
        (e) => e.sectionId === data.sectionId && (e.subjectId !== null || e.timeSlotId === data.timeSlotId)
      );
      if (sectionConflict) {
        return {
          hasConflict: true,
          type: 'SECTION_CONFLICT',
          message: `This class section already has a scheduled slot overlapping ${slot.startTime}–${slot.endTime} on ${data.dayOfWeek}.`,
          conflictingEntry: sectionConflict,
        };
      }
    }

    // 4. Faculty Status & Approved Leave Overlap Check
    if (data.facultyId) {
      const faculty = await prisma.faculty.findUnique({
        where: { id: data.facultyId },
        include: { user: true },
      });

      if (!faculty || faculty.status !== 'ACTIVE' || faculty.user.status !== 'ACTIVE') {
        return {
          hasConflict: true,
          type: 'FACULTY_INACTIVE',
          message: 'Selected teacher account or faculty profile is inactive.',
        };
      }

      const approvedLeaves = await prisma.facultyLeave.findMany({
        where: {
          userId: faculty.userId,
          status: 'APPROVED',
        },
        orderBy: { startDate: 'desc' },
      });

      const targetDate = data.effectiveDate ? new Date(`${data.effectiveDate}T12:00:00Z`) : new Date();
      targetDate.setHours(0, 0, 0, 0);

      const overlappingLeave = approvedLeaves.find((lv) => {
        const start = new Date(lv.startDate);
        const end = new Date(lv.endDate);
        start.setHours(0, 0, 0, 0);
        end.setHours(23, 59, 59, 999);

        if (data.effectiveDate) {
          return targetDate >= start && targetDate <= end;
        }
        // When scheduling recurring weekly timetable, warn/block if leave is currently active or overlaps today/upcoming dates covering this weekday
        if (end < targetDate) return false;
        const dayNames = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
        const cursor = new Date(Math.max(start.getTime(), targetDate.getTime()));
        const maxScan = new Date(Math.min(end.getTime(), cursor.getTime() + 14 * 86400000));
        while (cursor <= maxScan) {
          if (dayNames[cursor.getDay()] === data.dayOfWeek) return true;
          cursor.setDate(cursor.getDate() + 1);
        }
        return false;
      });

      if (overlappingLeave) {
        return {
          hasConflict: true,
          type: 'FACULTY_LEAVE_CONFLICT',
          message: `Faculty ${faculty.user.firstName} ${faculty.user.lastName} has an approved leave (${overlappingLeave.leaveType}: ${overlappingLeave.startDate.toISOString().slice(0, 10)} to ${overlappingLeave.endDate.toISOString().slice(0, 10)}).`,
        };
      }

      // 5. Faculty Availability Violation
      const availabilities = await prisma.facultyAvailability.findMany({
        where: {
          facultyId: data.facultyId,
          academicYearId: data.academicYearId,
          dayOfWeek: data.dayOfWeek,
          isAvailable: false,
        },
      });

      const unavailableSlot = availabilities.find(
        (av) =>
          av.timeSlotId === data.timeSlotId ||
          av.timeSlotId === null ||
          (av.startTime && av.endTime && timeOverlap(slot.startTime, slot.endTime, av.startTime, av.endTime))
      );

      if (unavailableSlot) {
        return {
          hasConflict: true,
          type: 'AVAILABILITY_CONFLICT',
          message: `Teacher is marked unavailable on ${data.dayOfWeek}${unavailableSlot.reason ? ` (${unavailableSlot.reason})` : ''}.`,
        };
      }

      // 6. Faculty Subject Assignment Eligibility (if assignments exist for this class+subject)
      if (data.classId && data.subjectId) {
        const classSubjectAssignments = await prisma.facultySubjectAssignment.findMany({
          where: {
            academicYearId: data.academicYearId,
            classId: data.classId,
            subjectId: data.subjectId,
            status: 'ACTIVE',
          },
        });
        if (classSubjectAssignments.length > 0) {
          const isAssigned = classSubjectAssignments.some((a) => a.facultyId === data.facultyId);
          if (!isAssigned) {
            return {
              hasConflict: true,
              type: 'FACULTY_ELIGIBILITY_CONFLICT',
              message: 'Selected teacher is not assigned to teach this subject for this class.',
            };
          }
        }
      }
    }

    return { hasConflict: false };
  }

  private static async notifyTimetableAffectedUsers(params: {
    sectionId: string;
    facultyId?: string | null;
    title: string;
    message: string;
  }) {
    try {
      const targetUserIds = new Set<string>();
      if (params.facultyId) {
        const f = await prisma.faculty.findUnique({ where: { id: params.facultyId }, select: { userId: true } });
        if (f?.userId) targetUserIds.add(f.userId);
      }
      const students = await prisma.student.findMany({
        where: { sectionId: params.sectionId, status: 'ACTIVE' },
        select: { userId: true },
        take: 150,
      });
      for (const s of students) {
        if (s.userId) targetUserIds.add(s.userId);
      }

      if (targetUserIds.size > 0) {
        await prisma.notification.createMany({
          data: Array.from(targetUserIds).map((userId) => ({
            userId,
            title: params.title,
            message: params.message,
            type: 'TIMETABLE',
          })),
        });
      }
    } catch {
      // Do not fail timetable transaction if notification dispatch encounters transient issues
    }
  }

  static async getTimetable(filters: {
    academicYearId: string;
    classId?: string;
    sectionId?: string;
    facultyId?: string;
    roomId?: string;
    dayOfWeek?: string;
  }) {
    const where: any = {
      academicYearId: filters.academicYearId,
      status: 'ACTIVE',
    };

    if (filters.classId) where.classId = filters.classId;
    if (filters.sectionId) where.sectionId = filters.sectionId;
    if (filters.facultyId) where.facultyId = filters.facultyId;
    if (filters.roomId) where.roomId = filters.roomId;
    if (filters.dayOfWeek) where.dayOfWeek = filters.dayOfWeek;

    return prisma.timetableEntry.findMany({
      where,
      include: {
        class: true,
        section: true,
        subject: true,
        room: true,
        timeSlot: true,
        faculty: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
              },
            },
          },
        },
      },
      orderBy: [
        { dayOfWeek: 'asc' },
        { timeSlot: { sortOrder: 'asc' } },
      ],
    });
  }

  static async getTimetableView(filters: {
    academicYearId: string;
    classId?: string;
    sectionId?: string;
    facultyId?: string;
    dayOfWeek?: string;
  }) {
    const [schoolTimings, entries, enrolledStudents, assignedTeachers] = await Promise.all([
      this.getSchoolTimings(),
      this.getTimetable(filters),
      filters.sectionId || filters.classId
        ? prisma.student.findMany({
            where: {
              status: 'ACTIVE',
              ...(filters.sectionId ? { sectionId: filters.sectionId } : { section: { classId: filters.classId } }),
            },
            include: {
              user: { select: { id: true, firstName: true, lastName: true, email: true } },
              section: { include: { class: true } },
            },
            orderBy: { campusId: 'asc' },
          })
        : Promise.resolve([]),
      filters.classId || filters.facultyId
        ? prisma.facultySubjectAssignment.findMany({
            where: {
              academicYearId: filters.academicYearId,
              status: 'ACTIVE',
              ...(filters.classId ? { classId: filters.classId } : {}),
              ...(filters.sectionId
                ? { OR: [{ sectionId: filters.sectionId }, { sectionId: null }] }
                : {}),
              ...(filters.facultyId ? { facultyId: filters.facultyId } : {}),
            },
            include: {
              faculty: { include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } } },
              subject: true,
              section: true,
              class: true,
            },
          })
        : Promise.resolve([]),
    ]);

    // Also surface active timetable-scheduled teachers even if not separately duplicated in FacultySubjectAssignment
    const seenPairs = new Set(
      assignedTeachers.map((a: any) => `${a.facultyId}:${a.subjectId || ''}:${a.sectionId || ''}`)
    );
    const mergedTeachers: any[] = [...assignedTeachers];
    for (const entry of entries as any[]) {
      if (!entry.facultyId || !entry.faculty) continue;
      const key = `${entry.facultyId}:${entry.subjectId || ''}:${entry.sectionId || ''}`;
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);
      mergedTeachers.push({
        id: `tt-${entry.id}`,
        facultyId: entry.facultyId,
        subjectId: entry.subjectId,
        sectionId: entry.sectionId,
        classId: entry.classId,
        faculty: entry.faculty,
        subject: entry.subject,
        section: entry.section,
        class: entry.class,
        source: 'TIMETABLE',
      });
    }

    return {
      schoolTimings,
      entries,
      enrolledStudents,
      assignedTeachers: mergedTeachers,
    };
  }

  static async getTimetableAuditLogs(filters: {
    academicYearId?: string;
    sectionId?: string;
    limit?: number;
  }) {
    const where: any = {};
    if (filters.academicYearId) where.academicYearId = filters.academicYearId;
    if (filters.sectionId) where.sectionId = filters.sectionId;

    return prisma.timetableAuditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: filters.limit || 50,
    });
  }

  static async createTimetableEntry(
    data: {
      academicYearId: string;
      classId: string;
      sectionId: string;
      subjectId?: string;
      facultyId?: string;
      roomId?: string;
      timeSlotId: string;
      dayOfWeek: string;
    },
    actorId: string,
    ipAddress?: string
  ) {
    const conflict = await this.checkTimetableConflicts(data);
    if (conflict.hasConflict) {
      throw new AppError(conflict.message || 'Timetable scheduling conflict detected.', 409, conflict.type || 'TIMETABLE_CONFLICT');
    }

    const validActor = actorId ? await prisma.user.findUnique({ where: { id: actorId }, select: { id: true } }) : null;

    const entry = await prisma.timetableEntry.create({
      data: {
        academicYearId: data.academicYearId,
        classId: data.classId,
        sectionId: data.sectionId,
        subjectId: data.subjectId || null,
        facultyId: data.facultyId || null,
        roomId: data.roomId || null,
        timeSlotId: data.timeSlotId,
        dayOfWeek: data.dayOfWeek,
        createdByUserId: validActor ? validActor.id : null,
      },
      include: {
        class: true,
        section: true,
        subject: true,
        room: true,
        timeSlot: true,
        faculty: { include: { user: true } },
      },
    });

    await prisma.timetableAuditLog.create({
      data: {
        timetableEntryId: entry.id,
        action: 'ENTRY_CREATED',
        academicYearId: entry.academicYearId,
        classId: entry.classId,
        sectionId: entry.sectionId,
        performedByUserId: actorId,
        newState: JSON.stringify({
          dayOfWeek: entry.dayOfWeek,
          slot: `${entry.timeSlot.name} (${entry.timeSlot.startTime}-${entry.timeSlot.endTime})`,
          subject: entry.subject?.name,
          facultyId: entry.facultyId,
          room: entry.room?.roomNumber,
        }),
      },
    });

    await this.notifyTimetableAffectedUsers({
      sectionId: entry.sectionId,
      facultyId: entry.facultyId,
      title: 'Timetable Updated',
      message: `${entry.class.name} (${entry.section.name}) scheduled ${entry.subject?.name || entry.timeSlot.name} on ${entry.dayOfWeek} (${entry.timeSlot.startTime}–${entry.timeSlot.endTime}).`,
    });

    await AuditService.log({
      userId: actorId,
      action: 'TIMETABLE_ENTRY_CREATED',
      entityType: 'TimetableEntry',
      entityId: entry.id,
      afterState: entry,
      ipAddress,
    });

    return entry;
  }

  static async updateTimetableEntry(
    id: string,
    data: {
      subjectId?: string | null;
      facultyId?: string | null;
      roomId?: string | null;
      timeSlotId?: string;
      dayOfWeek?: string;
      status?: string;
    },
    actorId: string,
    ipAddress?: string
  ) {
    const existing = await prisma.timetableEntry.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError('Timetable entry not found.', 404, 'TIMETABLE_ENTRY_NOT_FOUND');
    }

    const nextSubjectId = data.subjectId !== undefined ? data.subjectId : existing.subjectId;
    const nextFacultyId = data.facultyId !== undefined ? data.facultyId : existing.facultyId;
    const nextRoomId = data.roomId !== undefined ? data.roomId : existing.roomId;

    const checkData = {
      academicYearId: existing.academicYearId,
      classId: existing.classId,
      sectionId: existing.sectionId,
      subjectId: nextSubjectId || undefined,
      facultyId: nextFacultyId || undefined,
      roomId: nextRoomId || undefined,
      timeSlotId: data.timeSlotId || existing.timeSlotId,
      dayOfWeek: data.dayOfWeek || existing.dayOfWeek,
      excludeEntryId: id,
    };

    const conflict = await this.checkTimetableConflicts(checkData);
    if (conflict.hasConflict) {
      throw new AppError(conflict.message || 'Timetable conflict detected.', 409, conflict.type || 'TIMETABLE_CONFLICT');
    }

    const updated = await prisma.timetableEntry.update({
      where: { id },
      data: {
        subjectId: nextSubjectId,
        facultyId: nextFacultyId,
        roomId: nextRoomId,
        timeSlotId: data.timeSlotId ?? existing.timeSlotId,
        dayOfWeek: data.dayOfWeek ?? existing.dayOfWeek,
        status: data.status ?? existing.status,
      },
      include: {
        class: true,
        section: true,
        subject: true,
        room: true,
        timeSlot: true,
        faculty: { include: { user: true } },
      },
    });

    await prisma.timetableAuditLog.create({
      data: {
        timetableEntryId: id,
        action: 'ENTRY_UPDATED',
        academicYearId: updated.academicYearId,
        classId: updated.classId,
        sectionId: updated.sectionId,
        performedByUserId: actorId,
        previousState: JSON.stringify({
          dayOfWeek: existing.dayOfWeek,
          timeSlotId: existing.timeSlotId,
          subjectId: existing.subjectId,
          facultyId: existing.facultyId,
          roomId: existing.roomId,
        }),
        newState: JSON.stringify({
          dayOfWeek: updated.dayOfWeek,
          timeSlotId: updated.timeSlotId,
          subjectId: updated.subjectId,
          facultyId: updated.facultyId,
          roomId: updated.roomId,
        }),
      },
    });

    await this.notifyTimetableAffectedUsers({
      sectionId: updated.sectionId,
      facultyId: updated.facultyId,
      title: 'Timetable Schedule Changed',
      message: `${updated.class.name} (${updated.section.name}) ${updated.timeSlot.name} (${updated.timeSlot.startTime}–${updated.timeSlot.endTime}) on ${updated.dayOfWeek} updated.`,
    });

    await AuditService.log({
      userId: actorId,
      action: 'TIMETABLE_ENTRY_UPDATED',
      entityType: 'TimetableEntry',
      entityId: id,
      beforeState: existing,
      afterState: updated,
      ipAddress,
    });

    return updated;
  }

  static async deleteTimetableEntry(id: string, actorId: string, ipAddress?: string) {
    const existing = await prisma.timetableEntry.findUnique({
      where: { id },
      include: { class: true, section: true, timeSlot: true },
    });
    if (!existing) {
      throw new AppError('Timetable entry not found.', 404, 'TIMETABLE_ENTRY_NOT_FOUND');
    }

    await prisma.timetableEntry.delete({ where: { id } });

    await prisma.timetableAuditLog.create({
      data: {
        timetableEntryId: id,
        action: 'ENTRY_DELETED',
        academicYearId: existing.academicYearId,
        classId: existing.classId,
        sectionId: existing.sectionId,
        performedByUserId: actorId,
        previousState: JSON.stringify({
          dayOfWeek: existing.dayOfWeek,
          slot: existing.timeSlot?.name,
          subjectId: existing.subjectId,
          facultyId: existing.facultyId,
        }),
      },
    });

    await this.notifyTimetableAffectedUsers({
      sectionId: existing.sectionId,
      facultyId: existing.facultyId,
      title: 'Timetable Session Removed',
      message: `A scheduled session for ${existing.class?.name || 'Class'} (${existing.section?.name || ''}) on ${existing.dayOfWeek} was removed.`,
    });

    await AuditService.log({
      userId: actorId,
      action: 'TIMETABLE_ENTRY_DELETED',
      entityType: 'TimetableEntry',
      entityId: id,
      beforeState: existing,
      ipAddress,
    });

    return { message: 'Timetable entry successfully removed.' };
  }

  // ----------------------------------------------------
  // 9. EXTRA / SPECIAL CLASSES
  // ----------------------------------------------------
  static async requestExtraClass(
    data: {
      academicYearId: string;
      classId: string;
      sectionId: string;
      subjectId: string;
      facultyId: string;
      roomId: string;
      date: string;
      timeSlotId?: string;
      startTime: string;
      endTime: string;
      reason: string;
    },
    actorId: string,
    ipAddress?: string
  ) {
    // Check room collision on that date & time
    const existingRoom = await prisma.extraClassRequest.findFirst({
      where: {
        roomId: data.roomId,
        date: data.date,
        startTime: data.startTime,
        status: { in: ['PENDING', 'APPROVED'] },
      },
    });
    if (existingRoom) {
      throw new AppError('The selected room is already scheduled for an extra session at this time.', 409, 'ROOM_EXTRA_CLASS_CONFLICT');
    }

    const request = await prisma.extraClassRequest.create({
      data: {
        academicYearId: data.academicYearId,
        classId: data.classId,
        sectionId: data.sectionId,
        subjectId: data.subjectId,
        facultyId: data.facultyId,
        roomId: data.roomId,
        date: data.date,
        timeSlotId: data.timeSlotId || null,
        startTime: data.startTime,
        endTime: data.endTime,
        reason: data.reason,
        status: ExtraClassStatusEnum.PENDING,
        requestedByUserId: actorId,
      },
      include: {
        class: true,
        section: true,
        subject: true,
        room: true,
        faculty: { include: { user: true } },
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'EXTRA_CLASS_REQUESTED',
      entityType: 'ExtraClassRequest',
      entityId: request.id,
      afterState: request,
      ipAddress,
    });

    return request;
  }

  static async getExtraClassRequests(filters: {
    academicYearId?: string;
    status?: string;
    facultyId?: string;
  }) {
    const where: any = {};
    if (filters.academicYearId) where.academicYearId = filters.academicYearId;
    if (filters.status) where.status = filters.status;
    if (filters.facultyId) where.facultyId = filters.facultyId;

    return prisma.extraClassRequest.findMany({
      where,
      include: {
        class: true,
        section: true,
        subject: true,
        room: true,
        timeSlot: true,
        faculty: { include: { user: true } },
        requestedBy: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async reviewExtraClassRequest(
    id: string,
    action: 'APPROVED' | 'REJECTED',
    reviewNotes?: string,
    actorId?: string,
    ipAddress?: string
  ) {
    const req = await prisma.extraClassRequest.findUnique({ where: { id } });
    if (!req) {
      throw new AppError('Extra class request not found.', 404, 'EXTRA_CLASS_NOT_FOUND');
    }

    const updated = await prisma.extraClassRequest.update({
      where: { id },
      data: {
        status: action,
        reviewedByUserId: actorId || null,
        reviewNotes: reviewNotes || null,
        reviewedAt: new Date(),
      },
      include: {
        class: true,
        section: true,
        subject: true,
        room: true,
        faculty: { include: { user: true } },
      },
    });

    await AuditService.log({
      userId: actorId || 'SYSTEM',
      action: `EXTRA_CLASS_${action}`,
      entityType: 'ExtraClassRequest',
      entityId: id,
      beforeState: req,
      afterState: updated,
      ipAddress,
    });

    return updated;
  }

  // ----------------------------------------------------
  // 10. SUBSTITUTE FACULTY ASSIGNMENT
  // ----------------------------------------------------
  static async assignSubstituteFaculty(
    data: {
      timetableEntryId?: string;
      originalFacultyId: string;
      substituteFacultyId: string;
      date: string;
      classId: string;
      sectionId: string;
      subjectId: string;
      timeSlotId: string;
      roomId?: string;
      reason: string;
    },
    actorId: string,
    ipAddress?: string
  ) {
    if (data.originalFacultyId === data.substituteFacultyId) {
      throw new AppError('Original faculty and substitute faculty cannot be the same person.', 400, 'SAME_FACULTY');
    }

    const substitute = await prisma.faculty.findUnique({
      where: { id: data.substituteFacultyId },
      include: { user: true },
    });
    if (!substitute || substitute.status !== 'ACTIVE') {
      throw new AppError('Substitute faculty is invalid or inactive.', 400, 'INVALID_SUBSTITUTE');
    }

    // Check if substitute faculty is teaching another class at that time slot
    const regularTeachingClash = await prisma.timetableEntry.findFirst({
      where: {
        facultyId: data.substituteFacultyId,
        timeSlotId: data.timeSlotId,
        status: 'ACTIVE',
      },
    });
    if (regularTeachingClash) {
      throw new AppError(
        `Substitute faculty is already scheduled to teach another regular lecture at this period.`,
        409,
        'SUBSTITUTE_TEACHING_CLASH'
      );
    }

    // Check if substitute is already assigned to another substitute lecture on that date & slot
    const existingSub = await prisma.substituteFacultyAssignment.findFirst({
      where: {
        substituteFacultyId: data.substituteFacultyId,
        date: data.date,
        timeSlotId: data.timeSlotId,
        status: 'CONFIRMED',
      },
    });
    if (existingSub) {
      throw new AppError(
        'Substitute faculty is already allocated as a substitute for another class at this period.',
        409,
        'SUBSTITUTE_ALREADY_BOOKED'
      );
    }

    const assignment = await prisma.substituteFacultyAssignment.create({
      data: {
        timetableEntryId: data.timetableEntryId || null,
        originalFacultyId: data.originalFacultyId,
        substituteFacultyId: data.substituteFacultyId,
        date: data.date,
        classId: data.classId,
        sectionId: data.sectionId,
        subjectId: data.subjectId,
        timeSlotId: data.timeSlotId,
        roomId: data.roomId || null,
        reason: data.reason,
        assignedByUserId: actorId,
        status: SubstituteStatusEnum.CONFIRMED,
      },
      include: {
        originalFaculty: { include: { user: true } },
        substituteFaculty: { include: { user: true } },
        class: true,
        section: true,
        subject: true,
        timeSlot: true,
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'SUBSTITUTE_FACULTY_ASSIGNED',
      entityType: 'SubstituteFacultyAssignment',
      entityId: assignment.id,
      afterState: assignment,
      ipAddress,
    });

    return assignment;
  }

  static async getSubstituteAssignments(filters: {
    date?: string;
    classId?: string;
    facultyId?: string;
  }) {
    const where: any = {};
    if (filters.date) where.date = filters.date;
    if (filters.classId) where.classId = filters.classId;
    if (filters.facultyId) {
      where.OR = [
        { originalFacultyId: filters.facultyId },
        { substituteFacultyId: filters.facultyId },
      ];
    }

    return prisma.substituteFacultyAssignment.findMany({
      where,
      include: {
        originalFaculty: { include: { user: true } },
        substituteFaculty: { include: { user: true } },
        class: true,
        section: true,
        subject: true,
        timeSlot: true,
      },
      orderBy: { date: 'desc' },
    });
  }

  // ----------------------------------------------------
  // 11. DASHBOARDS
  // ----------------------------------------------------
  static async getFacultyAcademicDashboard(userId: string, academicYearId?: string) {
    const faculty = await prisma.faculty.findUnique({
      where: { userId },
      include: {
        coordinatorHistories: {
          where: { status: 'ACTIVE' },
          include: {
            section: { include: { class: true } },
          },
        },
      },
    });

    if (!faculty) {
      throw new AppError('Faculty profile not found for authenticated user.', 404, 'FACULTY_NOT_FOUND');
    }

    const whereTimetable: any = {
      facultyId: faculty.id,
      status: 'ACTIVE',
    };
    if (academicYearId) whereTimetable.academicYearId = academicYearId;

    const [timetableEntries, subjectAssignments, extraClasses, substituteLectures] = await Promise.all([
      prisma.timetableEntry.findMany({
        where: whereTimetable,
        include: {
          class: true,
          section: true,
          subject: true,
          room: true,
          timeSlot: true,
        },
        orderBy: [
          { dayOfWeek: 'asc' },
          { timeSlot: { sortOrder: 'asc' } },
        ],
      }),
      prisma.facultySubjectAssignment.findMany({
        where: { facultyId: faculty.id },
        include: {
          class: true,
          section: true,
          subject: true,
        },
      }),
      prisma.extraClassRequest.findMany({
        where: { facultyId: faculty.id },
        include: {
          class: true,
          section: true,
          subject: true,
          room: true,
        },
        orderBy: { date: 'desc' },
      }),
      prisma.substituteFacultyAssignment.findMany({
        where: { substituteFacultyId: faculty.id },
        include: {
          originalFaculty: { include: { user: true } },
          class: true,
          section: true,
          subject: true,
          timeSlot: true,
        },
        orderBy: { date: 'desc' },
      }),
    ]);

    return {
      faculty,
      isCoordinator: faculty.coordinatorHistories.length > 0,
      coordinatedSections: faculty.coordinatorHistories.map((c) => ({
        sectionId: c.sectionId,
        sectionName: c.section.name,
        className: c.section.class.name,
      })),
      subjectAssignments,
      timetableEntries,
      extraClasses,
      substituteLectures,
    };
  }

  // ----------------------------------------------------
  // 12. STUDENTS ADMISSION INTAKE & LIFECYCLE MANAGEMENT
  // ----------------------------------------------------
  static async admitStudent(
    data: {
      firstName: string;
      lastName: string;
      email: string;
      phone?: string;
      whatsAppNumber?: string;
      altPhone?: string;
      dateOfBirth?: string;
      gender?: string;
      bloodGroup?: string;
      address?: string;
      emergencyContact?: string;
      admissionNumber?: string;
      enrollmentNumber?: string;
      rollNumber?: string;
      academicYearId?: string;
      sectionId: string;
      previousSchool?: string;
      previousGrade?: string;
      previousScore?: string;
      photoUrl?: string;
      guardian: {
        fullName: string;
        relationship: string;
        phone: string;
        email?: string;
        occupation?: string;
        address?: string;
      };
    },
    actorId: string,
    ipAddress?: string
  ) {
    if (!data.guardian?.phone || data.guardian.phone.trim().length < 6) {
      throw new AppError(
        'Mandatory parent/guardian WhatsApp/mobile contact is required for student admission.',
        400,
        'GUARDIAN_PHONE_REQUIRED'
      );
    }

    const existingEmail = await prisma.user.findUnique({ where: { email: data.email.toLowerCase() } });
    if (existingEmail) {
      throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
    }

    const section = await prisma.section.findUnique({
      where: { id: data.sectionId },
      include: { class: { include: { academicYear: true } } },
    });
    if (!section || !section.isActive || !section.class.isActive) {
      throw new AppError('Invalid or inactive section selected for admission.', 404, 'SECTION_NOT_FOUND');
    }

    const academicYearId = data.academicYearId || section.class.academicYearId;

    // 1. Atomic permanent 5-digit Campus ID (with 99999 exhaustion guard & alert)
    const campusId = await generateNextCampusId(actorId);

    // 2. Atomic per-academic-year Enrollment Number (<Prefix><Sequence>)
    const targetYear = await prisma.academicYear.findUnique({ where: { id: academicYearId } });
    let finalEnrollmentNumber = data.enrollmentNumber?.trim();
    if (!finalEnrollmentNumber) {
      const generated = await generateNextEnrollmentNumber(academicYearId);
      finalEnrollmentNumber = generated.enrollmentNumber;
    }

    const initialPassword = crypto.randomBytes(12).toString('base64url') + 'Aa1!';
    const passwordHash = await hashPassword(initialPassword);

    const studentRole =
      (await prisma.role.findUnique({ where: { name: UserRoleEnum.STUDENT } })) ||
      (await prisma.role.findUnique({ where: { name: 'STUDENT' } }));

    const result = await prisma.$transaction(async (tx) => {
      const existingEnr = await tx.student.findFirst({
        where: { academicYearId, enrollmentNumber: finalEnrollmentNumber },
      });
      const existingYearEnr = await tx.studentAcademicEnrollment.findUnique({
        where: {
          academicYearId_enrollmentNumber: {
            academicYearId,
            enrollmentNumber: finalEnrollmentNumber,
          },
        },
      });
      if (existingEnr || existingYearEnr) {
        throw new AppError(
          `Enrollment number '${finalEnrollmentNumber}' is already in use for this academic year.`,
          409,
          'ENROLLMENT_NUM_EXISTS'
        );
      }

      const finalAdmissionNumber =
        data.admissionNumber?.trim() || `ADM-${targetYear?.name?.slice(0, 4) || new Date().getFullYear()}-${campusId}`;
      const existingAdm = await tx.student.findUnique({ where: { admissionNumber: finalAdmissionNumber } });
      if (existingAdm) {
        throw new AppError(`Student with admission number '${finalAdmissionNumber}' already exists.`, 409, 'ADMISSION_NUM_EXISTS');
      }

      const username = `std_${finalAdmissionNumber.toLowerCase().replace(/[^a-z0-9]/g, '')}`;

      const user = await tx.user.create({
        data: {
          email: data.email.toLowerCase(),
          username,
          passwordHash,
          firstName: data.firstName.trim(),
          lastName: data.lastName.trim(),
          phone: data.phone?.trim() || null,
          whatsAppNumber: data.whatsAppNumber?.trim() || null,
          altPhone: data.altPhone?.trim() || null,
          dob: data.dateOfBirth ? new Date(data.dateOfBirth) : null,
          gender: data.gender || null,
          address: data.address || null,
          userCategory: 'STUDENT',
          status: UserStatusEnum.ACTIVE,
          activeRole: 'STUDENT',
        },
      });

      if (studentRole) {
        await tx.userRole.create({
          data: {
            userId: user.id,
            roleId: studentRole.id,
            isPrimary: true,
            assignedBy: actorId,
          },
        });
      }

      const student = await tx.student.create({
        data: {
          userId: user.id,
          campusId,
          admissionNumber: finalAdmissionNumber,
          enrollmentNumber: finalEnrollmentNumber!,
          rollNumber: data.rollNumber || null,
          academicYearId,
          sectionId: data.sectionId,
          dateOfBirth: data.dateOfBirth ? new Date(data.dateOfBirth) : null,
          gender: data.gender || null,
          bloodGroup: data.bloodGroup || null,
          emergencyContact: data.emergencyContact || null,
          previousSchool: data.previousSchool || null,
          previousGrade: data.previousGrade || null,
          previousScore: data.previousScore || null,
          photoUrl: data.photoUrl || null,
          status: StudentStatusEnum.ACTIVE,
        },
      });

      await tx.guardian.create({
        data: {
          studentId: student.id,
          fullName: data.guardian.fullName.trim(),
          relationship: data.guardian.relationship || 'GUARDIAN',
          phone: data.guardian.phone.trim(),
          email: data.guardian.email?.trim() || null,
          occupation: data.guardian.occupation || null,
          address: data.guardian.address || null,
          isPrimary: true,
        },
      });

      await tx.studentAcademicEnrollment.create({
        data: {
          studentId: student.id,
          academicYearId,
          classId: section.classId,
          sectionId: section.id,
          enrollmentNumber: finalEnrollmentNumber!,
          status: 'ACTIVE',
          remarks: 'Initial Admission Enrollment',
        },
      });

      const validActor = actorId ? await tx.user.findUnique({ where: { id: actorId }, select: { id: true } }) : null;

      await tx.studentTransferLog.create({
        data: {
          studentId: student.id,
          toAcademicYearId: academicYearId,
          toClassId: section.classId,
          toSectionId: section.id,
          toStatus: StudentStatusEnum.ACTIVE,
          transferType: 'PROMOTION',
          reason: 'Initial admission & section allocation.',
          transferredByUserId: validActor ? validActor.id : null,
        },
      });

      return { user, student };
    });

    await AuditService.log({
      userId: actorId,
      action: 'STUDENT_ADMITTED',
      entityType: 'Student',
      entityId: result.student.id,
      afterState: {
        campusId: result.student.campusId,
        admissionNumber: result.student.admissionNumber,
        enrollmentNumber: result.student.enrollmentNumber,
        sectionId: data.sectionId,
        classId: section.classId,
      },
      ipAddress,
    });

    return result;
  }

  static async updateStudent(
    studentId: string,
    data: {
      firstName?: string;
      lastName?: string;
      phone?: string | null;
      whatsAppNumber?: string | null;
      altPhone?: string | null;
      dateOfBirth?: string | null;
      gender?: string | null;
      bloodGroup?: string | null;
      address?: string | null;
      emergencyContact?: string | null;
      rollNumber?: string | null;
    },
    actorId: string,
    ipAddress?: string
  ) {
    const existing = await prisma.student.findUnique({
      where: { id: studentId },
      include: { user: true },
    });
    if (!existing) {
      throw new AppError('Student record not found.', 404, 'STUDENT_NOT_FOUND');
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: existing.userId },
        data: {
          firstName: data.firstName !== undefined ? data.firstName.trim() : existing.user.firstName,
          lastName: data.lastName !== undefined ? data.lastName.trim() : existing.user.lastName,
          phone: data.phone !== undefined ? data.phone : existing.user.phone,
          whatsAppNumber: data.whatsAppNumber !== undefined ? data.whatsAppNumber : existing.user.whatsAppNumber,
          altPhone: data.altPhone !== undefined ? data.altPhone : existing.user.altPhone,
          dob: data.dateOfBirth !== undefined ? (data.dateOfBirth ? new Date(data.dateOfBirth) : null) : existing.user.dob,
          gender: data.gender !== undefined ? data.gender : existing.user.gender,
          address: data.address !== undefined ? data.address : existing.user.address,
        },
      });

      return tx.student.update({
        where: { id: studentId },
        data: {
          dateOfBirth: data.dateOfBirth !== undefined ? (data.dateOfBirth ? new Date(data.dateOfBirth) : null) : existing.dateOfBirth,
          gender: data.gender !== undefined ? data.gender : existing.gender,
          bloodGroup: data.bloodGroup !== undefined ? data.bloodGroup : existing.bloodGroup,
          emergencyContact: data.emergencyContact !== undefined ? data.emergencyContact : existing.emergencyContact,
          rollNumber: data.rollNumber !== undefined ? data.rollNumber : existing.rollNumber,
        },
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, whatsAppNumber: true, altPhone: true, address: true } },
          section: { include: { class: true } },
          guardians: true,
        },
      });
    });

    await AuditService.log({
      userId: actorId,
      action: 'STUDENT_UPDATED',
      entityType: 'Student',
      entityId: studentId,
      beforeState: { campusId: existing.campusId, firstName: existing.user.firstName, lastName: existing.user.lastName },
      afterState: data,
      ipAddress,
    });

    return updated;
  }

  static async updateGuardian(
    studentId: string,
    guardianId: string,
    data: {
      fullName?: string;
      relationship?: string;
      phone?: string;
      email?: string | null;
      occupation?: string | null;
      address?: string | null;
      isPrimary?: boolean;
    },
    actorId: string,
    ipAddress?: string
  ) {
    const guardian = await prisma.guardian.findFirst({
      where: { id: guardianId, studentId },
    });
    if (!guardian) {
      throw new AppError('Guardian record not found for this student.', 404, 'GUARDIAN_NOT_FOUND');
    }

    if (data.phone !== undefined && data.phone.trim().length < 6) {
      throw new AppError('Valid parent/guardian WhatsApp/mobile contact is required.', 400, 'INVALID_GUARDIAN_PHONE');
    }

    const updated = await prisma.guardian.update({
      where: { id: guardianId },
      data: {
        fullName: data.fullName !== undefined ? data.fullName.trim() : guardian.fullName,
        relationship: data.relationship !== undefined ? data.relationship : guardian.relationship,
        phone: data.phone !== undefined ? data.phone.trim() : guardian.phone,
        email: data.email !== undefined ? (data.email?.trim() || null) : guardian.email,
        occupation: data.occupation !== undefined ? data.occupation : guardian.occupation,
        address: data.address !== undefined ? data.address : guardian.address,
        isPrimary: data.isPrimary !== undefined ? data.isPrimary : guardian.isPrimary,
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'GUARDIAN_UPDATED',
      entityType: 'Guardian',
      entityId: guardianId,
      beforeState: guardian,
      afterState: updated,
      ipAddress,
    });

    return updated;
  }

  static async getStudents(query: {
    page?: number;
    limit?: number;
    search?: string;
    sectionId?: string;
    classId?: string;
    academicYearId?: string;
    status?: string;
  }) {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.status) where.status = query.status;
    if (query.sectionId) where.sectionId = query.sectionId;
    if (query.classId) where.section = { classId: query.classId };
    if (query.academicYearId) where.academicYearId = query.academicYearId;

    if (query.search) {
      const s = query.search.trim();
      const sSafe = s.replace(/[.*+?^${}()|[\]\\]/g, '').trim();
      const sDigits = s.replace(/[^0-9a-zA-Z]/g, '');
      where.OR = [
        { campusId: { contains: sSafe || s } },
        { admissionNumber: { contains: sSafe || s } },
        { enrollmentNumber: { contains: sSafe || s } },
        { rollNumber: { contains: sSafe || s } },
        { user: { firstName: { contains: sSafe || s } } },
        { user: { lastName: { contains: sSafe || s } } },
        { user: { email: { contains: sSafe || s } } },
        { user: { whatsAppNumber: s } },
        { user: { phone: s } },
        ...(sSafe
          ? [
              { user: { whatsAppNumber: { contains: sSafe } } },
              { user: { phone: { contains: sSafe } } },
              { guardians: { some: { phone: { contains: sSafe } } } },
              { guardians: { some: { fullName: { contains: sSafe } } } },
            ]
          : []),
        { guardians: { some: { phone: s } } },
        ...(sDigits.length >= 3
          ? [
              { user: { whatsAppNumber: { contains: sDigits } } },
              { user: { phone: { contains: sDigits } } },
              { guardians: { some: { phone: { contains: sDigits } } } },
            ]
          : []),
      ];
    }

    const [students, total] = await Promise.all([
      prisma.student.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              phone: true,
              whatsAppNumber: true,
              altPhone: true,
              address: true,
            },
          },
          academicYear: true,
          section: {
            include: {
              class: true,
            },
          },
          guardians: true,
        },
      }),
      prisma.student.count({ where }),
    ]);

    return {
      students,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  static async getStudentById(id: string) {
    const student = await prisma.student.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            phone: true,
            whatsAppNumber: true,
            altPhone: true,
            address: true,
            dob: true,
            gender: true,
          },
        },
        academicYear: true,
        section: {
          include: {
            class: true,
          },
        },
        guardians: true,
        academicEnrollments: {
          include: {
            academicYear: true,
            class: true,
            section: true,
          },
          orderBy: { startDate: 'desc' },
        },
        transferHistory: {
          orderBy: { effectiveDate: 'desc' },
        },
        documents: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!student) {
      throw new AppError('Student record not found.', 404, 'STUDENT_NOT_FOUND');
    }

    const attRecords = await prisma.studentAttendance.findMany({
      where: { studentId: student.id },
      select: { status: true },
    });
    const summary = calculateAttendanceSummary(attRecords);

    return {
      ...student,
      attendanceSummary: {
        present: summary.presentCount,
        bypass: summary.academicBypassCount,
        absent: summary.absentCount,
        totalMarked: summary.totalSessions,
        attendancePercentage: summary.attendancePercentage,
      },
    };
  }

  static async transferStudent(params: {
    studentId: string;
    toAcademicYearId?: string;
    toClassId?: string;
    toSectionId: string;
    transferType: string;
    reason: string;
    actorId: string;
    ipAddress?: string;
  }) {
    const student = await prisma.student.findUnique({
      where: { id: params.studentId },
      include: { section: true },
    });

    if (!student) {
      throw new AppError('Student record not found.', 404, 'STUDENT_NOT_FOUND');
    }

    if ([StudentStatusEnum.LEFT_INSTITUTION, StudentStatusEnum.GRADUATED, StudentStatusEnum.ARCHIVED].includes(student.status as any)) {
      throw new AppError(
        `Student status is '${student.status}'. Exited or archived students cannot be enrolled or promoted.`,
        400,
        'STUDENT_EXITED'
      );
    }

    const newSection = await prisma.section.findUnique({
      where: { id: params.toSectionId },
      include: { class: true },
    });

    if (!newSection || !newSection.isActive || !newSection.class.isActive) {
      throw new AppError('Destination section or class is invalid or inactive.', 404, 'SECTION_NOT_FOUND');
    }

    const fromSectionId = student.sectionId;
    const fromClassId = student.section?.classId;
    const fromYearId = student.academicYearId;

    const toYearId = params.toAcademicYearId || newSection.class.academicYearId;

    let newEnrollmentNumber = student.enrollmentNumber;
    if (toYearId && toYearId !== fromYearId) {
      const gen = await generateNextEnrollmentNumber(toYearId);
      newEnrollmentNumber = gen.enrollmentNumber;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const prevEnrollment = await tx.studentAcademicEnrollment.findFirst({
        where: { studentId: student.id, status: 'ACTIVE' },
        orderBy: { startDate: 'desc' },
      });

      if (prevEnrollment) {
        await tx.studentAcademicEnrollment.updateMany({
          where: { studentId: student.id, status: 'ACTIVE' },
          data: {
            status: toYearId && toYearId !== fromYearId ? 'PROMOTED' : 'TRANSFERRED',
            endDate: new Date(),
          },
        });
      }

      // Campus ID NEVER changes on promotion or section transfer
      const s = await tx.student.update({
        where: { id: student.id },
        data: {
          sectionId: newSection.id,
          academicYearId: toYearId,
          enrollmentNumber: newEnrollmentNumber,
          status: StudentStatusEnum.ACTIVE,
        },
      });

      if (toYearId && newEnrollmentNumber) {
        await tx.studentAcademicEnrollment.create({
          data: {
            studentId: student.id,
            academicYearId: toYearId,
            classId: newSection.classId,
            sectionId: newSection.id,
            enrollmentNumber: newEnrollmentNumber,
            status: 'ACTIVE',
            promotedFromId: prevEnrollment?.id || null,
            remarks: params.reason,
          },
        });
      }

      const validActor = params.actorId ? await tx.user.findUnique({ where: { id: params.actorId }, select: { id: true } }) : null;

      await tx.studentTransferLog.create({
        data: {
          studentId: student.id,
          fromAcademicYearId: fromYearId,
          toAcademicYearId: toYearId,
          fromClassId: fromClassId,
          toClassId: newSection.classId,
          fromSectionId,
          toSectionId: newSection.id,
          fromStatus: student.status,
          toStatus: StudentStatusEnum.ACTIVE,
          transferType: params.transferType || StudentTransferTypeEnum.SECTION_TRANSFER,
          reason: params.reason,
          transferredByUserId: validActor ? validActor.id : null,
        },
      });

      return s;
    });

    await AuditService.log({
      userId: params.actorId,
      action: `STUDENT_${params.transferType || 'TRANSFER'}`,
      entityType: 'Student',
      entityId: student.id,
      beforeState: { sectionId: fromSectionId, classId: fromClassId, academicYearId: fromYearId, enrollmentNumber: student.enrollmentNumber },
      afterState: { sectionId: newSection.id, classId: newSection.classId, academicYearId: toYearId, enrollmentNumber: newEnrollmentNumber, campusId: student.campusId },
      ipAddress: params.ipAddress,
    });

    return updated;
  }

  static async updateStudentStatus(params: {
    studentId: string;
    status: string;
    reason: string;
    actorId: string;
    ipAddress?: string;
  }) {
    const validStatuses = Object.values(StudentStatusEnum);
    if (!validStatuses.includes(params.status as any)) {
      throw new AppError(`Invalid student status: ${params.status}`, 400, 'INVALID_STATUS');
    }

    const student = await prisma.student.findUnique({
      where: { id: params.studentId },
      include: { section: true },
    });

    if (!student) {
      throw new AppError('Student not found.', 404, 'STUDENT_NOT_FOUND');
    }

    const oldStatus = student.status;
    const newStatus = params.status;
    const isExited = [
      StudentStatusEnum.LEFT_INSTITUTION,
      StudentStatusEnum.GRADUATED,
      StudentStatusEnum.ARCHIVED,
    ].includes(newStatus as any);

    await prisma.$transaction(async (tx) => {
      await tx.student.update({
        where: { id: student.id },
        data: {
          status: newStatus,
          sectionId: isExited ? null : student.sectionId,
        },
      });

      if (isExited || newStatus === StudentStatusEnum.INACTIVE || newStatus === StudentStatusEnum.SUSPENDED) {
        await tx.studentAcademicEnrollment.updateMany({
          where: { studentId: student.id, status: 'ACTIVE' },
          data: { status: newStatus, endDate: new Date() },
        });
        await tx.user.update({
          where: { id: student.userId },
          data: { status: UserStatusEnum.INACTIVE },
        });
      } else if (newStatus === StudentStatusEnum.ACTIVE) {
        await tx.user.update({
          where: { id: student.userId },
          data: { status: UserStatusEnum.ACTIVE },
        });
      }

      const validActor = params.actorId ? await tx.user.findUnique({ where: { id: params.actorId }, select: { id: true } }) : null;

      await tx.studentTransferLog.create({
        data: {
          studentId: student.id,
          fromAcademicYearId: student.academicYearId,
          toAcademicYearId: student.academicYearId,
          fromClassId: student.section?.classId,
          toClassId: student.section?.classId,
          fromSectionId: student.sectionId,
          toSectionId: isExited ? null : student.sectionId,
          fromStatus: oldStatus,
          toStatus: newStatus,
          transferType: StudentTransferTypeEnum.STATUS_CHANGE,
          reason: params.reason || `Status updated from ${oldStatus} to ${newStatus}`,
          transferredByUserId: validActor ? validActor.id : null,
        },
      });
    });

    await AuditService.log({
      userId: params.actorId,
      action: 'STUDENT_STATUS_CHANGED',
      entityType: 'Student',
      entityId: student.id,
      beforeState: { status: oldStatus },
      afterState: { status: newStatus, reason: params.reason },
      ipAddress: params.ipAddress,
    });

    return { message: `Student status successfully updated to ${newStatus}.`, status: newStatus };
  }

  static async uploadDocument(params: {
    studentId: string;
    docType: string;
    title: string;
    fileUrl: string;
    fileSize?: number;
    mimeType?: string;
    actorId: string;
    ipAddress?: string;
  }) {
    const student = await prisma.student.findUnique({ where: { id: params.studentId } });
    if (!student) {
      throw new AppError('Student not found.', 404, 'STUDENT_NOT_FOUND');
    }

    const doc = await prisma.studentDocument.create({
      data: {
        studentId: params.studentId,
        docType: params.docType,
        title: params.title,
        fileUrl: params.fileUrl,
        fileSize: params.fileSize || null,
        mimeType: params.mimeType || 'application/pdf',
        uploadedByUserId: params.actorId,
      },
    });

    await AuditService.log({
      userId: params.actorId,
      action: 'STUDENT_DOCUMENT_UPLOADED',
      entityType: 'StudentDocument',
      entityId: doc.id,
      afterState: { docType: params.docType, title: params.title },
      ipAddress: params.ipAddress,
    });

    return doc;
  }

  static async getStudentDocumentWithAccessCheck(
    studentId: string,
    docId: string,
    actor: { id: string; email?: string; activeRole: string; roles?: string[] }
  ) {
    const doc = await prisma.studentDocument.findFirst({
      where: { id: docId, studentId },
      include: {
        student: {
          include: {
            section: true,
            guardians: true,
            guardianRelationships: true,
          },
        },
      },
    });
    if (!doc) {
      throw new AppError('Student document not found.', 404, 'DOCUMENT_NOT_FOUND');
    }

    const roles = actor.roles && actor.roles.length > 0 ? actor.roles : [actor.activeRole];
    const isAdminOrOffice = roles.includes(UserRoleEnum.SUPER_ADMIN) || roles.includes(UserRoleEnum.OFFICE_ADMIN);

    if (!isAdminOrOffice) {
      const isSelfStudent = doc.student.userId === actor.id;
      const isLinkedParent =
        doc.student.guardianRelationships.some((r) => r.guardianUserId === actor.id) ||
        (!!actor.email && doc.student.guardians.some((g) => g.email?.toLowerCase() === actor.email?.toLowerCase()));

      let isAssignedFaculty = false;
      if (roles.includes(UserRoleEnum.FACULTY) && doc.student.sectionId) {
        const faculty = await prisma.faculty.findUnique({ where: { userId: actor.id }, select: { id: true } });
        if (faculty) {
          const [coord, subj] = await Promise.all([
            prisma.classCoordinatorHistory.findFirst({
              where: { sectionId: doc.student.sectionId, facultyId: faculty.id, status: 'ACTIVE' },
            }),
            prisma.facultySubjectAssignment.findFirst({
              where: { facultyId: faculty.id, OR: [{ sectionId: doc.student.sectionId }, { classId: doc.student.section?.classId || '' }] },
            }),
          ]);
          isAssignedFaculty = Boolean(coord || subj);
        }
      }

      if (!isSelfStudent && !isLinkedParent && !isAssignedFaculty) {
        throw new AppError('You are not authorized to access this student document.', 403, 'FORBIDDEN_DOCUMENT_ACCESS');
      }
    }

    return doc;
  }
}
