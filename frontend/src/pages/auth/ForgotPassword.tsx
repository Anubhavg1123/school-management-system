import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, Mail, AlertCircle, CheckCircle2, ArrowLeft, KeyRound, ArrowRight } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { authApi } from '../../api/auth';

export const ForgotPassword: React.FC = () => {
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);
  const [emailConfigured, setEmailConfigured] = useState<boolean | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmittedMessage(null);
    setIsLoading(true);

    try {
      const res = await authApi.forgotPassword(email.trim());
      setSubmittedMessage(
        res.data?.message ||
          'If an active account matching that email exists in School Academy, a password reset link has been processed.'
      );
      setEmailConfigured(res.data?.emailDeliveryConfigured ?? null);
    } catch (err: any) {
      setError(
        err.response?.data?.error?.message ||
          err.message ||
          'Unable to process password reset request. Please try again later.'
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
          Account Password Recovery
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md relative z-10 px-4 sm:px-0">
        <div className="bg-white py-8 px-6 shadow-2xl rounded-2xl sm:px-10 border border-slate-100 space-y-5">
          <div>
            <h3 className="text-base font-bold text-slate-900">Forgot your password?</h3>
            <p className="text-xs text-slate-500 mt-1">
              Enter your registered School Academy email address to request a single-use password reset link valid for 20 minutes.
            </p>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {submittedMessage ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <div className="space-y-1">
                  <p className="font-semibold">Request Processed</p>
                  <p>{submittedMessage}</p>
                </div>
              </div>
              {emailConfigured === false && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs space-y-1.5">
                  <p className="font-semibold">Email Delivery Not Configured</p>
                  <p>
                    Outbound SMTP credentials are not configured on the server right now. Ask your School Academy Super Administrator to generate a one-time 10-minute recovery code for your account.
                  </p>
                </div>
              )}
              <Link
                to="/reset-password?mode=code"
                className="inline-flex items-center justify-center w-full gap-1.5 px-4 py-2.5 rounded-lg bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 transition-colors"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Reset with Administrator Recovery Code</span>
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center justify-center w-full gap-1.5 px-4 py-2.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Sign In</span>
              </Link>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={handleSubmit}>
              <Input
                label="Registered Email Address"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@schoolacademy.edu"
                leftIcon={<Mail className="w-4 h-4" />}
              />

              <Button type="submit" variant="primary" className="w-full py-2.5" isLoading={isLoading}>
                Send Reset Link
              </Button>
            </form>
          )}

          {/* Administrator-Assisted Fallback Option */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex items-start gap-2.5">
              <KeyRound className="w-4 h-4 text-brand-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-xs font-bold text-slate-900">
                  Can&apos;t access your email? Contact your school administrator.
                </p>
                <p className="text-[11px] text-slate-600">
                  An authorized Principal / Super Administrator can verify your identity and issue a one-time recovery code (valid for 10 minutes).
                </p>
              </div>
            </div>
            <Link
              to="/reset-password?mode=code"
              className="inline-flex items-center justify-center w-full gap-1.5 px-3 py-2 rounded-lg border border-brand-200 bg-white text-xs font-semibold text-brand-700 hover:bg-brand-50 transition-colors"
            >
              <span>I Have an Administrator Recovery Code</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="pt-4 border-t border-slate-100 text-center">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:text-brand-700"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return to Login</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
