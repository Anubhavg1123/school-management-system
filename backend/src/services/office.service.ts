import { prisma } from '../prisma';
import { AppError } from '../middleware/errorHandler';
import crypto from 'crypto';
import { hashPassword } from '../utils/password';
import { generateNextCampusId, generateNextEnrollmentNumber } from '../utils/id-generator';
import { FeeService } from './fee.service';

export interface CreateStudentMasterPayload {
  firstName: string;
  lastName: string;
  email: string;
  dob?: string;
  gender?: string;
  address?: string;
  guardianName: string;
  guardianRelationship: string;
  guardianWhatsAppNumber: string; // MANDATORY parent/guardian WhatsApp
  guardianAltPhone?: string;
  guardianEmail?: string;
  admissionNumber?: string;
  enrollmentNumber?: string;
  sectionId: string;
  academicYearId?: string;
}

export class OfficeService {
  /**
   * 1. Real-Time Central Office Dashboard KPIs
   */
  static async getOfficeDashboardMetrics() {
    const totalStudents = await prisma.student.count();
    const activeStudents = await prisma.student.count({ where: { status: 'ACTIVE' } });
    const leftStudents = await prisma.student.count({ where: { status: 'LEFT_INSTITUTION' } });
    const pendingAdmissions = await prisma.student.count({ where: { status: 'PENDING_ADMISSION' } });

    const pendingUserApprovals = await prisma.registrationRequest.count({
      where: { status: 'PENDING' },
    });

    const feeAssignments = await prisma.studentFeeAssignment.findMany({
      select: { netPayableAmount: true, totalPaidAmount: true },
    });
    let feesDue = 0;
    let feesCollected = 0;
    for (const f of feeAssignments) {
      feesDue += f.netPayableAmount;
      feesCollected += f.totalPaidAmount;
    }
    const outstandingFees = Math.max(0, feesDue - feesCollected);

    return {
      totalStudents,
      activeStudents,
      leftStudents,
      pendingAdmissions,
      pendingUserApprovals,
      feesDue,
      feesCollected,
      outstandingFees,
    };
  }

  /**
   * 2. Student Admission Intake & Master Registration (Mandatory Parent WhatsApp Verification)
   */
  static async createStudentMaster(creatorUserId: string, payload: CreateStudentMasterPayload) {
    // Parent WhatsApp number is MANDATORY according to requirements
    if (!payload.guardianWhatsAppNumber || payload.guardianWhatsAppNumber.trim().length < 5) {
      throw new AppError(
        'Parent/Guardian WhatsApp number is mandatory for student admission intake.',
        400,
        'MANDATORY_PARENT_WHATSAPP_REQUIRED'
      );
    }

    // Resolve or create user account for student
    const normalizedEmail = payload.email.toLowerCase().trim();
    const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existingUser) {
      throw new AppError(`User with email '${normalizedEmail}' already exists.`, 409);
    }

    // Resolve Academic Year from section or active year
    let academicYearId = payload.academicYearId;
    let resolvedSection: any = null;
    if (payload.sectionId) {
      resolvedSection = await prisma.section.findUnique({
        where: { id: payload.sectionId },
        include: { class: true },
      });
      if (!resolvedSection || !resolvedSection.isActive || !resolvedSection.class?.isActive) {
        throw new AppError('Selected Class or Section is not found or is inactive.', 400, 'INVALID_SECTION');
      }
      if (!academicYearId && resolvedSection.class?.academicYearId) {
        academicYearId = resolvedSection.class.academicYearId;
      }
    }
    if (!academicYearId) {
      const currentYear = await prisma.academicYear.findFirst({ where: { isCurrent: true } });
      academicYearId = currentYear?.id;
    }

    // Atomically generate permanent 5-digit Campus ID & academic-year Enrollment Number
    const campusId = await generateNextCampusId(creatorUserId);
    let finalEnrollmentNumber = payload.enrollmentNumber?.trim() || '';
    if (!finalEnrollmentNumber && academicYearId) {
      const generated = await generateNextEnrollmentNumber(academicYearId);
      finalEnrollmentNumber = generated.enrollmentNumber;
    } else if (!finalEnrollmentNumber) {
      finalEnrollmentNumber = `ENR-${campusId}`;
    }

    const tempPasswordHash = await hashPassword(crypto.randomBytes(16).toString('hex') + 'Aa1!');
    const studentRole = await prisma.role.findUnique({ where: { name: 'STUDENT' } });

    // Create user & student in database transaction
    const student = await prisma.$transaction(async (tx) => {
      let finalAdmissionNumber = payload.admissionNumber?.trim() || `ADM-${campusId}`;
      let admExisting = await tx.student.findUnique({ where: { admissionNumber: finalAdmissionNumber } });
      let admSuffix = 1;
      while (admExisting) {
        finalAdmissionNumber = `ADM-${campusId}-${admSuffix++}`;
        admExisting = await tx.student.findUnique({ where: { admissionNumber: finalAdmissionNumber } });
      }

      let enrExisting = await tx.student.findFirst({ where: { enrollmentNumber: finalEnrollmentNumber } });
      let enrSuffix = 1;
      const baseEnr = finalEnrollmentNumber;
      while (enrExisting) {
        finalEnrollmentNumber = `${baseEnr}-${enrSuffix++}`;
        enrExisting = await tx.student.findFirst({ where: { enrollmentNumber: finalEnrollmentNumber } });
      }

      const username = `stu_${campusId}_${Date.now().toString(36).slice(-4)}`;
      const user = await tx.user.create({
        data: {
          email: normalizedEmail,
          username,
          passwordHash: tempPasswordHash,
          firstName: payload.firstName,
          lastName: payload.lastName,
          whatsAppNumber: payload.guardianWhatsAppNumber,
          address: payload.address || null,
          dob: payload.dob ? new Date(payload.dob) : null,
          gender: payload.gender || null,
          userCategory: 'STUDENT',
          status: 'ACTIVE',
          activeRole: 'STUDENT',
        },
      });

      if (studentRole) {
        await tx.userRole.create({
          data: { userId: user.id, roleId: studentRole.id, isPrimary: true },
        });
      }

      const std = await tx.student.create({
        data: {
          userId: user.id,
          campusId,
          admissionNumber: finalAdmissionNumber,
          enrollmentNumber: finalEnrollmentNumber,
          sectionId: payload.sectionId,
          academicYearId: academicYearId || null,
          dateOfBirth: payload.dob ? new Date(payload.dob) : null,
          gender: payload.gender || null,
          status: 'ACTIVE',
          guardians: {
            create: [
              {
                fullName: payload.guardianName,
                relationship: payload.guardianRelationship,
                phone: payload.guardianWhatsAppNumber,
                email: payload.guardianEmail || null,
                isPrimary: true,
              },
            ],
          },
        },
        include: {
          user: true,
          guardians: true,
          section: { include: { class: true } },
        },
      });

      if (academicYearId && resolvedSection?.classId) {
        await tx.studentAcademicEnrollment.create({
          data: {
            studentId: std.id,
            academicYearId,
            classId: resolvedSection.classId,
            sectionId: payload.sectionId,
            enrollmentNumber: finalEnrollmentNumber,
            status: 'ACTIVE',
          },
        });
      }

      return std;
    });

    await prisma.auditLog.create({
      data: {
        userId: creatorUserId,
        action: 'STUDENT_MASTER_CREATED',
        entityType: 'Student',
        entityId: student.id,
        afterState: JSON.stringify({ campusId: student.campusId, admissionNumber: student.admissionNumber, enrollmentNumber: student.enrollmentNumber, email: payload.email }),
      },
    });

    return student;
  }

  /**
   * 3. Student Status Management (Transitions e.g. ACTIVE -> LEFT_INSTITUTION)
   * Prevents future attendance and academic sessions without deleting historical data.
   */
  static async updateStudentStatus(
    operatorUserId: string,
    studentId: string,
    newStatus: string,
    reason: string
  ) {
    const student = await prisma.student.findUnique({
      where: { id: studentId },
      include: { user: true },
    });

    if (!student) {
      throw new AppError('Student not found.', 404);
    }

    const previousStatus = student.status;

    // Update status while preserving all historical records
    const updated = await prisma.$transaction(async (tx) => {
      const std = await tx.student.update({
        where: { id: studentId },
        data: { status: newStatus },
      });

      // Also update user account status if LEFT_INSTITUTION or SUSPENDED
      if (newStatus === 'LEFT_INSTITUTION' || newStatus === 'SUSPENDED') {
        await tx.user.update({
          where: { id: student.userId },
          data: { status: 'INACTIVE' },
        });
      }

      await tx.studentTransferLog.create({
        data: {
          studentId,
          fromStatus: previousStatus,
          toStatus: newStatus,
          transferType: 'STATUS_CHANGE',
          reason: reason || 'Office status update',
          transferredByUserId: operatorUserId,
        },
      });

      return std;
    });

    await prisma.auditLog.create({
      data: {
        userId: operatorUserId,
        action: 'STUDENT_STATUS_UPDATED',
        entityType: 'Student',
        entityId: studentId,
        beforeState: JSON.stringify({ status: previousStatus }),
        afterState: JSON.stringify({ status: newStatus, reason }),
      },
    });

    return updated;
  }

  /**
   * 4. Student Document Vault
   */
  static async uploadStudentDocument(
    operatorUserId: string,
    studentId: string,
    payload: { docType: string; title: string; fileUrl: string; fileSize?: number; mimeType?: string }
  ) {
    const student = await prisma.student.findUnique({ where: { id: studentId } });
    if (!student) throw new AppError('Student not found.', 404);

    const doc = await prisma.studentDocument.create({
      data: {
        studentId,
        docType: payload.docType,
        title: payload.title,
        fileUrl: payload.fileUrl,
        fileSize: payload.fileSize || null,
        mimeType: payload.mimeType || null,
        uploadedByUserId: operatorUserId,
      },
    });

    return doc;
  }

  /**
   * 5. Record Payment & Generate Official Receipt
   */
  static async recordFeePayment(
    operatorUserId: string,
    payload: {
      studentId: string;
      studentFeeAssignmentId: string;
      amount: number;
      paymentMethod: string; // CASH, BANK_TRANSFER, ONLINE, CHEQUE
      transactionRef?: string;
      remarks?: string;
    }
  ) {
    return FeeService.collectPayment({
      studentId: payload.studentId,
      feeAssignmentId: payload.studentFeeAssignmentId,
      amount: payload.amount,
      paymentMethod: payload.paymentMethod,
      transactionReference: payload.transactionRef,
      notes: payload.remarks,
      receivedByUserId: operatorUserId,
    });
  }
}
