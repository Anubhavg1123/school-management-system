import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { AppError } from '../middleware/errorHandler';

export const MAX_CAMPUS_ID_SEQUENCE = 99999;

/**
 * Atomically increment a named counter document in MongoDB using findAndModify ($inc).
 * Ensures concurrent requests cannot generate duplicate sequence numbers.
 */
async function nextAtomicCounterValue(counterId: string, initialFloor: number = 0): Promise<number> {
  // Ensure baseline exists if initialFloor > 0 and counter does not yet exist
  if (initialFloor > 0) {
    try {
      await prisma.$runCommandRaw({
        findAndModify: 'Counter',
        query: { _id: counterId },
        update: {
          $setOnInsert: { seq: initialFloor, updatedAt: { $date: new Date().toISOString() } },
        },
        upsert: true,
        new: true,
      });
    } catch {
      // Ignore concurrent upsert race; subsequent atomic $inc is safe
    }
  }

  const res: any = await prisma.$runCommandRaw({
    findAndModify: 'Counter',
    query: { _id: counterId },
    update: {
      $inc: { seq: 1 },
      $set: { updatedAt: { $date: new Date().toISOString() } },
    },
    upsert: true,
    new: true,
  });

  const seq = res?.value?.seq;
  if (typeof seq !== 'number' || !Number.isFinite(seq) || seq < 1) {
    throw new AppError(`Failed to acquire atomic sequence for counter '${counterId}'.`, 500, 'COUNTER_ERROR');
  }
  return seq;
}

/**
 * Generate a permanent, sequential 5-digit Campus ID ("00001" .. "99999").
 * Safely halts and alerts administrators if the 5-digit space is exhausted.
 */
export async function generateNextCampusId(actorUserId?: string): Promise<string> {
  // Respect any pre-existing highest campusId on initial MongoDB migration
  const latestStudent = await prisma.student.findFirst({
    orderBy: { campusId: 'desc' },
    select: { campusId: true },
  });
  let floor = 0;
  if (latestStudent?.campusId && /^\d{5}$/.test(latestStudent.campusId)) {
    floor = parseInt(latestStudent.campusId, 10) || 0;
  }

  const seq = await nextAtomicCounterValue('STUDENT_CAMPUS_ID', floor);
  if (seq > MAX_CAMPUS_ID_SEQUENCE) {
    // Alert administrators immediately without creating duplicates or changing format
    try {
      const admins = await prisma.user.findMany({
        where: { activeRole: 'SUPER_ADMIN', status: 'ACTIVE' },
        select: { id: true },
      });
      if (admins.length > 0) {
        await prisma.notification.createMany({
          data: admins.map((a) => ({
            userId: a.id,
            title: 'CRITICAL: 5-Digit Campus ID Sequence Exhausted',
            message: `Campus ID sequence exceeded ${MAX_CAMPUS_ID_SEQUENCE}. Admissions halted safely to prevent duplicate IDs.`,
            type: 'ERROR',
          })),
        });
      }
      if (actorUserId) {
        await prisma.auditLog.create({
          data: {
            userId: actorUserId,
            action: 'CAMPUS_ID_SEQUENCE_EXHAUSTED',
            entityType: 'Counter',
            entityId: 'STUDENT_CAMPUS_ID',
            afterState: JSON.stringify({ attemptedSeq: seq, limit: MAX_CAMPUS_ID_SEQUENCE }),
          },
        });
      }
    } catch {
      // Do not mask exhaustion error
    }
    throw new AppError(
      'Permanent 5-digit Campus ID sequence (99999) has been exhausted. New admissions are paused; contact System Administrator immediately.',
      503,
      'CAMPUS_ID_EXHAUSTED'
    );
  }

  return String(seq).padStart(5, '0');
}

/**
 * Generate an atomic, Academic-Year-scoped Enrollment Number using mandatory configurable
 * enrollmentPrefix and sequence length (3 or 4 digits, e.g., 260001).
 */
export async function generateNextEnrollmentNumber(academicYearId: string): Promise<{
  enrollmentNumber: string;
  seq: number;
  academicYearName: string;
}> {
  const academicYear = await prisma.academicYear.findUnique({ where: { id: academicYearId } });
  if (!academicYear) {
    throw new AppError('Academic year not found for enrollment number generation.', 404, 'ACADEMIC_YEAR_NOT_FOUND');
  }

  const prefix = (academicYear.enrollmentPrefix || '').trim();
  if (!prefix) {
    throw new AppError(
      `Enrollment prefix is not configured for academic year '${academicYear.name}'. Configure prefix before enrolling students.`,
      400,
      'ENROLLMENT_PREFIX_REQUIRED'
    );
  }

  const seqLength = academicYear.enrollmentSeqLength === 3 ? 3 : 4;
  const maxSeq = seqLength === 3 ? 999 : 9999;

  // Determine floor from academicYear.nextEnrollmentSeq - 1
  const floor = Math.max(0, (academicYear.nextEnrollmentSeq || 1) - 1);
  const seq = await nextAtomicCounterValue(`ENROLLMENT_YEAR_${academicYearId}`, floor);

  if (seq > maxSeq) {
    throw new AppError(
      `Enrollment sequence capacity (${maxSeq}) exhausted for academic year '${academicYear.name}'.`,
      503,
      'ENROLLMENT_SEQUENCE_EXHAUSTED'
    );
  }

  // Keep AcademicYear.nextEnrollmentSeq synchronized best-effort for visibility
  await prisma.academicYear.updateMany({
    where: { id: academicYearId, nextEnrollmentSeq: { lte: seq } },
    data: { nextEnrollmentSeq: seq + 1 },
  });

  const enrollmentNumber = `${prefix}${String(seq).padStart(seqLength, '0')}`;
  return {
    enrollmentNumber,
    seq,
    academicYearName: academicYear.name,
  };
}
