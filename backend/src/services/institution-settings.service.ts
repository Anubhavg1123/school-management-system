import { prisma } from '../prisma';
import { AppError } from '../middleware/errorHandler';
import { generateNextEnrollmentNumber } from '../utils/id-generator';

export interface UpdateInstitutionSettingsPayload {
  institutionName?: string;
  logoUrl?: string;
  address?: string;
  contactPhone?: string;
  contactEmail?: string;
  activeAcademicYearId?: string;
  attendanceThresholdPercent?: number;
  attendanceSubmissionWindowMins?: number;
  visitorMaxHoursAlert?: number;
  currencySymbol?: string;
  dateFormat?: string;
  timezone?: string;
}

export class InstitutionSettingsService {
  /**
   * 1. Get Institution Settings Singleton
   */
  static async getSettings() {
    let settings = await prisma.institutionSettings.findFirst({
      include: { activeAcademicYear: true },
    });

    if (!settings) {
      settings = await prisma.institutionSettings.create({
        data: {
          institutionName: 'St. Lawrence Educational Academy',
          address: '100 Campus Avenue, Knowledge City',
          contactPhone: '+91 98765 43210',
          contactEmail: 'principal@school.edu',
        },
        include: { activeAcademicYear: true },
      });
    }

    return settings;
  }

  /**
   * 2. Update Institution Settings
   */
  static async updateSettings(operatorUserId: string, payload: UpdateInstitutionSettingsPayload) {
    const existing = await this.getSettings();

    const updated = await prisma.institutionSettings.update({
      where: { id: existing.id },
      data: {
        ...payload,
        updatedAt: new Date(),
      },
      include: { activeAcademicYear: true },
    });

    // If activeAcademicYearId was updated, update isCurrent flag on AcademicYear
    if (payload.activeAcademicYearId) {
      await prisma.academicYear.updateMany({ data: { isCurrent: false } });
      await prisma.academicYear.update({
        where: { id: payload.activeAcademicYearId },
        data: { isCurrent: true },
      });
    }

    await prisma.auditLog.create({
      data: {
        userId: operatorUserId,
        action: 'INSTITUTION_SETTINGS_UPDATED',
        entityType: 'InstitutionSettings',
        entityId: updated.id,
        afterState: JSON.stringify(payload),
      },
    });

    return updated;
  }

  /**
   * 3. Year-End Student Batch Promotion (Class A -> Class B for New Academic Year)
   * Preserves historical class/attendance/fee records and creates new enrollment context.
   */
  static async promoteStudentsBatch(
    operatorUserId: string,
    payload: {
      fromAcademicYearId: string;
      toAcademicYearId: string;
      fromClassId: string;
      toClassId: string;
      remarks?: string;
    }
  ) {
    const fromClass = await prisma.class.findUnique({ where: { id: payload.fromClassId } });
    const toClass = await prisma.class.findUnique({ where: { id: payload.toClassId } });

    if (!fromClass || !toClass) {
      throw new AppError('From-Class or To-Class not found.', 404);
    }

    if (!toClass.isActive) {
      throw new AppError(`Destination class '${toClass.name}' is inactive and cannot receive promoted students.`, 400, 'CLASS_INACTIVE');
    }

    if (payload.fromAcademicYearId === payload.toAcademicYearId && payload.fromClassId === payload.toClassId) {
      throw new AppError('Source and destination class/year cannot be identical for promotion.', 400, 'INVALID_PROMOTION_TARGET');
    }

    // Fetch active students in fromClass
    const studentsToPromote = await prisma.student.findMany({
      where: { section: { classId: payload.fromClassId }, status: 'ACTIVE' },
      include: { section: true },
      orderBy: { campusId: 'asc' },
    });

    if (studentsToPromote.length === 0) {
      throw new AppError(`No active students found in Class '${fromClass.name}' to promote.`, 400);
    }

    // Find active section in target class
    const targetSection = await prisma.section.findFirst({
      where: { classId: payload.toClassId, isActive: true },
      orderBy: { name: 'asc' },
    });

    if (!targetSection) {
      throw new AppError(`No active target section configured in Class '${toClass.name}'.`, 400);
    }

    // Pre-generate sequential academic-year enrollment numbers if promoting into a different academic year
    const assignments: Array<{ studentId: string; fromSectionId: string | null; fromYearId: string | null; newEnrollmentNumber: string; promotedFromEnrollmentId?: string }> = [];
    for (const st of studentsToPromote) {
      let newEnrollmentNumber = st.enrollmentNumber || '';
      if (payload.toAcademicYearId !== st.academicYearId || !newEnrollmentNumber) {
        const gen = await generateNextEnrollmentNumber(payload.toAcademicYearId);
        newEnrollmentNumber = gen.enrollmentNumber;
      }
      assignments.push({
        studentId: st.id,
        fromSectionId: st.sectionId,
        fromYearId: st.academicYearId,
        newEnrollmentNumber,
      });
    }

    const validActor = operatorUserId
      ? await prisma.user.findUnique({ where: { id: operatorUserId }, select: { id: true } })
      : null;

    const promotion = await prisma.$transaction(async (tx) => {
      for (const item of assignments) {
        // Mark existing active enrollment rows as PROMOTED while preserving historical record
        const prevActive = await tx.studentAcademicEnrollment.findFirst({
          where: { studentId: item.studentId, status: 'ACTIVE' },
          orderBy: { startDate: 'desc' },
        });
        if (prevActive) {
          await tx.studentAcademicEnrollment.updateMany({
            where: { studentId: item.studentId, status: 'ACTIVE' },
            data: { status: 'PROMOTED', endDate: new Date() },
          });
        }

        await tx.student.update({
          where: { id: item.studentId },
          data: {
            sectionId: targetSection.id,
            academicYearId: payload.toAcademicYearId,
            enrollmentNumber: item.newEnrollmentNumber,
          },
        });

        await tx.studentAcademicEnrollment.create({
          data: {
            studentId: item.studentId,
            academicYearId: payload.toAcademicYearId,
            classId: payload.toClassId,
            sectionId: targetSection.id,
            enrollmentNumber: item.newEnrollmentNumber,
            status: 'ACTIVE',
            promotedFromId: prevActive?.id || null,
            remarks: payload.remarks || `Batch promoted from ${fromClass.name} to ${toClass.name}`,
          },
        });

        await tx.studentTransferLog.create({
          data: {
            studentId: item.studentId,
            fromAcademicYearId: item.fromYearId,
            toAcademicYearId: payload.toAcademicYearId,
            fromClassId: payload.fromClassId,
            toClassId: payload.toClassId,
            fromSectionId: item.fromSectionId,
            toSectionId: targetSection.id,
            fromStatus: 'ACTIVE',
            toStatus: 'ACTIVE',
            transferType: 'PROMOTION',
            reason: payload.remarks || `Batch promoted from ${fromClass.name} to ${toClass.name}`,
            transferredByUserId: validActor?.id || null,
          },
        });
      }

      const promo = await tx.academicYearPromotion.create({
        data: {
          fromAcademicYearId: payload.fromAcademicYearId,
          toAcademicYearId: payload.toAcademicYearId,
          fromClassId: payload.fromClassId,
          toClassId: payload.toClassId,
          promotedByUserId: operatorUserId,
          studentCount: studentsToPromote.length,
          remarks: payload.remarks || `Batch promoted from ${fromClass.name} to ${toClass.name}`,
        },
      });

      return promo;
    });

    await prisma.auditLog.create({
      data: {
        userId: operatorUserId,
        action: 'BATCH_STUDENT_PROMOTION',
        entityType: 'AcademicYearPromotion',
        entityId: promotion.id,
        afterState: JSON.stringify({
          promotedCount: studentsToPromote.length,
          fromClass: fromClass.name,
          toClass: toClass.name,
        }),
      },
    });

    return {
      promotion,
      promotedStudentCount: studentsToPromote.length,
      fromClassName: fromClass.name,
      toClassName: toClass.name,
    };
  }
}
