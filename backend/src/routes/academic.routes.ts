import { Router } from 'express';
import {
  AcademicController,
  createAcademicYearSchema,
  setAcademicYearStatusSchema,
  createClassSchema,
  updateClassSchema,
  setClassStatusSchema,
  createSectionSchema,
  updateSectionSchema,
  setSectionStatusSchema,
  assignCoordinatorSchema,
  createSubjectSchema,
  updateSubjectSchema,
  assignClassSubjectsSchema,
  assignFacultySubjectSchema,
  createRoomSchema,
  updateRoomSchema,
  createTimeSlotSchema,
  updateTimeSlotSchema,
  reorderTimeSlotsSchema,
  schoolTimingsSchema,
  setFacultyAvailabilitySchema,
  createTimetableEntrySchema,
  generateTimetableGridSchema,
  updateTimetableEntrySchema,
  checkTimetableConflictsSchema,
  requestExtraClassSchema,
  reviewExtraClassSchema,
  assignSubstituteSchema,
  admitStudentSchema,
  updateStudentSchema,
  updateGuardianSchema,
  transferStudentSchema,
  updateStudentStatusSchema,
  uploadDocumentSchema,
} from '../controllers/academic.controller';
import { requireAuth } from '../middleware/auth';
import { requireRoles } from '../middleware/rbac';
import { validateRequest } from '../middleware/validate';
import { UserRoleEnum } from '../types';

const router = Router();

router.use(requireAuth);

// ----------------------------------------------------
// 1. SCHOOL TIMINGS & SETTINGS
// ----------------------------------------------------
router.get('/school-timings', AcademicController.getSchoolTimings);

router.put(
  '/school-timings',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: schoolTimingsSchema }),
  AcademicController.updateSchoolTimings
);

// ----------------------------------------------------
// 2. ACADEMIC YEARS
// ----------------------------------------------------
router.get('/years', AcademicController.listAcademicYears);

router.post(
  '/years',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: createAcademicYearSchema }),
  AcademicController.createAcademicYear
);

router.patch(
  '/years/:id/status',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: setAcademicYearStatusSchema }),
  AcademicController.setAcademicYearStatus
);

// ----------------------------------------------------
// 3. CLASSES, SECTIONS & COORDINATORS
// ----------------------------------------------------
router.get('/classes', AcademicController.listClasses);

router.post(
  '/classes',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: createClassSchema }),
  AcademicController.createClass
);

router.put(
  '/classes/:id',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: updateClassSchema }),
  AcademicController.updateClass
);

router.patch(
  '/classes/:id/status',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: setClassStatusSchema }),
  AcademicController.setClassStatus
);

router.get('/sections', AcademicController.listSections);

router.post(
  '/sections',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: createSectionSchema }),
  AcademicController.createSection
);

router.put(
  '/sections/:id',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: updateSectionSchema }),
  AcademicController.updateSection
);

router.patch(
  '/sections/:id/status',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: setSectionStatusSchema }),
  AcademicController.setSectionStatus
);

router.post(
  '/sections/:id/assign-coordinator',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: assignCoordinatorSchema }),
  AcademicController.assignCoordinator
);

router.post(
  '/sections/:id/unassign-coordinator',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  AcademicController.unassignCoordinator
);

router.get(
  '/sections/:id/coordinator-history',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN, UserRoleEnum.FACULTY]),
  AcademicController.getCoordinatorHistory
);

// ----------------------------------------------------
// 4. SUBJECTS & CLASS SUBJECTS
// ----------------------------------------------------
router.get('/subjects', AcademicController.listSubjects);

router.post(
  '/subjects',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: createSubjectSchema }),
  AcademicController.createSubject
);

router.put(
  '/subjects/:id',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: updateSubjectSchema }),
  AcademicController.updateSubject
);

router.post(
  '/classes/:classId/subjects',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: assignClassSubjectsSchema }),
  AcademicController.assignClassSubjects
);

router.get('/classes/:classId/subjects', AcademicController.getClassSubjects);

// ----------------------------------------------------
// 5. FACULTY SUBJECT ASSIGNMENTS
// ----------------------------------------------------
router.post(
  '/faculty/assign-subject',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: assignFacultySubjectSchema }),
  AcademicController.assignFacultySubject
);

router.get('/faculty/assignments', AcademicController.listFacultyAssignments);

router.delete(
  '/faculty/assignments/:id',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  AcademicController.deleteFacultyAssignment
);

// ----------------------------------------------------
// 6. ROOMS & TIME SLOTS
// ----------------------------------------------------
router.get('/rooms', AcademicController.listRooms);

router.post(
  '/rooms',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: createRoomSchema }),
  AcademicController.createRoom
);

router.put(
  '/rooms/:id',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: updateRoomSchema }),
  AcademicController.updateRoom
);

router.get('/time-slots', AcademicController.listTimeSlots);

router.post(
  '/time-slots',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: createTimeSlotSchema }),
  AcademicController.createTimeSlot
);

router.put(
  '/time-slots/:id',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: updateTimeSlotSchema }),
  AcademicController.updateTimeSlot
);

router.delete(
  '/time-slots/:id',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  AcademicController.deleteTimeSlot
);

router.post(
  '/time-slots/reorder',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: reorderTimeSlotsSchema }),
  AcademicController.reorderTimeSlots
);

// ----------------------------------------------------
// 7. FACULTY AVAILABILITY
// ----------------------------------------------------
router.get('/faculty/:facultyId/availability', AcademicController.getFacultyAvailability);

router.post(
  '/faculty/availability',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN, UserRoleEnum.FACULTY]),
  validateRequest({ body: setFacultyAvailabilitySchema }),
  AcademicController.setFacultyAvailability
);

// ----------------------------------------------------
// 8. TIMETABLE
// ----------------------------------------------------
router.get('/timetable', AcademicController.getTimetable);
router.get('/timetable/view', AcademicController.getTimetableView);
router.get(
  '/timetable/audit-logs',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  AcademicController.getTimetableAuditLogs
);

router.post(
  '/timetable',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: createTimetableEntrySchema }),
  AcademicController.createTimetableEntry
);

router.post(
  '/timetable/generate-grid',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: generateTimetableGridSchema }),
  AcademicController.generateTimetableGrid
);

router.put(
  '/timetable/:id',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: updateTimetableEntrySchema }),
  AcademicController.updateTimetableEntry
);

router.delete(
  '/timetable/:id',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  AcademicController.deleteTimetableEntry
);

router.post(
  '/timetable/conflicts/check',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN, UserRoleEnum.FACULTY]),
  validateRequest({ body: checkTimetableConflictsSchema }),
  AcademicController.checkConflicts
);

// ----------------------------------------------------
// 9. EXTRA CLASSES
// ----------------------------------------------------
router.post(
  '/extra-classes',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN, UserRoleEnum.FACULTY]),
  validateRequest({ body: requestExtraClassSchema }),
  AcademicController.requestExtraClass
);

router.get('/extra-classes', AcademicController.listExtraClasses);

router.post(
  '/extra-classes/:id/review',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: reviewExtraClassSchema }),
  AcademicController.reviewExtraClass
);

// ----------------------------------------------------
// 10. SUBSTITUTE FACULTY
// ----------------------------------------------------
router.post(
  '/substitute-faculty',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: assignSubstituteSchema }),
  AcademicController.assignSubstitute
);

router.get('/substitute-faculty', AcademicController.listSubstitutes);

// ----------------------------------------------------
// 11. DASHBOARDS
// ----------------------------------------------------
router.get(
  '/dashboard/faculty',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.FACULTY]),
  AcademicController.getFacultyAcademicDashboard
);

// ----------------------------------------------------
// 12. STUDENTS & ADMISSIONS (RETAINED FROM PHASE 3)
// ----------------------------------------------------
router.get('/students', AcademicController.listStudents);
router.get('/students/:id', AcademicController.getStudentById);

router.post(
  '/students/admit',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: admitStudentSchema }),
  AcademicController.admitStudent
);

router.put(
  '/students/:id',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: updateStudentSchema }),
  AcademicController.updateStudent
);

router.put(
  '/students/:id/guardians/:guardianId',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: updateGuardianSchema }),
  AcademicController.updateGuardian
);

router.post(
  '/students/:id/transfer',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: transferStudentSchema }),
  AcademicController.transferStudent
);

router.patch(
  '/students/:id/status',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: updateStudentStatusSchema }),
  AcademicController.updateStudentStatus
);

router.post(
  '/students/:id/documents',
  requireRoles([UserRoleEnum.SUPER_ADMIN, UserRoleEnum.OFFICE_ADMIN]),
  validateRequest({ body: uploadDocumentSchema }),
  AcademicController.uploadDocument
);

router.get(
  '/students/:id/documents/:docId/download',
  AcademicController.downloadDocument
);

export default router;
