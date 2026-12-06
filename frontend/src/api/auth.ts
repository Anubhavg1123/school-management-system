import { apiClient } from './client';
import { ApiResponse, User } from '../types';

export interface AdminRecoveryAccountInfo {
  id: string;
  email: string;
  username?: string | null;
  firstName: string;
  lastName: string;
  activeRole: string;
  status: string;
  isLocked: boolean;
  lastLoginAt?: string | null;
  eligibleForRecovery: boolean;
  ineligibilityReason?: string | null;
}

export interface AdminRecoveryIssueResult {
  targetUser: {
    id: string;
    email: string;
    username?: string | null;
    firstName: string;
    lastName: string;
    activeRole: string;
    status: string;
  };
  recoveryCode: string;
  expiresAt: string;
  expiresInMinutes: number;
  emailDeliveryConfigured: boolean;
}

export interface AdminRecoveryAuditEntry {
  id: string;
  action: string;
  status: string;
  errorMessage?: string | null;
  actor?: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    activeRole: string;
  } | null;
  entityId?: string | null;
  details?: Record<string, any> | null;
  createdAt: string;
}

export const authApi = {
  login: async (credentials: { identifier: string; password: string; selectedRole?: string }) => {
    const res = await apiClient.post<ApiResponse<{ user: User; tokens: { accessToken: string; refreshToken: string } }>>(
      '/auth/login',
      credentials
    );
    return res.data;
  },

  register: async (data: any) => {
    const res = await apiClient.post<ApiResponse<{ registrationId: string; status: string }>>(
      '/auth/register',
      data
    );
    return res.data;
  },

  getMe: async () => {
    const res = await apiClient.get<ApiResponse<User>>('/auth/me');
    return res.data;
  },

  logout: async (refreshToken?: string) => {
    const res = await apiClient.post<ApiResponse<{ message: string }>>('/auth/logout', { refreshToken });
    return res.data;
  },

  logoutAll: async () => {
    const res = await apiClient.post<ApiResponse<{ message: string }>>('/auth/logout-all');
    return res.data;
  },

  changePassword: async (data: { currentPassword: string; newPassword: string }) => {
    const res = await apiClient.post<ApiResponse<{ message: string }>>('/auth/change-password', data);
    return res.data;
  },

  forgotPassword: async (email: string) => {
    const res = await apiClient.post<ApiResponse<{ message: string; emailDeliveryConfigured: boolean }>>(
      '/auth/forgot-password',
      { email }
    );
    return res.data;
  },

  resetPassword: async (data: { token: string; newPassword: string; confirmPassword: string }) => {
    const res = await apiClient.post<ApiResponse<{ message: string }>>('/auth/reset-password', data);
    return res.data;
  },

  resetPasswordWithCode: async (data: {
    email: string;
    code: string;
    newPassword: string;
    confirmPassword: string;
  }) => {
    const res = await apiClient.post<ApiResponse<{ message: string }>>('/auth/reset-password-code', data);
    return res.data;
  },

  lookupAdminRecoveryAccount: async (email: string) => {
    const res = await apiClient.post<ApiResponse<{ found: boolean; account: AdminRecoveryAccountInfo | null }>>(
      '/admin/password-recovery/lookup',
      { email }
    );
    return res.data;
  },

  issueAdminRecoveryCode: async (data: { targetEmail: string; adminPassword: string }) => {
    const res = await apiClient.post<ApiResponse<AdminRecoveryIssueResult>>(
      '/admin/password-recovery/issue',
      data
    );
    return res.data;
  },

  getAdminRecoveryAudit: async () => {
    const res = await apiClient.get<
      ApiResponse<{ emailDeliveryConfigured: boolean; logs: AdminRecoveryAuditEntry[] }>
    >('/admin/password-recovery/audit');
    return res.data;
  },
};
