import React, { useEffect, useState } from 'react';
import {
  KeyRound,
  Search,
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Lock,
  History,
  Mail,
  Terminal,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Badge } from '../../components/ui/Badge';
import {
  authApi,
  AdminRecoveryAccountInfo,
  AdminRecoveryIssueResult,
  AdminRecoveryAuditEntry,
} from '../../api/auth';

export const PasswordRecoveryCenter: React.FC = () => {
  const [searchEmail, setSearchEmail] = useState('');
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupDone, setLookupDone] = useState(false);
  const [foundAccount, setFoundAccount] = useState<AdminRecoveryAccountInfo | null>(null);

  const [adminPassword, setAdminPassword] = useState('');
  const [isIssuing, setIsIssuing] = useState(false);
  const [issuedResult, setIssuedResult] = useState<AdminRecoveryIssueResult | null>(null);
  const [copied, setCopied] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [emailConfigured, setEmailConfigured] = useState<boolean | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminRecoveryAuditEntry[]>([]);
  const [isLoadingAudit, setIsLoadingAudit] = useState(true);

  const loadAuditHistory = async () => {
    setIsLoadingAudit(true);
    try {
      const res = await authApi.getAdminRecoveryAudit();
      if (res.success && res.data) {
        setEmailConfigured(res.data.emailDeliveryConfigured);
        setAuditLogs(res.data.logs || []);
      }
    } catch (err) {
      console.error('Failed to load password recovery audit logs:', err);
    } finally {
      setIsLoadingAudit(false);
    }
  };

  useEffect(() => {
    loadAuditHistory();
  }, []);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIssuedResult(null);
    setCopied(false);
    setAdminPassword('');
    setLookupDone(false);
    setFoundAccount(null);
    setIsLookingUp(true);

    try {
      const res = await authApi.lookupAdminRecoveryAccount(searchEmail.trim());
      setLookupDone(true);
      setFoundAccount(res.data?.found ? res.data.account : null);
      await loadAuditHistory();
    } catch (err: any) {
      setError(err.response?.data?.error?.message || err.message || 'Account lookup failed.');
    } finally {
      setIsLookingUp(false);
    }
  };

  const handleIssueCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!foundAccount) return;

    setError(null);
    setIssuedResult(null);
    setCopied(false);
    setIsIssuing(true);

    try {
      const res = await authApi.issueAdminRecoveryCode({
        targetEmail: foundAccount.email,
        adminPassword,
      });
      setIssuedResult(res.data || null);
      setAdminPassword('');
      await loadAuditHistory();
    } catch (err: any) {
      setError(
        err.response?.data?.error?.message ||
          err.message ||
          'Failed to issue recovery code. Verify your Super Administrator password.'
      );
    } finally {
      setIsIssuing(false);
    }
  };

  const handleCopyCode = async () => {
    if (!issuedResult?.recoveryCode) return;
    try {
      await navigator.clipboard.writeText(issuedResult.recoveryCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setError('Clipboard copy was blocked by the browser. Please copy the code manually.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="w-6 h-6 text-amber-600" />
            <span>Administrator-Assisted Password Recovery</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Securely look up an existing School Academy account, re-authenticate as Super Administrator, and issue a single-use 10-minute recovery code.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {emailConfigured !== null && (
            <Badge variant={emailConfigured ? 'success' : 'warning'}>
              <span className="inline-flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5" />
                {emailConfigured ? 'SMTP Email Configured' : 'SMTP Email Not Configured (Admin Fallback Active)'}
              </span>
            </Badge>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Single-display issued recovery code banner */}
      {issuedResult && (
        <div className="p-5 rounded-xl bg-amber-50 border-2 border-amber-300 shadow-sm space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-900 font-bold text-sm">
              <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0" />
              <span>Single-Use Recovery Code Issued (Shown Once)</span>
            </div>
            <Badge variant="warning">Expires in {issuedResult.expiresInMinutes} minutes</Badge>
          </div>

          <p className="text-xs text-amber-900">
            Account: <strong>{issuedResult.targetUser.firstName} {issuedResult.targetUser.lastName}</strong> (
            <span className="font-mono">{issuedResult.targetUser.email}</span>) | Role:{' '}
            <strong>{issuedResult.targetUser.activeRole}</strong>
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 bg-white border border-amber-200 rounded-lg p-3">
            <code className="flex-1 text-lg sm:text-xl font-mono font-bold tracking-widest text-slate-900 select-all text-center sm:text-left">
              {issuedResult.recoveryCode}
            </code>
            <Button
              type="button"
              variant={copied ? 'success' : 'primary'}
              size="sm"
              onClick={handleCopyCode}
              leftIcon={copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            >
              {copied ? 'Copied!' : 'Copy Code'}
            </Button>
          </div>

          <p className="text-[11px] text-amber-800">
            Share this code securely with the verified account holder only. Have them open <strong>/reset-password?mode=code</strong> and enter their email, this code, and their new password before{' '}
            <strong>{new Date(issuedResult.expiresAt).toLocaleTimeString()}</strong>. This code is never stored in plaintext and will not be shown again.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Step 1: Account lookup by email */}
        <Card title="1. Find Existing Account by Email" headerIcon={<Search className="w-5 h-5" />}>
          <form onSubmit={handleLookup} className="space-y-4">
            <Input
              label="Registered Account Email Address"
              type="email"
              required
              value={searchEmail}
              onChange={(e) => setSearchEmail(e.target.value)}
              placeholder="staff.member@schoolacademy.edu"
              leftIcon={<Mail className="w-4 h-4" />}
            />

            <Button type="submit" variant="primary" isLoading={isLookingUp} leftIcon={<Search className="w-4 h-4" />}>
              Find Account
            </Button>
          </form>

          {lookupDone && !foundAccount && (
            <div className="mt-4 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
              No existing School Academy account was found for that email address. Password recovery never creates new accounts.
            </div>
          )}

          {foundAccount && (
            <div className="mt-5 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900 text-sm">
                  {foundAccount.firstName} {foundAccount.lastName}
                </span>
                <Badge variant={foundAccount.eligibleForRecovery ? 'success' : 'danger'}>
                  {foundAccount.eligibleForRecovery ? 'Eligible' : 'Ineligible'}
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 text-slate-600 pt-1">
                <div>
                  <span className="text-slate-400 block text-[11px]">Email</span>
                  <span className="font-mono text-slate-800">{foundAccount.email}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">Username</span>
                  <span className="font-mono text-slate-800">@{foundAccount.username || 'n/a'}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">Operational Role</span>
                  <span className="font-semibold text-slate-800">{foundAccount.activeRole}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">Account Status</span>
                  <span className="font-semibold text-slate-800">
                    {foundAccount.status}
                    {foundAccount.isLocked ? ' (Temporarily Locked)' : ''}
                  </span>
                </div>
              </div>
              {!foundAccount.eligibleForRecovery && foundAccount.ineligibilityReason && (
                <p className="text-rose-700 font-medium pt-1">{foundAccount.ineligibilityReason}</p>
              )}
            </div>
          )}
        </Card>

        {/* Step 2: Re-authentication & Code Issuance */}
        <Card title="2. Re-Authenticate & Issue Recovery Code" headerIcon={<ShieldCheck className="w-5 h-5" />}>
          {!foundAccount ? (
            <div className="text-xs text-slate-500 py-6 text-center">
              Search for an account on the left first to verify target details before issuing a 10-minute single-use recovery code.
            </div>
          ) : !foundAccount.eligibleForRecovery ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              This account cannot use password recovery because its status is <strong>{foundAccount.status}</strong>. Activate the account in User Directory first if appropriate.
            </div>
          ) : (
            <form onSubmit={handleIssueCode} className="space-y-4">
              <div className="p-3 rounded-lg bg-brand-50 border border-brand-200 text-xs text-brand-900">
                Issuing recovery code for <strong>{foundAccount.firstName} {foundAccount.lastName}</strong> (
                <span className="font-mono">{foundAccount.email}</span>). Their role, permissions, and account status will remain unchanged.
              </div>

              <Input
                label="Verify Your Super Administrator Password *"
                type="password"
                required
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="Enter your current SUPER_ADMIN password"
                leftIcon={<Lock className="w-4 h-4" />}
              />

              <Button
                type="submit"
                variant="primary"
                className="w-full"
                isLoading={isIssuing}
                leftIcon={<KeyRound className="w-4 h-4" />}
              >
                Re-Authenticate & Generate 10-Minute Recovery Code
              </Button>
            </form>
          )}
        </Card>
      </div>

      {/* Audit Log Trail */}
      <Card title="Password Recovery Audit Log" headerIcon={<History className="w-5 h-5" />}>
        {isLoadingAudit ? (
          <div className="text-xs text-slate-500 py-4">Loading audit records...</div>
        ) : auditLogs.length === 0 ? (
          <div className="text-xs text-slate-500 py-4">No password recovery events recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b uppercase tracking-wider text-[11px] font-semibold">
                  <th className="py-2.5 px-3">Timestamp</th>
                  <th className="py-2.5 px-3">Event</th>
                  <th className="py-2.5 px-3">Actor</th>
                  <th className="py-2.5 px-3">Target Account</th>
                  <th className="py-2.5 px-3">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] font-semibold text-slate-800">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">
                      {log.actor ? `${log.actor.firstName} ${log.actor.lastName} (${log.actor.email})` : log.details?.adminEmail || 'System / User'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700">
                      {log.details?.targetEmail || log.entityId || '—'}
                    </td>
                    <td className="py-2.5 px-3">
                      <Badge variant={log.status === 'SUCCESS' ? 'success' : 'danger'}>
                        {log.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Owner Local Emergency Recovery Note */}
      <div className="p-4 rounded-xl bg-slate-900 text-slate-200 border border-slate-800 flex items-start gap-3 text-xs">
        <Terminal className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-white">Owner-Operated Emergency Super Admin Recovery</p>
          <p className="text-slate-300">
            If the Super Administrator account itself cannot be accessed, no public HTTP API allows unauthenticated reset. The school server owner must connect locally with authorized MongoDB credentials (<code className="text-amber-300">DATABASE_URL</code>) and run <code className="text-amber-300">npm run admin:recover</code> inside <code className="text-amber-300">backend/</code> to interactively set a new password.
          </p>
        </div>
      </div>
    </div>
  );
};
