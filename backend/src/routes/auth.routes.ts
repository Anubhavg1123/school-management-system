import { Router } from 'express';
import {
  AuthController,
  registerSchema,
  loginSchema,
  refreshTokenSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  resetPasswordWithCodeSchema,
} from '../controllers/auth.controller';
import { validateRequest } from '../middleware/validate';
import {
  authRateLimiter,
  passwordResetRateLimiter,
  recoveryCodeVerifyRateLimiter,
} from '../middleware/rateLimit';
import { requireAuth } from '../middleware/auth';

const router = Router();

// Public routes with rate limiting
router.post('/register', authRateLimiter, validateRequest({ body: registerSchema }), AuthController.register);
router.post('/login', authRateLimiter, validateRequest({ body: loginSchema }), AuthController.login);
router.post('/refresh', authRateLimiter, validateRequest({ body: refreshTokenSchema }), AuthController.refresh);
router.post('/forgot-password', passwordResetRateLimiter, validateRequest({ body: forgotPasswordSchema }), AuthController.forgotPassword);
router.post('/reset-password', authRateLimiter, validateRequest({ body: resetPasswordSchema }), AuthController.resetPassword);
router.post(
  '/reset-password-code',
  recoveryCodeVerifyRateLimiter,
  validateRequest({ body: resetPasswordWithCodeSchema }),
  AuthController.resetPasswordWithCode
);

import mfaRoutes from './mfa.routes';

// Authenticated session routes
router.get('/me', requireAuth, AuthController.me);
router.post('/logout', requireAuth, AuthController.logout);
router.post('/logout-all', requireAuth, AuthController.logoutAll);
router.post('/change-password', requireAuth, validateRequest({ body: changePasswordSchema }), AuthController.changePassword);
router.use('/mfa', mfaRoutes);

export default router;
