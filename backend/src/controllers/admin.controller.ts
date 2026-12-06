import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { ReconciliationService } from '../services/reconciliation.service';
import { AuthService } from '../services/auth.service';
import { sendSuccess } from '../utils/response';
import { AuthRequest } from '../types';

export const adminRecoveryLookupSchema = z.object({
  email: z.string().email('Valid email address is required'),
});

export const adminRecoveryIssueSchema = z.object({
  targetEmail: z.string().email('Valid target account email is required'),
  adminPassword: z.string().min(1, 'Administrator password is required for re-authentication'),
});

export class AdminController {
  /**
   * GET /api/admin/config-check
   * Returns non-secret configuration summary
   */
  static async getConfigCheck(req: Request, res: Response, next: NextFunction) {
    try {
      const configStatus = {
        nodeEnv: process.env.NODE_ENV || 'development',
        apiPrefix: process.env.API_PREFIX || '/api',
        corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
        databaseUrl: process.env.DATABASE_URL ? 'CONFIGURED' : 'NOT_SET',
        jwtAccessSecret: process.env.JWT_ACCESS_SECRET
          ? process.env.JWT_ACCESS_SECRET.length >= 32 ? 'STRONG' : 'WEAK'
          : 'NOT_SET',
        jwtRefreshSecret: process.env.JWT_REFRESH_SECRET
          ? process.env.JWT_REFRESH_SECRET.length >= 32 ? 'STRONG' : 'WEAK'
          : 'NOT_SET',
        whatsapp: process.env.WHATSAPP_ACCESS_TOKEN ? 'CONFIGURED' : 'NOT_SET',
        email: (process.env.SMTP_HOST || process.env.SENDGRID_API_KEY) ? 'CONFIGURED' : 'NOT_SET',
        paymentGateway: process.env.PAYMENT_GATEWAY_KEY ? 'CONFIGURED' : 'NOT_SET',
        mfaAvailable: true,
        rateLimitingEnabled: true,
        helmetEnabled: true,
        requestCorrelationIdsEnabled: true,
      };

      return sendSuccess(res, configStatus, 200);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/admin/reconciliation/finance
   */
  static async getFinanceReconciliation(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await ReconciliationService.getFinanceReconciliation();
      return sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/admin/reconciliation/enrollment
   */
  static async getEnrollmentReconciliation(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await ReconciliationService.getEnrollmentReconciliation();
      return sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/admin/reconciliation/attendance
   */
  static async getAttendanceReconciliation(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await ReconciliationService.getAttendanceReconciliation();
      return sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/admin/password-recovery/lookup
   * SUPER_ADMIN account lookup by registered email
   */
  static async lookupRecoveryAccount(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const userAgent = req.get('user-agent');
      const result = await AuthService.lookupAccountForAdminRecovery(
        req.user!.id,
        req.body.email,
        typeof ipAddress === 'string' ? ipAddress : undefined,
        userAgent
      );
      return sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/admin/password-recovery/issue
   * Re-authenticates SUPER_ADMIN and issues a single-use 10-minute recovery code once
   */
  static async issueRecoveryCode(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const userAgent = req.get('user-agent');
      const result = await AuthService.issueAdminRecoveryCode({
        adminUserId: req.user!.id,
        targetEmail: req.body.targetEmail,
        adminPassword: req.body.adminPassword,
        ipAddress: typeof ipAddress === 'string' ? ipAddress : undefined,
        userAgent,
      });
      res.setHeader('Cache-Control', 'no-store');
      return sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/admin/password-recovery/audit
   * Returns non-secret password recovery audit log entries and SMTP availability flag
   */
  static async getRecoveryAuditHistory(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await AuthService.getAdminRecoveryAuditHistory(25);
      return sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
}
