import { Router } from 'express';
import {
  AdminController,
  adminRecoveryLookupSchema,
  adminRecoveryIssueSchema,
} from '../controllers/admin.controller';
import { requireAuth } from '../middleware/auth';
import { requireRoles } from '../middleware/rbac';
import { validateRequest } from '../middleware/validate';
import { adminRecoveryRateLimiter } from '../middleware/rateLimit';

const router = Router();

const adminOnly = requireRoles(['SUPER_ADMIN']);
const officeAdmin = requireRoles(['SUPER_ADMIN', 'OFFICE_ADMIN']);

router.use(requireAuth);

// Configuration check (no secrets exposed)
router.get('/config-check', adminOnly, AdminController.getConfigCheck);

// Administrator-Assisted Password Recovery (strictly SUPER_ADMIN only)
router.post(
  '/password-recovery/lookup',
  adminOnly,
  adminRecoveryRateLimiter,
  validateRequest({ body: adminRecoveryLookupSchema }),
  AdminController.lookupRecoveryAccount
);
router.post(
  '/password-recovery/issue',
  adminOnly,
  adminRecoveryRateLimiter,
  validateRequest({ body: adminRecoveryIssueSchema }),
  AdminController.issueRecoveryCode
);
router.get('/password-recovery/audit', adminOnly, AdminController.getRecoveryAuditHistory);

// Reconciliation endpoints
router.get('/reconciliation/finance', officeAdmin, AdminController.getFinanceReconciliation);
router.get('/reconciliation/enrollment', officeAdmin, AdminController.getEnrollmentReconciliation);
router.get('/reconciliation/attendance', officeAdmin, AdminController.getAttendanceReconciliation);

export default router;
