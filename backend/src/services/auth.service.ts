import crypto from 'crypto';
import { prisma } from '../prisma';
import { hashPassword, comparePassword, validatePasswordStrength } from '../utils/password';
import { generateAccessToken, generateRefreshToken, hashTokenString, verifyRefreshToken } from '../utils/jwt';
import { AppError } from '../middleware/errorHandler';
import { config } from '../config';
import { AuditService } from './audit.service';
import { EmailService } from './email.service';
import { logger } from '../utils/logger';
import { UserStatusEnum, RegistrationStatusEnum, UserRoleEnum } from '../types';

const RECOVERY_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function normalizeRecoveryCode(rawCode: string): string {
  return (rawCode || '').replace(/[\s-]+/g, '').toUpperCase().trim();
}

function generateAdminRecoveryCode(): string {
  const chars: string[] = [];
  for (let i = 0; i < 16; i += 1) {
    chars.push(RECOVERY_CODE_ALPHABET[crypto.randomInt(0, RECOVERY_CODE_ALPHABET.length)]);
  }
  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}-${chars.slice(12, 16).join('')}`;
}

let adminRecoveryIndexesEnsured = false;

async function ensureAdminRecoveryIndexes(): Promise<void> {
  if (adminRecoveryIndexesEnsured) return;
  try {
    await prisma.$runCommandRaw({
      createIndexes: 'AdminRecoveryCode',
      indexes: [
        { key: { codeHash: 1 }, name: 'AdminRecoveryCode_codeHash_key', unique: true },
        { key: { userId: 1, isUsed: 1 }, name: 'AdminRecoveryCode_userId_isUsed_idx' },
        { key: { issuedByUserId: 1 }, name: 'AdminRecoveryCode_issuedByUserId_idx' },
        { key: { expiresAt: 1 }, name: 'AdminRecoveryCode_expiresAt_idx' },
      ],
    });
    adminRecoveryIndexesEnsured = true;
  } catch {
    // Idempotent best-effort sync on serverless cold starts
  }
}

export class AuthService {
  static async register(data: {
    email: string;
    username: string;
    password: string;
    firstName: string;
    lastName: string;
    phone?: string;
    whatsAppNumber?: string;
    altPhone?: string;
    dob?: string;
    gender?: string;
    address?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    userCategory?: string;
    requestedRole?: string;
    applicationNotes?: string;
    idProofUrl?: string;
    idProofType?: string;
    idProofNumber?: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    // Validate password strength
    const strength = validatePasswordStrength(data.password);
    if (!strength.valid) {
      throw new AppError(strength.message || 'Weak password.', 400, 'WEAK_PASSWORD');
    }

    // Check if email or username exists
    const existingEmail = await prisma.user.findUnique({ where: { email: data.email.toLowerCase() } });
    if (existingEmail) {
      throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
    }

    const existingUsername = await prisma.user.findFirst({ where: { username: data.username.toLowerCase() } });
    if (existingUsername) {
      throw new AppError('This username is already taken.', 409, 'USERNAME_TAKEN');
    }

    // Disallow self-registration for higher administrative / leadership roles
    const forbiddenSelfRoles = ['HOD', 'SUPER_ADMIN', 'PRINCIPAL', 'COORDINATOR', 'CLASS_COORDINATOR'];
    if (data.requestedRole && forbiddenSelfRoles.includes(data.requestedRole.toUpperCase())) {
      throw new AppError(
        'Administrative leadership roles (Principal, Class Coordinator) cannot be requested via self-registration. They must be assigned by school authorities.',
        400,
        'UNAUTHORIZED_ROLE_REQUEST'
      );
    }

    // Resolve requested role from category if needed
    let targetRoleName = (data.requestedRole || '').trim().toUpperCase();
    if (!targetRoleName || targetRoleName === 'ADMINISTRATIVE') {
      if (data.userCategory === 'TEACHING_STAFF') targetRoleName = 'FACULTY';
      else if (data.userCategory === 'NON_TEACHING_STAFF') targetRoleName = 'NON_FACULTY';
      else if (data.userCategory === 'ADMINISTRATIVE') targetRoleName = 'OFFICE_ADMIN';
      else if (data.userCategory === 'STUDENT') targetRoleName = 'STUDENT';
      else targetRoleName = 'PARENT';
    }

    // Find requested role
    const role = await prisma.role.findUnique({ where: { name: targetRoleName } });
    if (!role) {
      throw new AppError(`Invalid role requested: ${targetRoleName}`, 400, 'INVALID_ROLE');
    }

    // Hash password
    const passwordHash = await hashPassword(data.password);

    // Create user and registration request in transaction
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: data.email.toLowerCase(),
          username: data.username.toLowerCase(),
          passwordHash,
          firstName: data.firstName,
          lastName: data.lastName,
          phone: data.phone || null,
          whatsAppNumber: data.whatsAppNumber || null,
          altPhone: data.altPhone || null,
          dob: data.dob ? new Date(data.dob) : null,
          gender: data.gender || null,
          address: data.address || null,
          emergencyContactName: data.emergencyContactName || null,
          emergencyContactPhone: data.emergencyContactPhone || null,
          userCategory: data.userCategory || 'TEACHING_STAFF',
          idProofType: data.idProofType || null,
          idProofNumber: data.idProofNumber || null,
          status: UserStatusEnum.PENDING_APPROVAL,
        },
      });

      const registration = await tx.registrationRequest.create({
        data: {
          userId: user.id,
          requestedRoleId: role.id,
          dob: data.dob ? new Date(data.dob) : null,
          gender: data.gender || null,
          whatsAppNumber: data.whatsAppNumber || null,
          altPhone: data.altPhone || null,
          address: data.address || null,
          emergencyContactName: data.emergencyContactName || null,
          emergencyContactPhone: data.emergencyContactPhone || null,
          userCategory: data.userCategory || 'TEACHING_STAFF',
          applicationNotes: data.applicationNotes || null,
          idProofUrl: data.idProofUrl || null,
          status: RegistrationStatusEnum.PENDING,
        },
      });

      return { user, registration };
    });

    // Audit log
    await AuditService.log({
      userId: result.user.id,
      action: 'USER_REGISTRATION_SUBMITTED',
      entityType: 'RegistrationRequest',
      entityId: result.registration.id,
      afterState: { email: result.user.email, role: targetRoleName },
      ipAddress: data.ipAddress,
      userAgent: data.userAgent,
    });

    return {
      message: 'Registration request submitted successfully. It will be reviewed by an administrator.',
      registrationId: result.registration.id,
      status: 'PENDING_APPROVAL',
    };
  }

  static async login(data: {
    identifier: string; // email or username
    password: string;
    selectedRole?: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const identifier = data.identifier.toLowerCase().trim();

    // Find user by email or username
    const user = await prisma.user.findFirst({
      where: {
        OR: [{ email: identifier }, { username: identifier }],
      },
      include: {
        userRoles: {
          include: {
            role: {
              include: {
                rolePermissions: {
                  include: {
                    permission: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!user) {
      await AuditService.log({
        action: 'LOGIN_FAILED_UNKNOWN_USER',
        entityType: 'User',
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
        status: 'FAILURE',
        errorMessage: `Unknown identifier attempted: ${identifier}`,
      });
      throw new AppError('Invalid email/username or password.', 401, 'INVALID_CREDENTIALS');
    }

    // Check account lockout
    if (user.status === UserStatusEnum.LOCKED || (user.lockoutUntil && new Date() < user.lockoutUntil)) {
      if (user.lockoutUntil && new Date() < user.lockoutUntil) {
        const remainingMinutes = Math.ceil((user.lockoutUntil.getTime() - Date.now()) / 60000);
        await AuditService.log({
          userId: user.id,
          action: 'LOGIN_BLOCKED_LOCKED_ACCOUNT',
          entityType: 'User',
          entityId: user.id,
          ipAddress: data.ipAddress,
          userAgent: data.userAgent,
          status: 'FAILURE',
          errorMessage: `Account locked. ${remainingMinutes} mins remaining.`,
        });
        throw new AppError(
          `Account is locked due to too many failed attempts. Try again in ${remainingMinutes} minute(s).`,
          403,
          'ACCOUNT_LOCKED'
        );
      } else {
        // Lockout expired, reset lockout
        await prisma.user.update({
          where: { id: user.id },
          data: { failedLoginAttempts: 0, lockoutUntil: null, status: UserStatusEnum.ACTIVE },
        });
      }
    }

    // Check password
    const isPasswordValid = await comparePassword(data.password, user.passwordHash);
    if (!isPasswordValid) {
      const newAttempts = user.failedLoginAttempts + 1;
      const willLockout = newAttempts >= config.security.maxLoginAttempts;
      const lockoutUntil = willLockout
        ? new Date(Date.now() + config.security.lockoutDurationMinutes * 60 * 1000)
        : null;

      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: newAttempts,
          lockoutUntil,
          status: willLockout ? UserStatusEnum.LOCKED : user.status,
        },
      });

      await AuditService.log({
        userId: user.id,
        action: willLockout ? 'ACCOUNT_LOCKOUT_TRIGGERED' : 'LOGIN_FAILED_INVALID_PASSWORD',
        entityType: 'User',
        entityId: user.id,
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
        status: 'FAILURE',
        errorMessage: willLockout ? 'Max failed login attempts exceeded. Account locked.' : `Attempt ${newAttempts}`,
      });

      if (willLockout) {
        throw new AppError(
          `Maximum login attempts exceeded. Your account has been temporarily locked for ${config.security.lockoutDurationMinutes} minutes.`,
          403,
          'ACCOUNT_LOCKED'
        );
      }

      throw new AppError('Invalid email/username or password.', 401, 'INVALID_CREDENTIALS');
    }

    // Check account status
    if (user.status === UserStatusEnum.PENDING_APPROVAL || user.status === 'PENDING_APPROVAL') {
      throw new AppError(
        'Your registration is currently pending review by an administrator.',
        403,
        'ACCOUNT_PENDING_APPROVAL'
      );
    }

    if (
      user.status === UserStatusEnum.APPROVED_PENDING_ROLE ||
      user.status === 'APPROVED_PENDING_ROLE' ||
      user.status === 'ROLE_ASSIGNMENT_REQUIRED'
    ) {
      throw new AppError(
        'Account status: APPROVED — ROLE ASSIGNMENT REQUIRED. Login is blocked until an administrator assigns your operational role.',
        403,
        'ROLE_ASSIGNMENT_REQUIRED'
      );
    }

    if (user.status === UserStatusEnum.SUSPENDED) {
      throw new AppError('Your account has been suspended. Please contact the administrator.', 403, 'ACCOUNT_SUSPENDED');
    }

    if (user.status === UserStatusEnum.INACTIVE) {
      throw new AppError('Your account is deactivated. Please contact the administrator.', 403, 'ACCOUNT_INACTIVE');
    }

    // Extract roles (excluding deprecated HOD role)
    const assignedRoles = user.userRoles.map((ur) => ur.role.name).filter((r) => r !== 'HOD');
    if (assignedRoles.length === 0) {
      throw new AppError(
        'Account status: APPROVED — ROLE ASSIGNMENT REQUIRED. Login is blocked until an administrator assigns your operational role.',
        403,
        'ROLE_ASSIGNMENT_REQUIRED'
      );
    }

    // Role Selection Verification
    let activeRole =
      user.activeRole && assignedRoles.includes(user.activeRole)
        ? user.activeRole
        : assignedRoles[0];
    if (data.selectedRole) {
      if (!assignedRoles.includes(data.selectedRole)) {
        await AuditService.log({
          userId: user.id,
          action: 'LOGIN_ROLE_SPOOF_ATTEMPT',
          entityType: 'User',
          entityId: user.id,
          ipAddress: data.ipAddress,
          userAgent: data.userAgent,
          status: 'FAILURE',
          errorMessage: `User attempted to log in as ${data.selectedRole} but only possesses [${assignedRoles.join(', ')}]`,
        });
        throw new AppError(
          `Unauthorized: You do not have the '${data.selectedRole}' role assigned to your account.`,
          403,
          'ROLE_NOT_ASSIGNED'
        );
      }
      activeRole = data.selectedRole;
    }

    // Permissions
    const permissionSet = new Set<string>();
    for (const ur of user.userRoles) {
      for (const rp of ur.role.rolePermissions) {
        permissionSet.add(rp.permission.code);
      }
    }
    const permissions = Array.from(permissionSet);

    // Reset failed attempts & update last login
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockoutUntil: null,
        lastLoginAt: new Date(),
      },
    });

    // Generate tokens
    const tokenPayload = {
      userId: user.id,
      email: user.email,
      username: user.username || undefined,
      roles: assignedRoles,
      activeRole,
    };

    const accessToken = generateAccessToken(tokenPayload);
    const { token: refreshToken, hash: refreshTokenHash, expiresAt: refreshExpiresAt } = generateRefreshToken(tokenPayload);

    // Save refresh token
    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: refreshTokenHash,
        deviceInfo: data.userAgent || 'Unknown Device',
        expiresAt: refreshExpiresAt,
      },
    });

    // Audit log successful login
    await AuditService.log({
      userId: user.id,
      action: 'USER_LOGIN_SUCCESS',
      entityType: 'User',
      entityId: user.id,
      afterState: { role: activeRole },
      ipAddress: data.ipAddress,
      userAgent: data.userAgent,
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
        phone: user.phone,
        whatsAppNumber: user.whatsAppNumber,
        userCategory: user.userCategory,
        status: user.status,
        roles: assignedRoles,
        activeRole,
        permissions,
      },
      tokens: {
        accessToken,
        refreshToken,
        expiresIn: config.jwt.accessExpiresIn,
      },
    };
  }

  static async refreshToken(refreshTokenStr: string, ipAddress?: string, userAgent?: string) {
    let payload;
    try {
      payload = verifyRefreshToken(refreshTokenStr);
    } catch {
      throw new AppError('Invalid or expired refresh token.', 401, 'INVALID_REFRESH_TOKEN');
    }

    const tokenHash = hashTokenString(refreshTokenStr);

    const tokenRecord = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { include: { userRoles: { include: { role: true } } } } },
    });

    if (!tokenRecord || tokenRecord.isRevoked || new Date() > tokenRecord.expiresAt) {
      throw new AppError('Refresh token has been revoked or expired.', 401, 'REFRESH_TOKEN_EXPIRED');
    }

    // Revoke old refresh token (Token Rotation)
    await prisma.refreshToken.update({
      where: { id: tokenRecord.id },
      data: { isRevoked: true },
    });

    const user = tokenRecord.user;
    if (user.status !== UserStatusEnum.ACTIVE) {
      throw new AppError('User account is not active.', 403, 'ACCOUNT_INACTIVE');
    }

    const assignedRoles = user.userRoles.map((ur) => ur.role.name).filter((r) => r !== 'HOD');
    const activeRole = payload.activeRole && assignedRoles.includes(payload.activeRole)
      ? payload.activeRole
      : (user.activeRole && assignedRoles.includes(user.activeRole) ? user.activeRole : assignedRoles[0]);

    if (!activeRole) {
      throw new AppError('ROLE_ASSIGNMENT_REQUIRED', 403, 'ROLE_ASSIGNMENT_REQUIRED');
    }

    const newTokenPayload = {
      userId: user.id,
      email: user.email,
      username: user.username || undefined,
      roles: assignedRoles,
      activeRole,
    };

    const newAccessToken = generateAccessToken(newTokenPayload);
    const { token: newRefreshToken, hash: newRefreshTokenHash, expiresAt } = generateRefreshToken(newTokenPayload);

    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: newRefreshTokenHash,
        deviceInfo: userAgent || 'Unknown Device',
        expiresAt,
      },
    });

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
    };
  }

  static async logout(userId: string, refreshTokenStr?: string, ipAddress?: string) {
    if (refreshTokenStr) {
      const tokenHash = hashTokenString(refreshTokenStr);
      await prisma.refreshToken.updateMany({
        where: { tokenHash },
        data: { isRevoked: true },
      });
    }

    await AuditService.log({
      userId,
      action: 'USER_LOGOUT',
      entityType: 'User',
      entityId: userId,
      ipAddress,
    });

    return { message: 'Logged out successfully.' };
  }

  static async logoutAllSessions(userId: string, ipAddress?: string) {
    await prisma.refreshToken.updateMany({
      where: { userId, isRevoked: false },
      data: { isRevoked: true },
    });

    await AuditService.log({
      userId,
      action: 'USER_LOGOUT_ALL_SESSIONS',
      entityType: 'User',
      entityId: userId,
      ipAddress,
    });

    return { message: 'All active sessions have been revoked successfully.' };
  }

  static async changePassword(
    userId: string,
    currentPass: string,
    newPass: string,
    ipAddress?: string
  ) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
    }

    const isMatch = await comparePassword(currentPass, user.passwordHash);
    if (!isMatch) {
      throw new AppError('Current password does not match.', 400, 'INCORRECT_PASSWORD');
    }

    const strength = validatePasswordStrength(newPass);
    if (!strength.valid) {
      throw new AppError(strength.message || 'Weak new password.', 400, 'WEAK_PASSWORD');
    }

    const newHash = await hashPassword(newPass);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: userId },
        data: { passwordHash: newHash },
      }),
      // Revoke all existing refresh tokens upon password change
      prisma.refreshToken.updateMany({
        where: { userId, isRevoked: false },
        data: { isRevoked: true },
      }),
    ]);

    await AuditService.log({
      userId,
      action: 'PASSWORD_CHANGED',
      entityType: 'User',
      entityId: userId,
      ipAddress,
    });

    return { message: 'Password updated successfully. Please log in again.' };
  }

  static async requestPasswordReset(email: string, ipAddress?: string, userAgent?: string) {
    const normalizedEmail = email.toLowerCase().trim();
    const genericResponse = {
      message:
        'If an active account matching that email exists in School Academy, a password reset link has been processed.',
      emailDeliveryConfigured: EmailService.isConfigured(),
    };

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        email: true,
        firstName: true,
        status: true,
      },
    });

    // Only allow password reset for existing active/locked accounts; never expose existence, never create accounts
    if (!user || (user.status !== UserStatusEnum.ACTIVE && user.status !== UserStatusEnum.LOCKED)) {
      return genericResponse;
    }

    // Invalidate any prior unused reset tokens for this user
    await prisma.passwordResetToken.updateMany({
      where: { userId: user.id, isUsed: false },
      data: { isUsed: true, usedAt: new Date() },
    });

    // 256-bit cryptographically secure random single-use token; store ONLY SHA-256 hash
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashTokenString(rawToken);
    const expiresAt = new Date(Date.now() + 20 * 60 * 1000); // 20 minutes

    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
        isUsed: false,
      },
    });

    const frontendBase = (
      process.env.FRONTEND_URL ||
      config.security.corsOrigin.split(',')[0] ||
      'http://localhost:5173'
    )
      .trim()
      .replace(/\/$/, '');
    const resetLink = `${frontendBase}/reset-password?token=${rawToken}`;

    let delivered = false;
    try {
      await EmailService.sendEmail({
        toEmail: user.email,
        userId: user.id,
        subject: 'School Academy — Password Reset Request',
        bodyText: [
          `Hello ${user.firstName || 'User'},`,
          '',
          'We received a request to reset your School Academy portal password.',
          `Open the link below within 20 minutes to choose a new password (single-use link):`,
          resetLink,
          '',
          'If you did not request a password reset, you can safely ignore this message.',
          '',
          'Regards,',
          'School Academy Administration',
        ].join('\n'),
        bodyHtml: `
          <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;color:#0f172a;">
            <h2 style="color:#1e293b;">School Academy — Password Reset</h2>
            <p>Hello ${user.firstName || 'User'},</p>
            <p>We received a request to reset your School Academy account password. This single-use link expires in <strong>20 minutes</strong>.</p>
            <p style="margin:24px 0;">
              <a href="${resetLink}" style="background:#4f46e5;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block;">
                Reset Password
              </a>
            </p>
            <p style="font-size:12px;color:#475569;">If you did not request this reset, please ignore this email.</p>
          </div>
        `,
      });
      delivered = true;
    } catch (err: any) {
      // Never log rawToken or resetLink; accurately record delivery failure/unconfigured status
      logger.warn(`Password reset email delivery unavailable for userId=${user.id}: ${err?.code || 'EMAIL_ERROR'}`);
    }

    await AuditService.log({
      userId: user.id,
      action: 'PASSWORD_RESET_REQUESTED',
      entityType: 'User',
      entityId: user.id,
      afterState: { emailDelivered: delivered, expiresAt: expiresAt.toISOString() },
      ipAddress,
      userAgent,
    });

    return genericResponse;
  }

  static async resetPassword(params: {
    token: string;
    newPassword: string;
    confirmPassword?: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    if (params.confirmPassword !== undefined && params.newPassword !== params.confirmPassword) {
      throw new AppError('New password and confirmation password do not match.', 400, 'PASSWORD_MISMATCH');
    }

    const strength = validatePasswordStrength(params.newPassword);
    if (!strength.valid) {
      throw new AppError(strength.message || 'Weak password.', 400, 'WEAK_PASSWORD');
    }

    const trimmedToken = (params.token || '').trim();
    if (trimmedToken.length < 32) {
      throw new AppError('Invalid, used, or expired password reset token.', 400, 'INVALID_RESET_TOKEN');
    }

    const tokenHash = hashTokenString(trimmedToken);
    const resetRecord = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: { select: { id: true, status: true } } },
    });

    if (
      !resetRecord ||
      resetRecord.isUsed ||
      resetRecord.expiresAt <= new Date() ||
      (resetRecord.user.status !== UserStatusEnum.ACTIVE && resetRecord.user.status !== UserStatusEnum.LOCKED)
    ) {
      throw new AppError(
        'This password reset link is invalid, has already been used, or has expired.',
        400,
        'INVALID_OR_EXPIRED_RESET_TOKEN'
      );
    }

    const newHash = await hashPassword(params.newPassword);
    const usedTimestamp = new Date();

    await prisma.$transaction(async (tx) => {
      // Atomic single-use claim prevents concurrent token replay
      const claimed = await tx.passwordResetToken.updateMany({
        where: {
          id: resetRecord.id,
          isUsed: false,
          expiresAt: { gt: usedTimestamp },
        },
        data: { isUsed: true, usedAt: usedTimestamp },
      });

      if (claimed.count !== 1) {
        throw new AppError(
          'This password reset link has already been used or expired.',
          400,
          'INVALID_OR_EXPIRED_RESET_TOKEN'
        );
      }

      // Preserve roles, permissions, and account status; only update passwordHash and clear lockouts
      await tx.user.update({
        where: { id: resetRecord.userId },
        data: {
          passwordHash: newHash,
          failedLoginAttempts: 0,
          lockoutUntil: null,
        },
      });

      // Invalidate all remaining reset tokens and all active refresh sessions
      await tx.passwordResetToken.updateMany({
        where: { userId: resetRecord.userId, isUsed: false },
        data: { isUsed: true, usedAt: usedTimestamp },
      });

      await tx.refreshToken.updateMany({
        where: { userId: resetRecord.userId, isRevoked: false },
        data: { isRevoked: true },
      });
    });

    await AuditService.log({
      userId: resetRecord.userId,
      action: 'PASSWORD_RESET_COMPLETED',
      entityType: 'User',
      entityId: resetRecord.userId,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });

    return {
      message: 'Your School Academy password has been reset successfully. You can now log in with your new password.',
    };
  }

  static async lookupAccountForAdminRecovery(
    adminUserId: string,
    targetEmail: string,
    ipAddress?: string,
    userAgent?: string
  ) {
    const adminUser = await prisma.user.findUnique({
      where: { id: adminUserId },
      include: { userRoles: { include: { role: true } } },
    });

    const isSuperAdmin =
      adminUser &&
      adminUser.status === UserStatusEnum.ACTIVE &&
      (adminUser.activeRole === UserRoleEnum.SUPER_ADMIN ||
        adminUser.userRoles.some((ur) => ur.role.name === UserRoleEnum.SUPER_ADMIN));

    if (!isSuperAdmin) {
      throw new AppError('Only an active Super Administrator can look up accounts for recovery.', 403, 'FORBIDDEN');
    }

    const normalizedEmail = targetEmail.toLowerCase().trim();
    const targetUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        email: true,
        username: true,
        firstName: true,
        lastName: true,
        activeRole: true,
        status: true,
        lockoutUntil: true,
        lastLoginAt: true,
      },
    });

    const eligibleStatuses = new Set<string>([UserStatusEnum.ACTIVE, UserStatusEnum.LOCKED]);
    const eligibleForRecovery = Boolean(targetUser && eligibleStatuses.has(targetUser.status));

    await AuditService.log({
      userId: adminUser.id,
      action: 'ADMIN_RECOVERY_ACCOUNT_LOOKUP',
      entityType: 'User',
      entityId: targetUser?.id || null,
      afterState: {
        adminEmail: adminUser.email,
        targetEmail: normalizedEmail,
        found: Boolean(targetUser),
        eligibleForRecovery,
      },
      status: targetUser ? 'SUCCESS' : 'FAILURE',
      errorMessage: targetUser ? null : 'Account not found for email lookup',
      ipAddress,
      userAgent,
    });

    if (!targetUser) {
      return { found: false, account: null };
    }

    return {
      found: true,
      account: {
        id: targetUser.id,
        email: targetUser.email,
        username: targetUser.username,
        firstName: targetUser.firstName,
        lastName: targetUser.lastName,
        activeRole: targetUser.activeRole,
        status: targetUser.status,
        isLocked: Boolean(targetUser.lockoutUntil && targetUser.lockoutUntil > new Date()),
        lastLoginAt: targetUser.lastLoginAt,
        eligibleForRecovery,
        ineligibilityReason: eligibleForRecovery
          ? null
          : `Accounts with status "${targetUser.status}" are not eligible for password recovery.`,
      },
    };
  }

  static async issueAdminRecoveryCode(params: {
    adminUserId: string;
    targetEmail: string;
    adminPassword: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const normalizedEmail = params.targetEmail.toLowerCase().trim();

    const adminUser = await prisma.user.findUnique({
      where: { id: params.adminUserId },
      include: { userRoles: { include: { role: true } } },
    });

    const isSuperAdmin =
      adminUser &&
      adminUser.status === UserStatusEnum.ACTIVE &&
      (adminUser.activeRole === UserRoleEnum.SUPER_ADMIN ||
        adminUser.userRoles.some((ur) => ur.role.name === UserRoleEnum.SUPER_ADMIN));

    if (!isSuperAdmin) {
      throw new AppError(
        'Access denied. Only an active Super Administrator can issue recovery codes.',
        403,
        'FORBIDDEN'
      );
    }

    const reauthValid = await comparePassword(params.adminPassword, adminUser.passwordHash);
    if (!reauthValid) {
      await AuditService.log({
        userId: adminUser.id,
        action: 'ADMIN_RECOVERY_CODE_ISSUED',
        entityType: 'User',
        afterState: {
          adminEmail: adminUser.email,
          targetEmail: normalizedEmail,
          outcome: 'REAUTHENTICATION_FAILED',
        },
        status: 'FAILURE',
        errorMessage: 'Administrator password verification failed.',
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });
      throw new AppError(
        'Administrator re-authentication failed. Please enter your current Super Administrator password.',
        401,
        'REAUTHENTICATION_FAILED'
      );
    }

    const targetUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        email: true,
        username: true,
        firstName: true,
        lastName: true,
        activeRole: true,
        status: true,
      },
    });

    if (!targetUser) {
      await AuditService.log({
        userId: adminUser.id,
        action: 'ADMIN_RECOVERY_CODE_ISSUED',
        entityType: 'User',
        afterState: {
          adminEmail: adminUser.email,
          targetEmail: normalizedEmail,
          outcome: 'TARGET_USER_NOT_FOUND',
        },
        status: 'FAILURE',
        errorMessage: 'Target account not found.',
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });
      throw new AppError('No School Academy account exists with that email address.', 404, 'USER_NOT_FOUND');
    }

    if (targetUser.status !== UserStatusEnum.ACTIVE && targetUser.status !== UserStatusEnum.LOCKED) {
      await AuditService.log({
        userId: adminUser.id,
        action: 'ADMIN_RECOVERY_CODE_ISSUED',
        entityType: 'User',
        entityId: targetUser.id,
        afterState: {
          adminEmail: adminUser.email,
          targetEmail: targetUser.email,
          targetStatus: targetUser.status,
          outcome: 'ACCOUNT_NOT_ELIGIBLE',
        },
        status: 'FAILURE',
        errorMessage: `Target account has ineligible status ${targetUser.status}.`,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });
      throw new AppError(
        `Cannot issue recovery code for an account with status "${targetUser.status}".`,
        400,
        'ACCOUNT_NOT_ELIGIBLE'
      );
    }

    const rawCode = generateAdminRecoveryCode();
    const normalizedCode = normalizeRecoveryCode(rawCode);
    const codeHash = hashTokenString(`${targetUser.id}:${normalizedCode}`);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000); // 10-minute strict expiry

    await ensureAdminRecoveryIndexes();

    await prisma.$transaction(async (tx) => {
      await tx.adminRecoveryCode.updateMany({
        where: { userId: targetUser.id, isUsed: false },
        data: { isUsed: true, usedAt: now },
      });

      await tx.adminRecoveryCode.create({
        data: {
          userId: targetUser.id,
          issuedByUserId: adminUser.id,
          codeHash,
          expiresAt,
          isUsed: false,
        },
      });
    });

    await AuditService.log({
      userId: adminUser.id,
      action: 'ADMIN_RECOVERY_CODE_ISSUED',
      entityType: 'User',
      entityId: targetUser.id,
      afterState: {
        adminUserId: adminUser.id,
        adminEmail: adminUser.email,
        targetUserId: targetUser.id,
        targetEmail: targetUser.email,
        expiresAt: expiresAt.toISOString(),
        outcome: 'ISSUED',
      },
      status: 'SUCCESS',
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });

    return {
      targetUser: {
        id: targetUser.id,
        email: targetUser.email,
        username: targetUser.username,
        firstName: targetUser.firstName,
        lastName: targetUser.lastName,
        activeRole: targetUser.activeRole,
        status: targetUser.status,
      },
      recoveryCode: rawCode,
      expiresAt: expiresAt.toISOString(),
      expiresInMinutes: 10,
      emailDeliveryConfigured: EmailService.isConfigured(),
    };
  }

  static async resetPasswordWithAdminCode(params: {
    email: string;
    code: string;
    newPassword: string;
    confirmPassword?: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    if (params.confirmPassword !== undefined && params.newPassword !== params.confirmPassword) {
      throw new AppError('New password and confirmation password do not match.', 400, 'PASSWORD_MISMATCH');
    }

    const strength = validatePasswordStrength(params.newPassword);
    if (!strength.valid) {
      throw new AppError(strength.message || 'Weak password.', 400, 'WEAK_PASSWORD');
    }

    const normalizedEmail = (params.email || '').toLowerCase().trim();
    const normalizedCode = normalizeRecoveryCode(params.code);
    const genericInvalidMessage = 'Invalid, expired, or already used recovery code for this account.';

    if (!normalizedEmail || normalizedCode.length < 12) {
      throw new AppError(genericInvalidMessage, 400, 'INVALID_OR_EXPIRED_RECOVERY_CODE');
    }

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, email: true, status: true },
    });

    if (!user || (user.status !== UserStatusEnum.ACTIVE && user.status !== UserStatusEnum.LOCKED)) {
      await AuditService.log({
        userId: user?.id || null,
        action: 'PASSWORD_RESET_WITH_CODE_FAILED',
        entityType: 'User',
        entityId: user?.id || null,
        afterState: {
          targetEmail: normalizedEmail,
          outcome: user ? 'ACCOUNT_INELIGIBLE' : 'UNKNOWN_ACCOUNT',
        },
        status: 'FAILURE',
        errorMessage: 'Recovery code validation failed.',
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });
      throw new AppError(genericInvalidMessage, 400, 'INVALID_OR_EXPIRED_RECOVERY_CODE');
    }

    const now = new Date();
    const codeHash = hashTokenString(`${user.id}:${normalizedCode}`);
    const record = await prisma.adminRecoveryCode.findUnique({
      where: { codeHash },
    });

    if (
      !record ||
      record.userId !== user.id ||
      record.isUsed ||
      record.expiresAt <= now ||
      record.failedAttempts >= 5
    ) {
      if (!record || record.userId !== user.id) {
        // Guard against brute-force guesses targeting a known email's active recovery code
        await prisma.adminRecoveryCode.updateMany({
          where: { userId: user.id, isUsed: false, expiresAt: { gt: now } },
          data: { failedAttempts: { increment: 1 } },
        });
        await prisma.adminRecoveryCode.updateMany({
          where: { userId: user.id, isUsed: false, failedAttempts: { gte: 5 } },
          data: { isUsed: true, usedAt: now },
        });
      }

      await AuditService.log({
        userId: user.id,
        action: 'PASSWORD_RESET_WITH_CODE_FAILED',
        entityType: 'User',
        entityId: user.id,
        afterState: {
          targetEmail: user.email,
          outcome: !record || record.userId !== user.id
            ? 'CODE_MISMATCH'
            : record.isUsed
            ? 'CODE_ALREADY_USED'
            : record.expiresAt <= now
            ? 'CODE_EXPIRED'
            : 'MAX_ATTEMPTS_EXCEEDED',
        },
        status: 'FAILURE',
        errorMessage: 'Invalid, expired, or already used recovery code.',
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      throw new AppError(genericInvalidMessage, 400, 'INVALID_OR_EXPIRED_RECOVERY_CODE');
    }

    const newHash = await hashPassword(params.newPassword);

    await prisma.$transaction(async (tx) => {
      // Atomic single-use claim prevents concurrent recovery-code replay
      const claimed = await tx.adminRecoveryCode.updateMany({
        where: {
          id: record.id,
          userId: user.id,
          isUsed: false,
          expiresAt: { gt: now },
          failedAttempts: { lt: 5 },
        },
        data: { isUsed: true, usedAt: now },
      });

      if (claimed.count !== 1) {
        throw new AppError(genericInvalidMessage, 400, 'INVALID_OR_EXPIRED_RECOVERY_CODE');
      }

      // Preserve user role, permissions, and account status
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: newHash,
          failedLoginAttempts: 0,
          lockoutUntil: null,
        },
      });

      // Invalidate all remaining unused recovery codes/tokens and revoke all refresh sessions
      await tx.adminRecoveryCode.updateMany({
        where: { userId: user.id, isUsed: false },
        data: { isUsed: true, usedAt: now },
      });

      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, isUsed: false },
        data: { isUsed: true, usedAt: now },
      });

      await tx.refreshToken.updateMany({
        where: { userId: user.id, isRevoked: false },
        data: { isRevoked: true },
      });
    });

    await AuditService.log({
      userId: user.id,
      action: 'PASSWORD_RESET_WITH_CODE_COMPLETED',
      entityType: 'User',
      entityId: user.id,
      afterState: {
        targetUserId: user.id,
        targetEmail: user.email,
        issuedByUserId: record.issuedByUserId,
        outcome: 'SUCCESS',
      },
      status: 'SUCCESS',
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });

    return {
      message:
        'Your School Academy password has been reset successfully. All active sessions have been signed out. You can now sign in with your new password.',
    };
  }

  static async getAdminRecoveryAuditHistory(limit = 20) {
    const recoveryActions = [
      'ADMIN_RECOVERY_ACCOUNT_LOOKUP',
      'ADMIN_RECOVERY_CODE_ISSUED',
      'PASSWORD_RESET_WITH_CODE_COMPLETED',
      'PASSWORD_RESET_WITH_CODE_FAILED',
      'PASSWORD_RESET_REQUESTED',
      'PASSWORD_RESET_COMPLETED',
      'OWNER_CLI_SUPER_ADMIN_RECOVERY',
    ];

    const logs = await prisma.auditLog.findMany({
      where: {
        action: { in: recoveryActions },
      },
      take: Math.min(Math.max(limit, 1), 50),
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            activeRole: true,
          },
        },
      },
    });

    return {
      emailDeliveryConfigured: EmailService.isConfigured(),
      logs: logs.map((entry) => {
        let details: Record<string, any> | null = null;
        if (entry.afterState) {
          try {
            details = JSON.parse(entry.afterState);
          } catch {
            details = null;
          }
        }
        return {
          id: entry.id,
          action: entry.action,
          status: entry.status,
          errorMessage: entry.errorMessage,
          actor: entry.user,
          entityId: entry.entityId,
          details,
          createdAt: entry.createdAt,
        };
      }),
    };
  }
}
