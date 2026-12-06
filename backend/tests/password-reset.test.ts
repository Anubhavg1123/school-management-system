import { describe, it, expect, beforeAll, vi } from 'vitest';
import request from 'supertest';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import path from 'path';
import nodemailer from 'nodemailer';
import { createApp } from '../src/app';
import { prisma } from '../src/prisma';
import { hashPassword } from '../src/utils/password';
import { hashTokenString } from '../src/utils/jwt';
import { performSuperAdminCliRecovery } from '../scripts/recover-super-admin';

const app = createApp();

describe('Complete Password Recovery (Email + Administrator-Assisted + Owner CLI) Security Suite', () => {
  const ts = Date.now();
  const testEmail = `reset.user.${ts}@schoolacademy.edu`;
  const otherEmail = `other.user.${ts}@schoolacademy.edu`;
  const officeEmail = `office.recovery.${ts}@schoolacademy.edu`;
  const cliAdminEmail = `cli.admin.${ts}@schoolacademy.edu`;

  const initialPassword = 'Initial@Password123!';
  const nextPassword = 'Reset@Password987!';
  const thirdPassword = 'AdminCode@Password456!';
  const smtpPassword = 'SmtpReset@Password789!';
  const adminPassword = 'Admin@SecurePassword2026!';

  let testUser: any;
  let otherUser: any;
  let officeToken = '';
  let superAdminToken = '';
  let refreshTokenStr = '';

  beforeAll(async () => {
    let facultyRole = await prisma.role.findUnique({ where: { name: 'FACULTY' } });
    if (!facultyRole) {
      facultyRole = await prisma.role.create({ data: { name: 'FACULTY', displayName: 'Faculty / Teacher' } });
    }
    let officeRole = await prisma.role.findUnique({ where: { name: 'OFFICE_ADMIN' } });
    if (!officeRole) {
      officeRole = await prisma.role.create({ data: { name: 'OFFICE_ADMIN', displayName: 'Office Admin' } });
    }
    const superAdminRole = await prisma.role.findUnique({ where: { name: 'SUPER_ADMIN' } });

    const pwHash = await hashPassword(initialPassword);
    testUser = await prisma.user.create({
      data: {
        email: testEmail,
        username: `reset_user_${ts}`,
        passwordHash: pwHash,
        firstName: 'Test',
        lastName: 'Recovery',
        activeRole: 'FACULTY',
        status: 'ACTIVE',
      },
    });
    await prisma.userRole.create({
      data: { userId: testUser.id, roleId: facultyRole.id, isPrimary: true },
    });

    otherUser = await prisma.user.create({
      data: {
        email: otherEmail,
        username: `other_user_${ts}`,
        passwordHash: pwHash,
        firstName: 'Other',
        lastName: 'User',
        activeRole: 'FACULTY',
        status: 'ACTIVE',
      },
    });
    await prisma.userRole.create({
      data: { userId: otherUser.id, roleId: facultyRole.id, isPrimary: true },
    });

    const officeUser = await prisma.user.create({
      data: {
        email: officeEmail,
        username: `office_rec_${ts}`,
        passwordHash: pwHash,
        firstName: 'Office',
        lastName: 'User',
        activeRole: 'OFFICE_ADMIN',
        status: 'ACTIVE',
      },
    });
    await prisma.userRole.create({
      data: { userId: officeUser.id, roleId: officeRole.id, isPrimary: true },
    });

    if (superAdminRole) {
      const cliAdmin = await prisma.user.create({
        data: {
          email: cliAdminEmail,
          username: `cli_admin_${ts}`,
          passwordHash: await hashPassword(initialPassword),
          firstName: 'CLI',
          lastName: 'Principal',
          activeRole: 'SUPER_ADMIN',
          status: 'ACTIVE',
        },
      });
      await prisma.userRole.create({
        data: { userId: cliAdmin.id, roleId: superAdminRole.id, isPrimary: true },
      });
    }

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ identifier: testEmail, password: initialPassword });
    expect(loginRes.status).toBe(200);
    refreshTokenStr = loginRes.body.data.tokens.refreshToken;

    const officeLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: officeEmail, password: initialPassword });
    expect(officeLogin.status).toBe(200);
    officeToken = officeLogin.body.data.tokens.accessToken;

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'principal@school.edu', password: adminPassword });
    expect(adminLogin.status).toBe(200);
    superAdminToken = adminLogin.body.data.tokens.accessToken;
  });

  it('1. Email reset when SMTP is unconfigured returns generic 200 without leaking tokens and creates 20m hash', async () => {
    const unknownRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: `nonexistent.${ts}@schoolacademy.edu` });
    expect(unknownRes.status).toBe(200);

    const knownRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: testEmail });
    expect(knownRes.status).toBe(200);
    expect(knownRes.body.data.message).toBe(unknownRes.body.data.message);
    expect(knownRes.body.data.token).toBeUndefined();
    expect(knownRes.body.data.resetLink).toBeUndefined();

    const tokenDoc = await prisma.passwordResetToken.findFirst({
      where: { userId: testUser.id, isUsed: false },
      orderBy: { createdAt: 'desc' },
    });
    expect(tokenDoc).not.toBeNull();
    expect(tokenDoc!.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    const ttlMinutes = (tokenDoc!.expiresAt.getTime() - Date.now()) / 60000;
    expect(ttlMinutes).toBeGreaterThan(10);
    expect(ttlMinutes).toBeLessThanOrEqual(21);
  }, 60000);

  it('2. Email reset when SMTP is configured dispatches link, completes reset, and blocks replay & expired tokens', async () => {
    const prevHost = process.env.SMTP_HOST;
    const prevUser = process.env.SMTP_USER;
    const prevPass = process.env.SMTP_PASS;
    let capturedResetLink = '';

    const sendMailMock = vi.fn().mockImplementation(async (mailOptions: any) => {
      const match = String(mailOptions.text || '').match(/https?:\/\/[^\s]+\/reset-password\?token=([a-f0-9]+)/);
      if (match) {
        capturedResetLink = match[1];
      }
      return { messageId: `<test-${ts}@schoolacademy.edu>` };
    });
    const transportSpy = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: sendMailMock,
    } as any);

    try {
      process.env.SMTP_HOST = 'smtp.schoolacademy.test';
      process.env.SMTP_USER = 'noreply@schoolacademy.edu';
      process.env.SMTP_PASS = 'smtp-test-secret';

      const reqRes = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: testEmail });
      expect(reqRes.status).toBe(200);
      expect(reqRes.body.data.emailDeliveryConfigured).toBe(true);
      expect(sendMailMock).toHaveBeenCalledTimes(1);
      expect(capturedResetLink).toMatch(/^[a-f0-9]{64}$/);

      // Expired email token check
      const expiredRaw = crypto.randomBytes(32).toString('hex');
      await prisma.passwordResetToken.create({
        data: {
          userId: testUser.id,
          tokenHash: hashTokenString(expiredRaw),
          expiresAt: new Date(Date.now() - 60000),
        },
      });
      const expRes = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: expiredRaw, newPassword: nextPassword, confirmPassword: nextPassword });
      expect(expRes.status).toBe(400);

      // Complete email reset using token from dispatched email
      const resetRes = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: capturedResetLink, newPassword: smtpPassword, confirmPassword: smtpPassword });
      expect(resetRes.status).toBe(200);

      // Replay of same email token must fail
      const replayRes = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: capturedResetLink, newPassword: nextPassword, confirmPassword: nextPassword });
      expect(replayRes.status).toBe(400);

      // Old refresh token invalidated, old password rejected, new password works
      const refreshRes = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: refreshTokenStr });
      expect(refreshRes.status).toBe(401);

      const loginNew = await request(app)
        .post('/api/auth/login')
        .send({ identifier: testEmail, password: smtpPassword });
      expect(loginNew.status).toBe(200);
      expect(loginNew.body.data.user.activeRole).toBe('FACULTY');
      refreshTokenStr = loginNew.body.data.tokens.refreshToken;
    } finally {
      transportSpy.mockRestore();
      process.env.SMTP_HOST = prevHost;
      process.env.SMTP_USER = prevUser;
      process.env.SMTP_PASS = prevPass;
    }
  }, 60000);

  it('3. Restricts admin recovery endpoints strictly to SUPER_ADMIN and rejects unauthenticated or email-only resets', async () => {
    const unauthLookup = await request(app)
      .post('/api/admin/password-recovery/lookup')
      .send({ email: testEmail });
    expect(unauthLookup.status).toBe(401);

    const officeLookup = await request(app)
      .post('/api/admin/password-recovery/lookup')
      .set('Authorization', `Bearer ${officeToken}`)
      .send({ email: testEmail });
    expect(officeLookup.status).toBe(403);

    const officeIssue = await request(app)
      .post('/api/admin/password-recovery/issue')
      .set('Authorization', `Bearer ${officeToken}`)
      .send({ targetEmail: testEmail, adminPassword: initialPassword });
    expect(officeIssue.status).toBe(403);

    // Never allow password reset using only an email address
    const emailOnlyCodeReset = await request(app)
      .post('/api/auth/reset-password-code')
      .send({ email: testEmail, newPassword: thirdPassword, confirmPassword: thirdPassword });
    expect([400, 422]).toContain(emailOnlyCodeReset.status);

    const emailOnlyTokenReset = await request(app)
      .post('/api/auth/reset-password')
      .send({ newPassword: thirdPassword, confirmPassword: thirdPassword });
    expect([400, 422]).toContain(emailOnlyTokenReset.status);

    // Wrong admin password fails re-authentication
    const wrongReauth = await request(app)
      .post('/api/admin/password-recovery/issue')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ targetEmail: testEmail, adminPassword: 'WrongAdminPassword1!' });
    expect(wrongReauth.status).toBe(401);
  }, 120000);

  it('4. SUPER_ADMIN lookup + re-auth issues 10-minute hashed single-use code, resets account cleanly, and rejects expired/wrong/reused codes', async () => {
    // Account lookup returns clean non-secret metadata
    const lookupRes = await request(app)
      .post('/api/admin/password-recovery/lookup')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: testEmail });
    expect(lookupRes.status).toBe(200);
    expect(lookupRes.body.data.found).toBe(true);
    expect(lookupRes.body.data.account.email).toBe(testEmail);
    expect(lookupRes.body.data.account.passwordHash).toBeUndefined();

    // Expired code test
    const expiredCodeRaw = 'EXPD-EXPD-EXPD-EXPD';
    await prisma.adminRecoveryCode.create({
      data: {
        userId: testUser.id,
        issuedByUserId: (await prisma.user.findUnique({ where: { email: 'principal@school.edu' } }))!.id,
        codeHash: hashTokenString(`${testUser.id}:${expiredCodeRaw.replace(/-/g, '')}`),
        expiresAt: new Date(Date.now() - 60000),
      },
    });
    const expCodeRes = await request(app)
      .post('/api/auth/reset-password-code')
      .send({
        email: testEmail,
        code: expiredCodeRaw,
        newPassword: thirdPassword,
        confirmPassword: thirdPassword,
      });
    expect(expCodeRes.status).toBe(400);

    // Issue fresh 10-minute code via authenticated SUPER_ADMIN re-auth
    const issueRes = await request(app)
      .post('/api/admin/password-recovery/issue')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ targetEmail: testEmail, adminPassword });
    expect(issueRes.status).toBe(201);
    const issuedCode = issueRes.body.data.recoveryCode;
    expect(issuedCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(issueRes.body.data.expiresInMinutes).toBe(10);

    // Ensure ONLY hash (never plaintext code) is stored in MongoDB and audit logs
    const storedCode = await prisma.adminRecoveryCode.findFirst({
      where: { userId: testUser.id, isUsed: false },
      orderBy: { createdAt: 'desc' },
    });
    expect(storedCode).not.toBeNull();
    expect(storedCode!.codeHash).toMatch(/^[a-f0-9]{64}$/);
    const ttlMinutes = (storedCode!.expiresAt.getTime() - Date.now()) / 60000;
    expect(ttlMinutes).toBeGreaterThan(8);
    expect(ttlMinutes).toBeLessThanOrEqual(10.5);

    const auditLogs = await prisma.auditLog.findMany({
      where: { entityId: testUser.id, action: 'ADMIN_RECOVERY_CODE_ISSUED' },
      orderBy: { createdAt: 'desc' },
    });
    expect(auditLogs.length).toBeGreaterThan(0);
    expect(auditLogs[0].afterState || '').not.toContain(issuedCode);
    expect(auditLogs[0].afterState || '').not.toContain(adminPassword);

    // Reject code paired with another user's email
    const crossAccountRes = await request(app)
      .post('/api/auth/reset-password-code')
      .send({
        email: otherEmail,
        code: issuedCode,
        newPassword: thirdPassword,
        confirmPassword: thirdPassword,
      });
    expect(crossAccountRes.status).toBe(400);

    // Reject wrong code for target account
    const wrongCodeRes = await request(app)
      .post('/api/auth/reset-password-code')
      .send({
        email: testEmail,
        code: 'AAAA-BBBB-CCCC-DDDD',
        newPassword: thirdPassword,
        confirmPassword: thirdPassword,
      });
    expect(wrongCodeRes.status).toBe(400);

    // Complete administrator-assisted reset for correct email + code
    const completeRes = await request(app)
      .post('/api/auth/reset-password-code')
      .send({
        email: testEmail,
        code: issuedCode,
        newPassword: thirdPassword,
        confirmPassword: thirdPassword,
      });
    expect(completeRes.status).toBe(200);

    // Replay of used admin code must fail immediately
    const replayCodeRes = await request(app)
      .post('/api/auth/reset-password-code')
      .send({
        email: testEmail,
        code: issuedCode,
        newPassword: nextPassword,
        confirmPassword: nextPassword,
      });
    expect(replayCodeRes.status).toBe(400);

    // Existing refresh token revoked
    const revokedRefresh = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: refreshTokenStr });
    expect(revokedRefresh.status).toBe(401);

    // Old password rejected, new password succeeds, and role/status preserved
    const oldPwLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: testEmail, password: smtpPassword });
    expect(oldPwLogin.status).toBe(401);

    const newPwLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: testEmail, password: thirdPassword });
    expect(newPwLogin.status).toBe(200);
    expect(newPwLogin.body.data.user.activeRole).toBe('FACULTY');
    expect(newPwLogin.body.data.user.status).toBe('ACTIVE');

    // Recovery audit endpoint returns non-secret records
    const auditRes = await request(app)
      .get('/api/admin/password-recovery/audit')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(auditRes.status).toBe(200);
    expect(JSON.stringify(auditRes.body)).not.toContain(issuedCode);
    expect(JSON.stringify(auditRes.body)).not.toContain(thirdPassword);
  }, 120000);

  it('5. Owner-operated CLI utility recovers SUPER_ADMIN only, revokes sessions, and rejects CLI password flags', async () => {
    // Reject password flag on argv
    let flagRejected = false;
    try {
      execFileSync(
        process.execPath,
        [path.resolve(__dirname, '../node_modules/ts-node/dist/bin.js'), 'scripts/recover-super-admin.ts', '--password', 'BadFlag123!'],
        { cwd: path.resolve(__dirname, '..'), stdio: 'pipe' }
      );
    } catch (err: any) {
      flagRejected = err.status === 1;
    }
    expect(flagRejected).toBe(true);

    // Must refuse non-SUPER_ADMIN account
    await expect(
      performSuperAdminCliRecovery({
        prisma,
        targetEmail: testEmail,
        newPassword: nextPassword,
        confirmPassword: nextPassword,
      })
    ).rejects.toThrow(/SUPER_ADMIN/);

    // Log in CLI admin to capture active refresh session before CLI reset
    const cliLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: cliAdminEmail, password: initialPassword });
    expect(cliLogin.status).toBe(200);
    const cliRefresh = cliLogin.body.data.tokens.refreshToken;

    const recovered = await performSuperAdminCliRecovery({
      prisma,
      targetEmail: cliAdminEmail,
      newPassword: nextPassword,
      confirmPassword: nextPassword,
    });
    expect(recovered.activeRole).toBe('SUPER_ADMIN');
    expect(recovered.status).toBe('ACTIVE');

    // Prior session revoked and new password works
    const staleRefresh = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: cliRefresh });
    expect(staleRefresh.status).toBe(401);

    const newCliLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: cliAdminEmail, password: nextPassword });
    expect(newCliLogin.status).toBe(200);
  }, 60000);
});
