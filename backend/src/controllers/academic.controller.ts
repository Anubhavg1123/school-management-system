import { Response, NextFunction } from 'express';
import { z } from 'zod';
import { AcademicService } from '../services/academic.service';
import { sendSuccess } from '../utils/response';
import { AuthRequest } from '../types';

export const schoolTimingsSchema = z.object({
  schoolStartTime: z.string().regex(/^\d{2}:\d{2}$/, 'Start time must be HH:MM (24h)'),
  schoolEndTime: z.string().regex(/^\d{2}:\d{2}$/, 'End time must be HH:MM (24h)'),
  workingDays: z.array(z.enum(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'])).min(1, 'Select at least one working day'),
});

export const createAcademicYearSchema = z.object({
  name: z.string().min(4, 'Name required (e.g. 2026-2027)'),
  startDate: z.string(),
  endDate: z.string(),
  isCurrent: z.boolean().optional(),
  enrollmentPrefix: z.string().min(1, 'Enrollment prefix is mandatory (e.g. 26)').max(12),
  enrollmentSeqLength: z.union([z.literal(3), z.literal(4)]).optional(),
  status: z.enum(['UPCOMING', 'ACTIVE', 'ARCHIVED']).optional(),
});

export const setAcademicYearStatusSchema = z.object({
  isCurrent: z.boolean(),
});

export const createClassSchema = z.object({
  name: z.string().min(1, 'Class name required'),
  code: z.string().min(1, 'Class code required').optional(),
  order: z.number().int().min(1).max(10).optional(),
  capacity: z.number().int().positive().optional(),
  educationLevel: z.enum(['PRIMARY', 'MIDDLE', 'SECONDARY']).optional(),
  academicYearId: z.string().min(1, 'Academic year required'),
});

export const updateClassSchema = z.object({
  name: z.string().min(1).optional(),
  capacity: z.number().int().positive().optional(),
  educationLevel: z.enum(['PRIMARY', 'MIDDLE', 'SECONDARY']).optional(),
});

export const setClassStatusSchema = z.object({
  isActive: z.boolean(),
});

export const createSectionSchema = z.object({
  classId: z.string().min(1, 'Class ID required'),
  name: z.string().min(1, 'Section name required'),
  capacity: z.number().int().positive().optional(),
  coordinatorFacultyId: z.string().optional(),
});

export const updateSectionSchema = z.object({
  name: z.string().min(1).optional(),
  capacity: z.number().int().positive().optional(),
});

export const setSectionStatusSchema = z.object({
  isActive: z.boolean(),
});

export const assignCoordinatorSchema = z.object({
  facultyId: z.string().min(1, 'Faculty ID required'),
  academicYearId: z.string().min(1, 'Academic year required'),
  reason: z.string().min(3, 'Reason required'),
});

export const createSubjectSchema = z.object({
  code: z.string().min(2, 'Subject code required'),
  name: z.string().min(2, 'Subject name required'),
  type: z.enum(['THEORY', 'PRACTICAL', 'LAB', 'ELECTIVE']).optional(),
  credits: z.number().positive().optional(),
  description: z.string().optional(),
});

export const updateSubjectSchema = z.object({
  name: z.string().optional(),
  type: z.enum(['THEORY', 'PRACTICAL', 'LAB', 'ELECTIVE']).optional(),
  credits: z.number().positive().optional(),
  description: z.string().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

export const assignClassSubjectsSchema = z.object({
  academicYearId: z.string().min(1, 'Academic year required'),
  subjectIds: z.array(z.string()).min(1, 'At least one subject required'),
});

export const assignFacultySubjectSchema = z.object({
  academicYearId: z.string().min(1, 'Academic year required'),
  facultyId: z.string().min(1, 'Faculty ID required'),
  classId: z.string().min(1, 'Class ID required'),
  sectionId: z.string().optional(),
  subjectId: z.string().min(1, 'Subject ID required'),
});

export const createRoomSchema = z.object({
  roomNumber: z.string().min(1, 'Room number required'),
  name: z.string().min(1, 'Room name required'),
  building: z.string().min(1, 'Building required'),
  floor: z.number().int().optional(),
  capacity: z.number().int().positive().optional(),
  type: z.enum(['CLASSROOM', 'LAB', 'COMPUTER_LAB', 'SEMINAR_HALL', 'AUDITORIUM', 'SPORTS_AREA', 'OTHER']).optional(),
  equipment: z.string().optional(),
});

export const updateRoomSchema = z.object({
  name: z.string().optional(),
  building: z.string().optional(),
  floor: z.number().int().optional(),
  capacity: z.number().int().positive().optional(),
  type: z.enum(['CLASSROOM', 'LAB', 'COMPUTER_LAB', 'SEMINAR_HALL', 'AUDITORIUM', 'SPORTS_AREA', 'OTHER']).optional(),
  equipment: z.string().optional(),
  status: z.enum(['ACTIVE', 'MAINTENANCE', 'INACTIVE']).optional(),
});

export const createTimeSlotSchema = z.object({
  academicYearId: z.string().min(1, 'Academic year required'),
  dayOfWeek: z.enum(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']),
  name: z.string().min(1, 'Slot name required'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Start time required (HH:MM)'),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, 'End time required (HH:MM)'),
  slotType: z.enum(['TEACHING', 'BREAK', 'ASSEMBLY', 'ACTIVITY']).optional(),
  isBreak: z.boolean().optional(),
  sortOrder: z.number().int().positive().optional(),
});

export const updateTimeSlotSchema = z.object({
  name: z.string().optional(),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  slotType: z.enum(['TEACHING', 'BREAK', 'ASSEMBLY', 'ACTIVITY']).optional(),
  isBreak: z.boolean().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().positive().optional(),
});

export const reorderTimeSlotsSchema = z.object({
  academicYearId: z.string().min(1, 'Academic year required'),
  dayOfWeek: z.enum(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']),
  orderedSlotIds: z.array(z.string().min(1)).min(1),
});

export const setFacultyAvailabilitySchema = z.object({
  facultyId: z.string().min(1, 'Faculty ID required'),
  academicYearId: z.string().min(1, 'Academic year required'),
  dayOfWeek: z.enum(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']),
  timeSlotId: z.string().optional(),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  isAvailable: z.boolean(),
  reason: z.string().optional(),
});

export const createTimetableEntrySchema = z.object({
  academicYearId: z.string().min(1, 'Academic year required'),
  classId: z.string().min(1, 'Class ID required'),
  sectionId: z.string().min(1, 'Section ID required'),
  subjectId: z.string().optional(),
  facultyId: z.string().optional(),
  roomId: z.string().optional(),
  timeSlotId: z.string().min(1, 'Time slot ID required'),
  dayOfWeek: z.enum(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']),
});

export const generateTimetableGridSchema = z.object({
  academicYearId: z.string().min(1, 'Academic year ID required'),
  classId: z.string().min(1, 'Class ID required'),
  sectionId: z.string().min(1, 'Section ID required'),
  days: z.array(z.string()).optional(),
  slots: z.array(z.object({
    name: z.string().min(1),
    startTime: z.string().regex(/^\d{2}:\d{2}$/),
    endTime: z.string().regex(/^\d{2}:\d{2}$/),
    slotType: z.enum(['TEACHING', 'BREAK', 'ASSEMBLY', 'ACTIVITY']).optional(),
    isBreak: z.boolean().optional(),
  })).min(1, 'At least one custom time slot must be specified'),
  forceRegenerate: z.boolean().optional(),
});

export const updateTimetableEntrySchema = z.object({
  subjectId: z.string().nullable().optional(),
  facultyId: z.string().nullable().optional(),
  roomId: z.string().nullable().optional(),
  timeSlotId: z.string().optional(),
  dayOfWeek: z.enum(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']).optional(),
  status: z.enum(['ACTIVE', 'CANCELLED', 'MOVED']).optional(),
});

export const checkTimetableConflictsSchema = z.object({
  academicYearId: z.string().min(1, 'Academic year required'),
  classId: z.string().optional(),
  sectionId: z.string().optional(),
  subjectId: z.string().optional(),
  facultyId: z.string().optional(),
  roomId: z.string().optional(),
  timeSlotId: z.string().min(1, 'Time slot ID required'),
  dayOfWeek: z.enum(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']),
  excludeEntryId: z.string().optional(),
});

export const requestExtraClassSchema = z.object({
  academicYearId: z.string().min(1, 'Academic year required'),
  classId: z.string().min(1, 'Class ID required'),
  sectionId: z.string().min(1, 'Section ID required'),
  subjectId: z.string().min(1, 'Subject ID required'),
  facultyId: z.string().min(1, 'Faculty ID required'),
  roomId: z.string().min(1, 'Room ID required'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  timeSlotId: z.string().optional(),
  startTime: z.string().min(4, 'Start time required'),
  endTime: z.string().min(4, 'End time required'),
  reason: z.string().min(3, 'Reason required'),
});

export const reviewExtraClassSchema = z.object({
  action: z.enum(['APPROVED', 'REJECTED']),
  reviewNotes: z.string().optional(),
});

export const assignSubstituteSchema = z.object({
  timetableEntryId: z.string().optional(),
  originalFacultyId: z.string().min(1, 'Original faculty required'),
  substituteFacultyId: z.string().min(1, 'Substitute faculty required'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  classId: z.string().min(1, 'Class ID required'),
  sectionId: z.string().min(1, 'Section ID required'),
  subjectId: z.string().min(1, 'Subject ID required'),
  timeSlotId: z.string().min(1, 'Time slot ID required'),
  roomId: z.string().optional(),
  reason: z.string().min(3, 'Reason required'),
});

export const admitStudentSchema = z.object({
  firstName: z.string().min(1, 'First name required'),
  lastName: z.string().min(1, 'Last name required'),
  email: z.string().email('Valid email required'),
  phone: z.string().optional(),
  whatsAppNumber: z.string().optional(),
  altPhone: z.string().optional(),
  dateOfBirth: z.string().optional(),
  gender: z.string().optional(),
  bloodGroup: z.string().optional(),
  address: z.string().optional(),
  emergencyContact: z.string().optional(),
  admissionNumber: z.string().optional(),
  enrollmentNumber: z.string().optional(),
  rollNumber: z.string().optional(),
  academicYearId: z.string().optional(),
  sectionId: z.string().min(1, 'Section ID required'),
  previousSchool: z.string().optional(),
  previousGrade: z.string().optional(),
  previousScore: z.string().optional(),
  photoUrl: z.string().optional(),
  guardian: z.object({
    fullName: z.string().min(1, 'Guardian full name required'),
    relationship: z.string().min(1, 'Relationship required'),
    phone: z.string().min(6, 'Parent/Guardian WhatsApp/mobile number is mandatory'),
    email: z.string().email().optional().or(z.literal('')),
    occupation: z.string().optional(),
    address: z.string().optional(),
  }),
});

export const updateStudentSchema = z.object({
  firstName: z.string().min(1).optional(),
  lastName: z.string().min(1).optional(),
  phone: z.string().optional().nullable(),
  whatsAppNumber: z.string().optional().nullable(),
  altPhone: z.string().optional().nullable(),
  dateOfBirth: z.string().optional().nullable(),
  gender: z.string().optional().nullable(),
  bloodGroup: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  emergencyContact: z.string().optional().nullable(),
  rollNumber: z.string().optional().nullable(),
});

export const updateGuardianSchema = z.object({
  fullName: z.string().min(1).optional(),
  relationship: z.string().min(1).optional(),
  phone: z.string().min(6, 'Valid guardian mobile/WhatsApp number is required').optional(),
  email: z.string().email().optional().nullable().or(z.literal('')),
  occupation: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  isPrimary: z.boolean().optional(),
});

export const transferStudentSchema = z.object({
  toSectionId: z.string().min(1, 'Destination section required'),
  toClassId: z.string().optional(),
  toAcademicYearId: z.string().optional(),
  transferType: z.enum(['CLASS_TRANSFER', 'SECTION_TRANSFER', 'PROMOTION', 'STATUS_CHANGE']).default('SECTION_TRANSFER'),
  reason: z.string().min(3, 'Reason for transfer/promotion required'),
});

export const updateStudentStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE', 'TRANSFERRED', 'LEFT_INSTITUTION', 'GRADUATED', 'SUSPENDED', 'ARCHIVED']),
  reason: z.string().min(3, 'Administrative justification required'),
});

export const uploadDocumentSchema = z.object({
  docType: z.enum(['PHOTO', 'BIRTH_CERTIFICATE', 'PREVIOUS_MARKSHEET', 'ID_PROOF', 'TRANSFER_CERTIFICATE', 'MEDICAL_RECORD', 'OTHER']),
  title: z.string().min(1, 'Document title required'),
  fileUrl: z.string().min(1, 'File URL required'),
  fileSize: z.number().optional(),
  mimeType: z.string().optional(),
});

export class AcademicController {
  // 1. School Timings & Working Days
  static async getSchoolTimings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const timings = await AcademicService.getSchoolTimings();
      return sendSuccess(res, timings, 200);
    } catch (error) {
      next(error);
    }
  }

  static async updateSchoolTimings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const updated = await AcademicService.updateSchoolTimings(
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, updated, 200);
    } catch (error) {
      next(error);
    }
  }

  // 2. Academic Years
  static async listAcademicYears(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const years = await AcademicService.getAcademicYears();
      return sendSuccess(res, years, 200);
    } catch (error) {
      next(error);
    }
  }

  static async createAcademicYear(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const year = await AcademicService.createAcademicYear(
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, year, 201);
    } catch (error) {
      next(error);
    }
  }

  static async setAcademicYearStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const year = await AcademicService.setAcademicYearStatus(
        id,
        req.body.isCurrent,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, year, 200);
    } catch (error) {
      next(error);
    }
  }

  // 3. Classes & Sections & Coordinators
  static async listClasses(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const academicYearId = req.query.academicYearId as string | undefined;
      const includeInactive = req.query.includeInactive === 'true';
      const classes = await AcademicService.getClasses(academicYearId, includeInactive);
      return sendSuccess(res, classes, 200);
    } catch (error) {
      next(error);
    }
  }

  static async createClass(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const newClass = await AcademicService.createClass(
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, newClass, 201);
    } catch (error) {
      next(error);
    }
  }

  static async updateClass(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const updated = await AcademicService.updateClass(
        id,
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, updated, 200);
    } catch (error) {
      next(error);
    }
  }

  static async setClassStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const updated = await AcademicService.setClassStatus(
        id,
        req.body.isActive,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, updated, 200);
    } catch (error) {
      next(error);
    }
  }

  static async listSections(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const classId = req.query.classId as string | undefined;
      const includeInactive = req.query.includeInactive === 'true';
      const sections = await AcademicService.getSections(classId, includeInactive);
      return sendSuccess(res, sections, 200);
    } catch (error) {
      next(error);
    }
  }

  static async createSection(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const section = await AcademicService.createSection(
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, section, 201);
    } catch (error) {
      next(error);
    }
  }

  static async updateSection(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const section = await AcademicService.updateSection(
        id,
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, section, 200);
    } catch (error) {
      next(error);
    }
  }

  static async setSectionStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const section = await AcademicService.setSectionStatus(
        id,
        req.body.isActive,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, section, 200);
    } catch (error) {
      next(error);
    }
  }

  static async assignCoordinator(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const result = await AcademicService.assignClassCoordinator(
        id,
        req.body.facultyId,
        req.body.academicYearId,
        req.body.reason,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  static async unassignCoordinator(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const result = await AcademicService.unassignClassCoordinator(
        id,
        req.user!.id,
        req.body?.reason,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  static async getCoordinatorHistory(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const history = await AcademicService.getClassCoordinatorHistory(id);
      return sendSuccess(res, history, 200);
    } catch (error) {
      next(error);
    }
  }

  // 4. Subjects & Class Subjects
  static async listSubjects(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const subjects = await AcademicService.getSubjects();
      return sendSuccess(res, subjects, 200);
    } catch (error) {
      next(error);
    }
  }

  static async createSubject(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const subject = await AcademicService.createSubject(
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, subject, 201);
    } catch (error) {
      next(error);
    }
  }

  static async updateSubject(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const subject = await AcademicService.updateSubject(
        id,
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, subject, 200);
    } catch (error) {
      next(error);
    }
  }

  static async assignClassSubjects(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const classId = Array.isArray(req.params.classId) ? req.params.classId[0] : req.params.classId;
      const assignments = await AcademicService.assignSubjectsToClass(
        req.body.academicYearId,
        classId,
        req.body.subjectIds,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, assignments, 200);
    } catch (error) {
      next(error);
    }
  }

  static async getClassSubjects(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const classId = Array.isArray(req.params.classId) ? req.params.classId[0] : req.params.classId;
      const academicYearId = req.query.academicYearId as string | undefined;
      const subjects = await AcademicService.getClassSubjects(classId, academicYearId);
      return sendSuccess(res, subjects, 200);
    } catch (error) {
      next(error);
    }
  }

  // 5. Faculty Subject Assignments
  static async assignFacultySubject(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const assignment = await AcademicService.assignFacultyToSubject(
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, assignment, 201);
    } catch (error) {
      next(error);
    }
  }

  static async listFacultyAssignments(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const academicYearId = req.query.academicYearId as string | undefined;
      const facultyId = req.query.facultyId as string | undefined;
      const classId = req.query.classId as string | undefined;

      const assignments = await AcademicService.getFacultyAssignments({
        academicYearId,
        facultyId,
        classId,
      });
      return sendSuccess(res, assignments, 200);
    } catch (error) {
      next(error);
    }
  }

  static async deleteFacultyAssignment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const result = await AcademicService.deleteFacultyAssignment(
        id,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  // 6. Rooms & Time Slots
  static async listRooms(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const type = req.query.type as string | undefined;
      const status = req.query.status as string | undefined;
      const rooms = await AcademicService.getRooms(type, status);
      return sendSuccess(res, rooms, 200);
    } catch (error) {
      next(error);
    }
  }

  static async createRoom(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const room = await AcademicService.createRoom(
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, room, 201);
    } catch (error) {
      next(error);
    }
  }

  static async updateRoom(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const room = await AcademicService.updateRoom(
        id,
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, room, 200);
    } catch (error) {
      next(error);
    }
  }

  static async listTimeSlots(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const academicYearId = (req.query.academicYearId as string) || 'default';
      const dayOfWeek = req.query.dayOfWeek as string | undefined;
      const slots = await AcademicService.getTimeSlots(academicYearId, dayOfWeek);
      return sendSuccess(res, slots, 200);
    } catch (error) {
      next(error);
    }
  }

  static async createTimeSlot(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const slot = await AcademicService.createTimeSlot(
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, slot, 201);
    } catch (error) {
      next(error);
    }
  }

  static async reorderTimeSlots(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const { academicYearId, dayOfWeek, orderedSlotIds } = req.body;
      const slots = await AcademicService.reorderTimeSlots(
        academicYearId,
        dayOfWeek,
        orderedSlotIds,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, slots, 200);
    } catch (error) {
      next(error);
    }
  }

  static async updateTimeSlot(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const slot = await AcademicService.updateTimeSlot(
        id,
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, slot, 200);
    } catch (error) {
      next(error);
    }
  }

  static async deleteTimeSlot(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const result = await AcademicService.deleteTimeSlot(
        id,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  // 7. Faculty Availability
  static async getFacultyAvailability(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const facultyId = Array.isArray(req.params.facultyId) ? req.params.facultyId[0] : req.params.facultyId;
      const academicYearId = req.query.academicYearId as string;
      const availability = await AcademicService.getFacultyAvailability(facultyId, academicYearId);
      return sendSuccess(res, availability, 200);
    } catch (error) {
      next(error);
    }
  }

  static async setFacultyAvailability(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const record = await AcademicService.setFacultyAvailability(
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, record, 201);
    } catch (error) {
      next(error);
    }
  }

  // 8. Timetable
  static async getTimetable(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const academicYearId = req.query.academicYearId as string;
      const classId = req.query.classId as string | undefined;
      const sectionId = req.query.sectionId as string | undefined;
      const facultyId = req.query.facultyId as string | undefined;
      const roomId = req.query.roomId as string | undefined;
      const dayOfWeek = req.query.dayOfWeek as string | undefined;

      const entries = await AcademicService.getTimetable({
        academicYearId,
        classId,
        sectionId,
        facultyId,
        roomId,
        dayOfWeek,
      });
      return sendSuccess(res, entries, 200);
    } catch (error) {
      next(error);
    }
  }

  static async getTimetableView(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const academicYearId = req.query.academicYearId as string;
      const classId = req.query.classId as string | undefined;
      const sectionId = req.query.sectionId as string | undefined;
      const facultyId = req.query.facultyId as string | undefined;
      const dayOfWeek = req.query.dayOfWeek as string | undefined;

      const view = await AcademicService.getTimetableView({
        academicYearId,
        classId,
        sectionId,
        facultyId,
        dayOfWeek,
      });
      return sendSuccess(res, view, 200);
    } catch (error) {
      next(error);
    }
  }

  static async getTimetableAuditLogs(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const academicYearId = req.query.academicYearId as string | undefined;
      const sectionId = req.query.sectionId as string | undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
      const logs = await AcademicService.getTimetableAuditLogs({ academicYearId, sectionId, limit });
      return sendSuccess(res, logs, 200);
    } catch (error) {
      next(error);
    }
  }

  static async generateTimetableGrid(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const result = await AcademicService.generateTimetableGrid(
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, result, 201);
    } catch (error) {
      next(error);
    }
  }

  static async createTimetableEntry(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const entry = await AcademicService.createTimetableEntry(
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, entry, 201);
    } catch (error) {
      next(error);
    }
  }

  static async updateTimetableEntry(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const updated = await AcademicService.updateTimetableEntry(
        id,
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, updated, 200);
    } catch (error) {
      next(error);
    }
  }

  static async deleteTimetableEntry(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const result = await AcademicService.deleteTimetableEntry(
        id,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  static async checkConflicts(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await AcademicService.checkTimetableConflicts(req.body);
      return sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  // 9. Extra Classes
  static async requestExtraClass(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const extra = await AcademicService.requestExtraClass(
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, extra, 201);
    } catch (error) {
      next(error);
    }
  }

  static async listExtraClasses(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const academicYearId = req.query.academicYearId as string | undefined;
      const status = req.query.status as string | undefined;
      const facultyId = req.query.facultyId as string | undefined;

      const extras = await AcademicService.getExtraClassRequests({
        academicYearId,
        status,
        facultyId,
      });
      return sendSuccess(res, extras, 200);
    } catch (error) {
      next(error);
    }
  }

  static async reviewExtraClass(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const updated = await AcademicService.reviewExtraClassRequest(
        id,
        req.body.action,
        req.body.reviewNotes,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, updated, 200);
    } catch (error) {
      next(error);
    }
  }

  // 10. Substitute Faculty
  static async assignSubstitute(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const result = await AcademicService.assignSubstituteFaculty(
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, result, 201);
    } catch (error) {
      next(error);
    }
  }

  static async listSubstitutes(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const date = req.query.date as string | undefined;
      const classId = req.query.classId as string | undefined;
      const facultyId = req.query.facultyId as string | undefined;

      const results = await AcademicService.getSubstituteAssignments({
        date,
        classId,
        facultyId,
      });
      return sendSuccess(res, results, 200);
    } catch (error) {
      next(error);
    }
  }

  // 11. Dashboards
  static async getFacultyAcademicDashboard(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const academicYearId = req.query.academicYearId as string | undefined;
      const dashboard = await AcademicService.getFacultyAcademicDashboard(req.user!.id, academicYearId);
      return sendSuccess(res, dashboard, 200);
    } catch (error) {
      next(error);
    }
  }

  // 12. Students & Admissions
  static async listStudents(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const page = req.query.page ? parseInt(req.query.page as string, 10) : 1;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;
      const search = req.query.search as string | undefined;
      const sectionId = req.query.sectionId as string | undefined;
      const classId = req.query.classId as string | undefined;
      const academicYearId = req.query.academicYearId as string | undefined;
      const status = req.query.status as string | undefined;

      const result = await AcademicService.getStudents({
        page,
        limit,
        search,
        sectionId,
        classId,
        academicYearId,
        status,
      });

      return sendSuccess(res, result.students, 200, result.meta);
    } catch (error) {
      next(error);
    }
  }

  static async getStudentById(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const student = await AcademicService.getStudentById(id);
      return sendSuccess(res, student, 200);
    } catch (error) {
      next(error);
    }
  }

  static async admitStudent(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const admission = await AcademicService.admitStudent(
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, admission, 201);
    } catch (error) {
      next(error);
    }
  }

  static async updateStudent(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const updated = await AcademicService.updateStudent(
        id,
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, updated, 200);
    } catch (error) {
      next(error);
    }
  }

  static async updateGuardian(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const guardianId = Array.isArray(req.params.guardianId) ? req.params.guardianId[0] : req.params.guardianId;
      const updated = await AcademicService.updateGuardian(
        id,
        guardianId,
        req.body,
        req.user!.id,
        typeof ipAddress === 'string' ? ipAddress : undefined
      );
      return sendSuccess(res, updated, 200);
    } catch (error) {
      next(error);
    }
  }

  static async transferStudent(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const updated = await AcademicService.transferStudent({
        studentId: id,
        ...req.body,
        actorId: req.user!.id,
        ipAddress: typeof ipAddress === 'string' ? ipAddress : undefined,
      });
      return sendSuccess(res, updated, 200);
    } catch (error) {
      next(error);
    }
  }

  static async updateStudentStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const result = await AcademicService.updateStudentStatus({
        studentId: id,
        status: req.body.status,
        reason: req.body.reason,
        actorId: req.user!.id,
        ipAddress: typeof ipAddress === 'string' ? ipAddress : undefined,
      });
      return sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  static async uploadDocument(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const doc = await AcademicService.uploadDocument({
        studentId: id,
        ...req.body,
        actorId: req.user!.id,
        ipAddress: typeof ipAddress === 'string' ? ipAddress : undefined,
      });
      return sendSuccess(res, doc, 201);
    } catch (error) {
      next(error);
    }
  }

  static async downloadDocument(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const studentId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const docId = Array.isArray(req.params.docId) ? req.params.docId[0] : req.params.docId;
      const doc = await AcademicService.getStudentDocumentWithAccessCheck(studentId, docId, req.user!);
      return sendSuccess(res, doc, 200);
    } catch (error) {
      next(error);
    }
  }
}
