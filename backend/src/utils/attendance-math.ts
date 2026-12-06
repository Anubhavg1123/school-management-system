/**
 * Single Authoritative Attendance Calculation Engine
 * Used consistently across Student Analytics, Exam Eligibility, Student Portal, and Guardian Portal.
 * Counts PRESENT and ACADEMIC_BYPASS as attended instructional sessions.
 */
export const ATTENDED_STATUSES = new Set(['PRESENT', 'ACADEMIC_BYPASS']);

export interface AttendanceRecordLike {
  status: string;
}

export interface AttendanceSummaryStats {
  totalSessions: number;
  presentCount: number;
  academicBypassCount: number;
  effectivePresentCount: number;
  absentCount: number;
  attendancePercentage: number;
}

export function calculateAttendanceSummary(records: AttendanceRecordLike[]): AttendanceSummaryStats {
  const totalSessions = records.length;
  let presentCount = 0;
  let academicBypassCount = 0;
  let absentCount = 0;

  for (const r of records) {
    if (r.status === 'PRESENT') {
      presentCount++;
    } else if (r.status === 'ACADEMIC_BYPASS') {
      academicBypassCount++;
    } else if (r.status === 'ABSENT') {
      absentCount++;
    }
  }

  const effectivePresentCount = presentCount + academicBypassCount;
  const attendancePercentage =
    totalSessions > 0 ? Math.round((effectivePresentCount / totalSessions) * 1000) / 10 : 100;

  return {
    totalSessions,
    presentCount,
    academicBypassCount,
    effectivePresentCount,
    absentCount,
    attendancePercentage,
  };
}

export const ALLOWED_BYPASS_REASONS = [
  'SPORTS',
  'ACADEMIC_EVENT',
  'SCHOOL_EVENT',
  'COMPETITION',
  'OFFICIAL_SCHOOL_ACTIVITY',
  'OTHER_SCHOOL_APPROVED_ACTIVITY',
  'INTER_SCHOOL_COMPETITION',
  'ACADEMIC_OLYMPAD',
  'SPORTS_REPRESENTATION',
  'MEDICAL_EMERGENCY',
  'PRINCIPAL_SANCTIONED_DUTY',
  'OTHER',
] as const;

export const DISALLOWED_PERSONAL_REASONS = [
  'PERSONAL',
  'CASUAL',
  'FAMILY_FUNCTION',
  'VACATION',
  'OUTING',
  'SHOPPING',
  'UNSPECIFIED',
];

export function validateSchoolBypassReason(reasonCategory: string, reasonText: string): void {
  const cat = (reasonCategory || '').trim().toUpperCase();
  const txt = (reasonText || '').trim();

  if (DISALLOWED_PERSONAL_REASONS.includes(cat)) {
    throw new Error(`Disallowed bypass category '${cat}'. Only official school activities or academic reasons are permitted.`);
  }

  if (!ALLOWED_BYPASS_REASONS.includes(cat as any)) {
    throw new Error(`Invalid school activity category '${cat}'. Allowed: ${ALLOWED_BYPASS_REASONS.join(', ')}`);
  }

  const lower = txt.toLowerCase();
  if (
    lower.includes('personal work') ||
    lower.includes('casual reason') ||
    lower.includes('family function') ||
    lower.includes('shopping') ||
    lower.includes('vacation')
  ) {
    throw new Error('Personal or casual reasons are strictly prohibited for School Activity / Academic Bypass.');
  }

  if ((cat === 'OTHER' || cat === 'OTHER_SCHOOL_APPROVED_ACTIVITY') && txt.length < 10) {
    throw new Error('When selecting Other School Activity for Bypass, a clear official explanation (min 10 chars) is mandatory.');
  }

  if (txt.length < 5) {
    throw new Error('Official bypass explanation must be at least 5 characters.');
  }
}
