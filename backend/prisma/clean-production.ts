import { PrismaClient } from '@prisma/client';
import { runCleanSchoolSeed } from './seed';

const prisma = new PrismaClient();

const PRESERVED_STAFF_EMAILS = [
  'anubhavgoraguddi@gmail.com',
  'dhanush@gmail.com',
];

async function cleanProduction() {
  console.log('Starting SAFE Production Cleanup (preserving real accounts, system roles, and settings)...');

  // Tier 1: Leaf operational, audit, notification & transactional child records
  await Promise.all([
    prisma.timetableAuditLog.deleteMany({}),
    prisma.studentAcademicEnrollment.deleteMany({}),
    prisma.studentAttendanceCorrection.deleteMany({}),
    prisma.studentAttendance.deleteMany({}),
    prisma.academicBypassRequest.deleteMany({}),
    prisma.attendanceCorrection.deleteMany({}),
    prisma.attendanceAnomaly.deleteMany({}),
    prisma.attendance.deleteMany({}),
    prisma.assignmentAttachment.deleteMany({}),
    prisma.assignmentTarget.deleteMany({}),
    prisma.classAnnouncement.deleteMany({}),
    prisma.marksCorrectionRequest.deleteMany({}),
    prisma.studentMarks.deleteMany({}),
    prisma.examAttendance.deleteMany({}),
    prisma.examEligibility.deleteMany({}),
    prisma.studentResultSubjectDetail.deleteMany({}),
    prisma.studentResultSnapshot.deleteMany({}),
    prisma.substituteFacultyAssignment.deleteMany({}),
    prisma.extraClassRequest.deleteMany({}),
    prisma.facultyAvailability.deleteMany({}),
    prisma.facultyLeave.deleteMany({}),
    prisma.classCoordinatorHistory.deleteMany({}),
    prisma.facultySubjectAssignment.deleteMany({}),
    prisma.classSubject.deleteMany({}),
  ]);

  // Tier 2: Fee receipts, installments, student documents, fleet logs, communications & workflows
  await Promise.all([
    prisma.attendanceSlot.deleteMany({}),
    prisma.assignment.deleteMany({}),
    prisma.examinationSubject.deleteMany({}),
    prisma.examinationClass.deleteMany({}),
    prisma.examination.deleteMany({}),
    prisma.timetableEntry.deleteMany({}),
    prisma.timeSlot.deleteMany({}),
    prisma.receipt.deleteMany({}),
    prisma.refund.deleteMany({}),
    prisma.payment.deleteMany({}),
    prisma.feeInstallment.deleteMany({}),
    prisma.feeDiscount.deleteMany({}),
    prisma.studentFeeItem.deleteMany({}),
    prisma.studentFeeAssignment.deleteMany({}),
    prisma.feeStructureItem.deleteMany({}),
    prisma.feeStructure.deleteMany({}),
    prisma.feeCategory.deleteMany({}),
    prisma.guardianStudentRelationship.deleteMany({}),
    prisma.guardianCommunicationPreference.deleteMany({}),
    prisma.guardian.deleteMany({}),
    prisma.studentProfileUpdateRequest.deleteMany({}),
    prisma.studentLeaveRequest.deleteMany({}),
    prisma.studentDocument.deleteMany({}),
    prisma.studentTransferLog.deleteMany({}),
    prisma.studentExitChecklist.deleteMany({}),
    prisma.alumniProfile.deleteMany({}),
  ]);

  // Tier 3: Fleet, visitors, notifications, smart operations & intelligence
  await Promise.all([
    prisma.vehicleKmLog.deleteMany({}),
    prisma.fuelRecord.deleteMany({}),
    prisma.vehicleMaintenance.deleteMany({}),
    prisma.vehicleAssignmentHistory.deleteMany({}),
    prisma.facultyVehicleRegistration.deleteMany({}),
    prisma.vehicle.deleteMany({}),
    prisma.visitorEntryExit.deleteMany({}),
    prisma.visitorPreRegistration.deleteMany({}),
    prisma.visitor.deleteMany({}),
    prisma.campusVehicleLog.deleteMany({}),
    prisma.notificationDelivery.deleteMany({}),
    prisma.notificationEventLog.deleteMany({}),
    prisma.notificationEvent.deleteMany({}),
    prisma.notification.deleteMany({}),
    prisma.noticeAcknowledgment.deleteMany({}),
    prisma.noticeTarget.deleteMany({}),
    prisma.notice.deleteMany({}),
    prisma.pushSubscription.deleteMany({}),
    prisma.webhookLog.deleteMany({}),
    prisma.supportTicketComment.deleteMany({}),
    prisma.supportTicket.deleteMany({}),
    prisma.dataImportRow.deleteMany({}),
    prisma.dataImportLog.deleteMany({}),
    prisma.emergencyAlert.deleteMany({}),
    prisma.campusStatusLog.deleteMany({}),
    prisma.studentCaseAction.deleteMany({}),
    prisma.studentCase.deleteMany({}),
  ]);

  // Tier 4: Phase 17 workflows, governance, student/class/section/subject hierarchy & registrations
  await Promise.all([
    prisma.genericApprovalHistory.deleteMany({}),
    prisma.genericApprovalRequest.deleteMany({}),
    prisma.approvalDelegation.deleteMany({}),
    prisma.eventRegistration.deleteMany({}),
    prisma.institutionalCalendarEvent.deleteMany({}),
    prisma.parentTeacherMeetingBooking.deleteMany({}),
    prisma.parentTeacherMeetingSlot.deleteMany({}),
    prisma.staffOnboardingChecklist.deleteMany({}),
    prisma.staffExitHandover.deleteMany({}),
    prisma.assetAssignmentHistory.deleteMany({}),
    prisma.assetMaintenanceLog.deleteMany({}),
    prisma.institutionalAsset.deleteMany({}),
    prisma.inventoryTransaction.deleteMany({}),
    prisma.inventoryItem.deleteMany({}),
    prisma.institutionalGrievance.deleteMany({}),
    prisma.institutionalFeedback.deleteMany({}),
    prisma.policyAcknowledgement.deleteMany({}),
    prisma.institutionalPolicy.deleteMany({}),
    prisma.complianceChecklistItem.deleteMany({}),
    prisma.operationalRecommendation.deleteMany({}),
    prisma.institutionalIncident.deleteMany({}),
    prisma.dataCorrectionRequest.deleteMany({}),
    prisma.featureFlag.deleteMany({}),
    prisma.configAuditLog.deleteMany({}),
    prisma.approvalRecord.deleteMany({}),
    prisma.registrationRequest.deleteMany({}),
    prisma.passwordResetToken.deleteMany({}),
    prisma.refreshToken.deleteMany({}),
    prisma.auditLog.deleteMany({}),
  ]);

  // Tier 5: Core academic entities
  await prisma.student.deleteMany({});
  await prisma.section.deleteMany({});
  await prisma.class.deleteMany({});
  await prisma.academicYearPromotion.deleteMany({});
  await prisma.academicYear.deleteMany({});
  await prisma.subject.deleteMany({});
  await prisma.room.deleteMany({});

  // Tier 6: Preserve ONLY verified real operational accounts
  const preservedUsers = await prisma.user.findMany({
    where: { email: { in: PRESERVED_STAFF_EMAILS } },
    select: { id: true, email: true },
  });
  const preservedIds = preservedUsers.map((u) => u.id);

  await Promise.all([
    prisma.faculty.deleteMany({ where: { userId: { notIn: preservedIds } } }),
    prisma.nonFacultyStaff.deleteMany({ where: { userId: { notIn: preservedIds } } }),
    prisma.userRole.deleteMany({ where: { userId: { notIn: preservedIds } } }),
    prisma.counter.deleteMany({}),
  ]);
  await prisma.user.deleteMany({
    where: { id: { notIn: preservedIds } },
  });

  // Re-ensure clean School roles, permissions, fee categories, and settings
  await runCleanSchoolSeed({ includeBootstrapAdminIfMissing: false });

  console.log(
    `Cleanup completed cleanly. Preserved ${preservedUsers.length} real staff account(s): ${preservedUsers
      .map((u) => u.email)
      .join(', ')}`
  );
}

cleanProduction()
  .catch((e) => {
    console.error('Production cleanup failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
