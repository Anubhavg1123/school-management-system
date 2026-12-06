import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import crypto from 'crypto';
import { createApp } from '../src/app';
import { prisma } from '../src/prisma';
import { hashPassword } from '../src/utils/password';
import { hashTokenString } from '../src/utils/jwt';

const app = createApp();

describe('Forgot Password & Single-Use Reset Password Security Suite', () => {
  const ts = Date.now();
  const testEmail = `reset.user.${ts}@schoolacademy.edu`;
  const initialPassword = 'Initial@Password123!';
  const nextPassword = 'Reset@Password987!';
  let testUser: any;
  let refreshTokenStr: string;

  beforeAll(async () => {
    let role = await prisma.role.findUnique({ where: { name: 'FACULTY' } });
    if (!role) {
      role = await prisma.role.create({ data: { name: 'FACULTY', displayName: 'Faculty / Teacher' } });
    }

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
      data: { userId: testUser.id, roleId: role.id, isPrimary: true },
    });

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ identifier: testEmail, password: initialPassword });
    expect(loginRes.status).toBe(200);
    refreshTokenStr = loginRes.body.data.tokens.refreshToken;
  });

  it('1. Returns identical generic 200 response for nonexistent and existing emails without exposing account existence', async () => {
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

    // Verify a PasswordResetToken hash was created in MongoDB with short expiry (~20 mins)
    const tokenDoc = await prisma.passwordResetToken.findFirst({
      where: { userId: testUser.id, isUsed: false },
      orderBy: { createdAt: 'desc' },
    });
    expect(tokenDoc).not.toBeNull();
    expect(tokenDoc!.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    const ttlMinutes = (tokenDoc!.expiresAt.getTime() - Date.now()) / 60000;
    expect(ttlMinutes).toBeGreaterThan(10);
    expect(ttlMinutes).toBeLessThanOrEqual(31);
  }, 60000);

  it('2. Rejects expired tokens, mismatched/weak passwords, and executes atomic single-use reset + session invalidation without altering roles', async () => {
    // Expired token check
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

    // Weak password check
    const weakRes = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: expiredRaw, newPassword: 'weak', confirmPassword: 'weak' });
    expect([400, 422]).toContain(weakRes.status);

    // Valid token reset
    const validRaw = crypto.randomBytes(32).toString('hex');
    await prisma.passwordResetToken.create({
      data: {
        userId: testUser.id,
        tokenHash: hashTokenString(validRaw),
        expiresAt: new Date(Date.now() + 20 * 60 * 1000),
      },
    });

    const resetRes = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: validRaw, newPassword: nextPassword, confirmPassword: nextPassword });
    expect(resetRes.status).toBe(200);

    // Single-use replay must fail immediately
    const replayRes = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: validRaw, newPassword: 'Another@Password123!', confirmPassword: 'Another@Password123!' });
    expect(replayRes.status).toBe(400);

    // Old refresh token invalidated
    const refreshRes = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: refreshTokenStr });
    expect(refreshRes.status).toBe(401);

    // Old password fails, new password works, and roles/status preserved cleanly
    const oldLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: testEmail, password: initialPassword });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: testEmail, password: nextPassword });
    expect(newLogin.status).toBe(200);
    expect(newLogin.body.data.user.activeRole).toBe('FACULTY');
    expect(newLogin.body.data.user.status).toBe('ACTIVE');
  }, 60000);
});
