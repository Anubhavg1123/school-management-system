import { prisma } from '../prisma';
import { AppError } from '../middleware/errorHandler';
import { UserRoleEnum } from '../types';

export interface CreateNoticePayload {
  title: string;
  content: string;
  noticeType?: string; // GENERAL, ACADEMIC, HOLIDAY, EVENT, EMERGENCY, FEE, ATTENDANCE, CLASS
  priority?: string; // LOW, MEDIUM, HIGH, URGENT
  publishDate?: string;
  expiryDate?: string;
  targetAudience: string; // ALL, STUDENTS, FACULTY, NON_FACULTY, OFFICE_STAFF, CLASS, SECTION, SPECIFIC_USER, PARENT_GUARDIAN
  classId?: string;
  sectionId?: string;
  targetUserId?: string;
  targetStudentId?: string;
  attachments?: any[];
  requireAcknowledgment?: boolean;
}

export class NoticeService {
  /**
   * 1. Create & Publish Notice with Role-Based Audience Authorization Checks
   */
  static async createNotice(userId: string, activeRole: string, payload: CreateNoticePayload) {
    if (!payload.title || !payload.content || !payload.targetAudience) {
      throw new AppError('Notice title, content, and target audience are required.', 400);
    }

    // Role-based targeting authorization checks
    if (payload.targetAudience === 'ALL' || payload.noticeType === 'EMERGENCY') {
      if (activeRole !== UserRoleEnum.SUPER_ADMIN && activeRole !== UserRoleEnum.OFFICE_ADMIN) {
        throw new AppError(
          'Authorization violation: Only Principal / Super Admin or Office Admin can issue institution-wide or emergency notices.',
          403,
          'FORBIDDEN_AUDIENCE_TARGETING'
        );
      }
    }

    if (payload.targetAudience === 'CLASS' || payload.classId) {
      if (activeRole === UserRoleEnum.FACULTY) {
        const faculty = await prisma.faculty.findUnique({ where: { userId } });
        if (!faculty) {
          throw new AppError('Faculty profile not found.', 404);
        }
        // Verify faculty assignment to class
        const assignment = await prisma.facultySubjectAssignment.findFirst({
          where: { facultyId: faculty.id, classId: payload.classId, status: 'ACTIVE' },
        });
        if (!assignment) {
          throw new AppError('Authorization violation: Faculty can only publish notices to assigned classes.', 403);
        }
      }
    }

    const now = new Date();
    const pubDate = payload.publishDate ? new Date(payload.publishDate) : now;
    const expDate = payload.expiryDate ? new Date(payload.expiryDate) : null;

    const isScheduled = pubDate > now;
    const initialStatus = isScheduled ? 'SCHEDULED' : 'PUBLISHED';

    const notice = await prisma.notice.create({
      data: {
        title: payload.title,
        content: payload.content,
        noticeType: payload.noticeType || 'GENERAL',
        priority: payload.priority || 'MEDIUM',
        publishDate: pubDate,
        expiryDate: expDate,
        createdByUserId: userId,
        targetAudience: payload.targetAudience,
        classId: payload.classId || null,
        sectionId: payload.sectionId || null,
        targetUserId: payload.targetUserId || null,
        targetStudentId: payload.targetStudentId || null,
        attachments: payload.attachments ? JSON.stringify(payload.attachments) : null,
        status: initialStatus,
        requireAcknowledgment: payload.requireAcknowledgment || false,
      },
      include: {
        createdBy: { select: { firstName: true, lastName: true, email: true } },
        class: { select: { name: true, code: true } },
      },
    });

    // Audit Log
    await prisma.auditLog.create({
      data: {
        userId,
        action: 'NOTICE_CREATED',
        entityType: 'Notice',
        entityId: notice.id,
        afterState: JSON.stringify({ title: notice.title, audience: notice.targetAudience, status: notice.status }),
      },
    });

    return notice;
  }

  /**
   * 2. Estimate Recipient Count Before Mass Notice Broadcast
   */
  static async estimateRecipientCount(targetAudience: string, classId?: string, sectionId?: string) {
    let count = 0;

    switch (targetAudience) {
      case 'ALL':
        count = await prisma.user.count({ where: { status: 'ACTIVE' } });
        break;
      case 'STUDENTS':
        count = await prisma.student.count({ where: { status: 'ACTIVE' } });
        break;
      case 'FACULTY':
        count = await prisma.faculty.count({ where: { status: 'ACTIVE' } });
        break;
      case 'NON_FACULTY':
        count = await prisma.user.count({ where: { activeRole: 'NON_FACULTY', status: 'ACTIVE' } });
        break;
      case 'CLASS':
        if (classId) {
          count = await prisma.student.count({
            where: { section: { classId }, status: 'ACTIVE' },
          });
        }
        break;
      case 'SECTION':
        if (sectionId) {
          count = await prisma.student.count({
            where: { sectionId, status: 'ACTIVE' },
          });
        }
        break;
      default:
        count = 1;
    }

    return { targetAudience, estimatedRecipients: count };
  }

  /**
   * 3. Retrieve Unexpired Active Notice Board for User
   */
  static async getNoticesForUser(userId: string, activeRole: string, params?: { search?: string; type?: string }) {
    const now = new Date();

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        facultyProfile: true,
        studentProfile: true,
      },
    });

    if (!user) {
      throw new AppError('User not found.', 404);
    }

    const where: any = {
      status: 'PUBLISHED',
      publishDate: { lte: now },
      OR: [
        { expiryDate: null },
        { expiryDate: { gte: now } },
      ],
    };

    if (params?.type) where.noticeType = params.type;
    if (params?.search) {
      where.AND = [
        {
          OR: [
            { title: { contains: params.search } },
            { content: { contains: params.search } },
          ],
        },
      ];
    }

    const allNotices = await prisma.notice.findMany({
      where,
      include: {
        createdBy: { select: { firstName: true, lastName: true, email: true } },
        class: { select: { name: true } },
        acknowledgments: { where: { userId } },
      },
      orderBy: [{ priority: 'desc' }, { publishDate: 'desc' }],
    });

    return allNotices.map((n) => {
      const isAcknowledged = n.acknowledgments.length > 0;
      return {
        id: n.id,
        title: n.title,
        content: n.content,
        noticeType: n.noticeType,
        priority: n.priority,
        publishDate: n.publishDate,
        expiryDate: n.expiryDate,
        targetAudience: n.targetAudience,
        author: `${n.createdBy.firstName} ${n.createdBy.lastName}`,
        className: n.class?.name,
        requireAcknowledgment: n.requireAcknowledgment,
        isAcknowledged,
        attachments: n.attachments ? JSON.parse(n.attachments) : [],
      };
    });
  }

  /**
   * 4. Acknowledge Mandatory Notice
   */
  static async acknowledgeNotice(userId: string, noticeId: string, ipAddress?: string) {
    const notice = await prisma.notice.findUnique({ where: { id: noticeId } });
    if (!notice) {
      throw new AppError('Notice not found.', 404);
    }

    if (!notice.requireAcknowledgment) {
      throw new AppError('This notice does not require formal acknowledgment.', 400);
    }

    const ack = await prisma.noticeAcknowledgment.upsert({
      where: {
        noticeId_userId: {
          noticeId,
          userId,
        },
      },
      update: {
        acknowledgedAt: new Date(),
        ipAddress,
      },
      create: {
        noticeId,
        userId,
        acknowledgedAt: new Date(),
        ipAddress,
      },
    });

    return ack;
  }

  /**
   * 5. Background Scheduler Worker: Auto-Publish Scheduled Notices & Auto-Expire Passed Notices
   */
  static async processScheduledAndExpiredNotices() {
    const now = new Date();

    // Publish scheduled notices whose publish date has arrived
    const published = await prisma.notice.updateMany({
      where: {
        status: 'SCHEDULED',
        publishDate: { lte: now },
      },
      data: { status: 'PUBLISHED' },
    });

    // Mark passed notices as EXPIRED (Preserving historical data and audit logs!)
    const expired = await prisma.notice.updateMany({
      where: {
        status: 'PUBLISHED',
        expiryDate: { lte: now },
      },
      data: { status: 'EXPIRED' },
    });

    return { publishedCount: published.count, expiredCount: expired.count };
  }
}
