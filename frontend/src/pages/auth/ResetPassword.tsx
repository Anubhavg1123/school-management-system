import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ShieldCheck, Lock, AlertCircle, CheckCircle2, ArrowLeft, KeyRound, Mail } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { authApi } from '../../api/auth';

type RecoveryMode = 'token' | 'code';

export const ResetPassword: React.FC = () => {
  const [searchParams] = useSearchParams();
  const urlToken = (searchParams.get('token') || '').trim();
  const urlMode = searchParams.get('mode');

  const initialMode: RecoveryMode = urlMode === 'code' || !urlToken ? 'code' : 'token';
  const [mode, setMode] = useState<RecoveryMode>(initialMode);

  // Code-based reset fields
  const [email, setEmail] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');

  // Shared password fields
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const validateClientStrength = (pw: string): string | null => {
    if (pw.length < 8) return 'Password must be at least 8 characters long.';
    if (!/[A-Z]/.test(pw)) return 'Password must contain at least one uppercase letter.';
    if (!/[a-z]/.test(pw)) return 'Password must contain at least one lowercase letter.';
    if (!/[0-9]/.test(pw)) return 'Password must contain at least one digit.';
    if (!/[!@#$%^&*(),.?":{}|<>_\-+=]/.test(pw)) return 'Password must contain at least one special character.';
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const strengthError = validateClientStrength(newPassword);
    if (strengthError) {
      setError(strengthError);
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('New password and confirm password do not match.');
      return;
    }

    setIsLoading(true);
    try {
      if (mode === 'token') {
        if (!urlToken) {
          setError('Email reset token is missing from this link. Switch to Recovery Code mode or request a new reset link.');
          setIsLoading(false);
          return;
        }
        const res = await authApi.resetPassword({ token: urlToken, newPassword, confirmPassword });
        setSuccessMsg(
          res.data?.message ||
            'Your School Academy password has been reset successfully. You can now sign in with your new password.'
        );
      } else {
        const cleanedEmail = email.trim();
        const cleanedCode = recoveryCode.trim();
        if (!cleanedEmail || !cleanedCode) {
          setError('Both your registered email address and the administrator recovery code are required.');
          setIsLoading(false);
          return;
        }
        const res = await authApi.resetPasswordWithCode({
          email: cleanedEmail,
          code: cleanedCode,
          newPassword,
          confirmPassword,
        });
        setSuccessMsg(
          res.data?.message ||
            'Your School Academy password has been reset successfully. You can now sign in with your new password.'
        );
      }

      setNewPassword('');
      setConfirmPassword('');
      setRecoveryCode('');
    } catch (err: any) {
      setError(
        err.response?.data?.error?.message ||
          err.message ||
          'Unable to reset password. The reset link or recovery code may be invalid or expired.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 flex flex-col justify-center py-12 sm:px-6 lg:px-8 relative overflow-hidden">
      <div className="absolute -top-40 -right-40 w-96 h-96 bg-brand-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="sm:mx-auto sm:w-full sm:max-w-md relative z-10">
        <div className="flex justify-center">
          <div className="w-14 h-14 bg-brand-600 rounded-2xl flex items-center justify-center shadow-lg shadow-brand-500/30">
            <ShieldCheck className="w-8 h-8 text-white" />
          </div>
        </div>
        <h2 className="mt-4 text-center text-2xl font-bold tracking-tight text-white">
          School Academy
        </h2>
        <p className="mt-1 text-center text-xs font-medium text-slate-400">
          Set New Account Password
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md relative z-10 px-4 sm:px-0">
        <div className="bg-white py-8 px-6 shadow-2xl rounded-2xl sm:px-10 border border-slate-100 space-y-5">
          {!successMsg && (
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setMode('code');
                  setError(null);
                }}
                className={`py-2 px-3 rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
                  mode === 'code'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Admin Code</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('token');
                  setError(null);
                }}
                className={`py-2 px-3 rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
                  mode === 'token'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Email Link</span>
              </button>
            </div>
          )}

          {successMsg ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <div>
                  <p className="font-semibold">Password Updated</p>
                  <p className="mt-1">{successMsg}</p>
                </div>
              </div>
              <Link
                to="/login"
                className="inline-flex items-center justify-center w-full gap-1.5 px-4 py-2.5 rounded-lg bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 transition-colors"
              >
                <span>Return to Sign In</span>
              </Link>
            </div>
          ) : mode === 'token' && !urlToken ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  No email reset token was found in this URL. Open the complete reset link from your inbox, request a new link, or use an administrator recovery code.
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2">
                <Link
                  to="/forgot-password"
                  className="inline-flex items-center justify-center w-full px-4 py-2.5 rounded-lg bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 transition-colors"
                >
                  Request Email Reset Link
                </Link>
                <button
                  type="button"
                  onClick={() => setMode('code')}
                  className="inline-flex items-center justify-center w-full px-4 py-2.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors"
                >
                  Enter Administrator Recovery Code Instead
                </button>
              </div>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={handleSubmit}>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {mode === 'code' ? 'Reset with Administrator Code' : 'Create a new password'}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {mode === 'code'
                    ? 'Enter your email, the single-use 10-minute code issued by your Super Administrator, and your new password.'
                    : 'Use at least 8 characters including uppercase, lowercase, numeric digit, and special character.'}
                </p>
              </div>

              {error && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {mode === 'code' && (
                <>
                  <Input
                    label="Registered Email Address"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@schoolacademy.edu"
                    leftIcon={<Mail className="w-4 h-4" />}
                  />

                  <Input
                    label="One-Time Recovery Code"
                    type="text"
                    required
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
                    placeholder="e.g. ABCD-EFGH-JKLM-NPQR"
                    className="font-mono tracking-wider uppercase"
                    leftIcon={<KeyRound className="w-4 h-4" />}
                  />
                </>
              )}

              <Input
                label="New Password"
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter strong password"
                leftIcon={<Lock className="w-4 h-4" />}
              />

              <Input
                label="Confirm New Password"
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                leftIcon={<Lock className="w-4 h-4" />}
              />

              <Button type="submit" variant="primary" className="w-full py-2.5" isLoading={isLoading}>
                Reset Password
              </Button>

              <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                Can&apos;t access your email? Contact your school administrator for a single-use recovery code.
              </p>
            </form>
          )}

          <div className="pt-4 border-t border-slate-100 text-center">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:text-brand-700"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Login</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
