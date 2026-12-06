import { apiClient } from './client';

export const academicApi = {
  // 1. School Timings Configuration (Flexible Timetable)
  getSchoolTimings: async () => {
    const res = await apiClient.get('/academic/school-timings');
    return res.data;
  },
  updateSchoolTimings: async (data: { schoolStartTime: string; schoolEndTime: string; workingDays: string[] }) => {
    const res = await apiClient.put('/academic/school-timings', data);
    return res.data;
  },

  // 2. Academic Years
  getYears: async () => {
    const res = await apiClient.get('/academic/years');
    return res.data;
  },
  createYear: async (data: {
    name: string;
    startDate: string;
    endDate: string;
    isCurrent?: boolean;
    enrollmentPrefix?: string;
    enrollmentSeqLength?: number;
  }) => {
    const res = await apiClient.post('/academic/years', data);
    return res.data;
  },
  setYearStatus: async (id: string, isCurrent: boolean) => {
    const res = await apiClient.patch(`/academic/years/${id}/status`, { isCurrent });
    return res.data;
  },

  // 3. Classes & Sections & Coordinators (Classes 1-10 Only)
  getClasses: async (academicYearId?: string) => {
    const res = await apiClient.get('/academic/classes', { params: { academicYearId } });
    return res.data;
  },
  createClass: async (data: {
    name: string;
    code?: string;
    academicYearId: string;
    order?: number;
    educationLevel?: string;
    capacity?: number;
  }) => {
    const res = await apiClient.post('/academic/classes', data);
    return res.data;
  },
  updateClass: async (id: string, data: { name?: string; capacity?: number; educationLevel?: string }) => {
    const res = await apiClient.put(`/academic/classes/${id}`, data);
    return res.data;
  },
  setClassStatus: async (id: string, isActive: boolean) => {
    const res = await apiClient.patch(`/academic/classes/${id}/status`, { isActive });
    return res.data;
  },
  getFaculty: async () => {
    const res = await apiClient.get('/academic/faculty');
    return res.data;
  },
  getSections: async (classId?: string) => {
    const res = await apiClient.get('/academic/sections', { params: { classId } });
    return res.data;
  },
  createSection: async (data: { classId: string; name: string; capacity?: number; coordinatorFacultyId?: string }) => {
    const res = await apiClient.post('/academic/sections', data);
    return res.data;
  },
  updateSection: async (id: string, data: { name?: string; capacity?: number }) => {
    const res = await apiClient.put(`/academic/sections/${id}`, data);
    return res.data;
  },
  setSectionStatus: async (id: string, isActive: boolean) => {
    const res = await apiClient.patch(`/academic/sections/${id}/status`, { isActive });
    return res.data;
  },
  assignClassCoordinator: async (sectionId: string, data: { facultyId: string; academicYearId: string; reason: string }) => {
    const res = await apiClient.post(`/academic/sections/${sectionId}/assign-coordinator`, data);
    return res.data;
  },
  unassignClassCoordinator: async (sectionId: string, reason?: string) => {
    const res = await apiClient.post(`/academic/sections/${sectionId}/unassign-coordinator`, { reason });
    return res.data;
  },
  getCoordinatorHistory: async (sectionId: string) => {
    const res = await apiClient.get(`/academic/sections/${sectionId}/coordinator-history`);
    return res.data;
  },

  // 4. Subjects & Class Subjects
  getSubjects: async () => {
    const res = await apiClient.get('/academic/subjects');
    return res.data;
  },
  createSubject: async (data: {
    code: string;
    name: string;
    type?: string;
    credits?: number;
    description?: string;
  }) => {
    const res = await apiClient.post('/academic/subjects', data);
    return res.data;
  },
  updateSubject: async (id: string, data: any) => {
    const res = await apiClient.put(`/academic/subjects/${id}`, data);
    return res.data;
  },
  assignClassSubjects: async (classId: string, data: { academicYearId: string; subjectIds: string[] }) => {
    const res = await apiClient.post(`/academic/classes/${classId}/subjects`, data);
    return res.data;
  },
  getClassSubjects: async (classId: string, academicYearId?: string) => {
    const res = await apiClient.get(`/academic/classes/${classId}/subjects`, { params: { academicYearId } });
    return res.data;
  },

  // 5. Faculty Subject Assignments
  assignFacultySubject: async (data: {
    academicYearId: string;
    facultyId: string;
    classId: string;
    sectionId?: string;
    subjectId: string;
  }) => {
    const res = await apiClient.post('/academic/faculty/assign-subject', data);
    return res.data;
  },
  getFacultyAssignments: async (params?: {
    academicYearId?: string;
    facultyId?: string;
    classId?: string;
  }) => {
    const res = await apiClient.get('/academic/faculty/assignments', { params });
    return res.data;
  },
  deleteFacultyAssignment: async (id: string) => {
    const res = await apiClient.delete(`/academic/faculty/assignments/${id}`);
    return res.data;
  },

  // 6. Rooms & Time Slots
  getRooms: async (type?: string, status?: string) => {
    const res = await apiClient.get('/academic/rooms', { params: { type, status } });
    return res.data;
  },
  createRoom: async (data: {
    roomNumber: string;
    name: string;
    building: string;
    floor?: number;
    capacity?: number;
    type?: string;
    equipment?: string;
  }) => {
    const res = await apiClient.post('/academic/rooms', data);
    return res.data;
  },
  updateRoom: async (id: string, data: any) => {
    const res = await apiClient.put(`/academic/rooms/${id}`, data);
    return res.data;
  },
  getTimeSlots: async (academicYearId: string, dayOfWeek?: string) => {
    const res = await apiClient.get('/academic/time-slots', { params: { academicYearId, dayOfWeek } });
    return res.data;
  },
  createTimeSlot: async (data: {
    academicYearId: string;
    dayOfWeek: string;
    name: string;
    startTime: string;
    endTime: string;
    slotType?: string;
    isBreak?: boolean;
    sortOrder?: number;
  }) => {
    const res = await apiClient.post('/academic/time-slots', data);
    return res.data;
  },
  updateTimeSlot: async (id: string, data: { name?: string; startTime?: string; endTime?: string; slotType?: string; isBreak?: boolean; isActive?: boolean; sortOrder?: number }) => {
    const res = await apiClient.put(`/academic/time-slots/${id}`, data);
    return res.data;
  },
  reorderTimeSlots: async (academicYearId: string, dayOfWeek: string, orderedSlotIds: string[]) => {
    const res = await apiClient.post('/academic/time-slots/reorder', { academicYearId, dayOfWeek, orderedSlotIds });
    return res.data;
  },
  deleteTimeSlot: async (id: string) => {
    const res = await apiClient.delete(`/academic/time-slots/${id}`);
    return res.data;
  },

  // 7. Faculty Availability
  getFacultyAvailability: async (facultyId: string, academicYearId: string) => {
    const res = await apiClient.get(`/academic/faculty/${facultyId}/availability`, { params: { academicYearId } });
    return res.data;
  },
  setFacultyAvailability: async (data: {
    facultyId: string;
    academicYearId: string;
    dayOfWeek: string;
    timeSlotId?: string;
    startTime?: string;
    endTime?: string;
    isAvailable: boolean;
    reason?: string;
  }) => {
    const res = await apiClient.post('/academic/faculty/availability', data);
    return res.data;
  },

  // 8. Timetable
  getTimetable: async (params: {
    academicYearId: string;
    classId?: string;
    sectionId?: string;
    facultyId?: string;
    roomId?: string;
    dayOfWeek?: string;
  }) => {
    const res = await apiClient.get('/academic/timetable', { params });
    return res.data;
  },
  getTimetableView: async (params: {
    academicYearId: string;
    classId?: string;
    sectionId?: string;
    facultyId?: string;
    dayOfWeek?: string;
  }) => {
    const res = await apiClient.get('/academic/timetable/view', { params });
    return res.data;
  },
  getTimetableAuditLogs: async (params?: { academicYearId?: string; sectionId?: string }) => {
    const res = await apiClient.get('/academic/timetable/audit-logs', { params });
    return res.data;
  },
  createTimetableEntry: async (data: {
    academicYearId: string;
    classId: string;
    sectionId: string;
    subjectId?: string;
    facultyId?: string;
    roomId?: string;
    timeSlotId: string;
    dayOfWeek: string;
  }) => {
    const res = await apiClient.post('/academic/timetable', data);
    return res.data;
  },
  generateTimetableGrid: async (data: {
    academicYearId: string;
    classId: string;
    sectionId: string;
    days?: string[];
    slots?: Array<{ name: string; startTime: string; endTime: string; slotType?: string; isBreak?: boolean }>;
    forceRegenerate?: boolean;
  }) => {
    const res = await apiClient.post('/academic/timetable/generate-grid', data);
    return res.data;
  },
  updateTimetableEntry: async (id: string, data: any) => {
    const res = await apiClient.put(`/academic/timetable/${id}`, data);
    return res.data;
  },
  deleteTimetableEntry: async (id: string) => {
    const res = await apiClient.delete(`/academic/timetable/${id}`);
    return res.data;
  },
  checkTimetableConflicts: async (data: any) => {
    const res = await apiClient.post('/academic/timetable/conflicts/check', data);
    return res.data;
  },

  // 9. Extra Classes
  requestExtraClass: async (data: {
    academicYearId: string;
    classId: string;
    sectionId: string;
    subjectId: string;
    facultyId: string;
    roomId: string;
    date: string;
    startTime: string;
    endTime: string;
    reason: string;
  }) => {
    const res = await apiClient.post('/academic/extra-classes', data);
    return res.data;
  },
  getExtraClasses: async (params?: {
    academicYearId?: string;
    status?: string;
    facultyId?: string;
  }) => {
    const res = await apiClient.get('/academic/extra-classes', { params });
    return res.data;
  },
  reviewExtraClass: async (id: string, data: { action: 'APPROVED' | 'REJECTED'; reviewNotes?: string }) => {
    const res = await apiClient.post(`/academic/extra-classes/${id}/review`, data);
    return res.data;
  },

  // 10. Substitute Faculty
  assignSubstitute: async (data: {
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
  }) => {
    const res = await apiClient.post('/academic/substitute-faculty', data);
    return res.data;
  },
  getSubstitutes: async (params?: { date?: string; classId?: string; facultyId?: string }) => {
    const res = await apiClient.get('/academic/substitute-faculty', { params });
    return res.data;
  },

  // 11. Dashboards
  getFacultyAcademicDashboard: async (academicYearId?: string) => {
    const res = await apiClient.get('/academic/dashboard/faculty', { params: { academicYearId } });
    return res.data;
  },

  // 12. Students & Admissions
  getStudents: async (params?: {
    page?: number;
    limit?: number;
    search?: string;
    sectionId?: string;
    classId?: string;
    academicYearId?: string;
    status?: string;
  }) => {
    const res = await apiClient.get('/academic/students', { params });
    return res.data;
  },
  getStudentById: async (id: string) => {
    const res = await apiClient.get(`/academic/students/${id}`);
    return res.data;
  },
  admitStudent: async (data: any) => {
    const res = await apiClient.post('/academic/students/admit', data);
    return res.data;
  },
  updateStudent: async (id: string, data: any) => {
    const res = await apiClient.put(`/academic/students/${id}`, data);
    return res.data;
  },
  updateGuardian: async (studentId: string, guardianId: string, data: any) => {
    const res = await apiClient.put(`/academic/students/${studentId}/guardians/${guardianId}`, data);
    return res.data;
  },
  transferStudent: async (
    id: string,
    data: {
      toSectionId: string;
      toClassId?: string;
      toAcademicYearId?: string;
      transferType: string;
      reason: string;
    }
  ) => {
    const res = await apiClient.post(`/academic/students/${id}/transfer`, data);
    return res.data;
  },
  updateStudentStatus: async (id: string, data: { status: string; reason: string }) => {
    const res = await apiClient.patch(`/academic/students/${id}/status`, data);
    return res.data;
  },
  uploadStudentDocument: async (
    id: string,
    data: {
      docType: string;
      title: string;
      fileUrl: string;
      fileSize?: number;
      mimeType?: string;
    }
  ) => {
    const res = await apiClient.post(`/academic/students/${id}/documents`, data);
    return res.data;
  },
  downloadDocument: async (studentId: string, docId: string) => {
    const res = await apiClient.get(`/academic/students/${studentId}/documents/${docId}/download`);
    return res.data;
  },
};
