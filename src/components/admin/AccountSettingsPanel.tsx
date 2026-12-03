import React, { useEffect, useState } from 'react';
import { Check, KeyRound, ShieldCheck, LogOut } from 'lucide-react';
import {
  fetchAccountDetails,
  resetAdminPassword,
  updateAccountProfile,
} from '../../lib/api';
import type { UserProfile } from '../../types/calendar';
import { useToast } from '../ToastContext';

interface AccountSettingsPanelProps {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onLogout: () => void;
}

export function AccountSettingsPanel({
  user,
  onUserUpdated,
  onLogout,
}: AccountSettingsPanelProps) {
  const { notify } = useToast();
  const [fullName, setFullName] = useState(user.full_name || '');
  const [email, setEmail] = useState(user.email || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPw, setUpdatingPw] = useState(false);

  const [sessionInfo, setSessionInfo] = useState<{
    cookieProtected: boolean;
    csrfProtected: boolean;
    timezone: string;
  } | null>(null);

  useEffect(() => {
    setFullName(user.full_name || '');
    setEmail(user.email || '');
  }, [user.full_name, user.email]);

  useEffect(() => {
    fetchAccountDetails()
      .then((res) => {
        setSessionInfo(res.sessionInfo);
      })
      .catch(() => {
        // ignore
      });
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await updateAccountProfile({
        full_name: fullName.trim(),
        email: email.trim(),
      });
      onUserUpdated(res.user);
      notify('Account profile updated.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      notify('New password must be at least 8 characters.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      notify('New passwords do not match.', 'error');
      return;
    }
    setUpdatingPw(true);
    try {
      await resetAdminPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      notify('Password updated successfully.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setUpdatingPw(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div
        className="pb-5 border-b flex flex-col sm:flex-row sm:items-end justify-between gap-4"
        style={{ borderColor: 'var(--app-border)' }}
      >
        <div>
          <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
            Profile &amp; Security
          </p>
          <h1
            className="mt-1 font-serif-display text-3xl sm:text-4xl font-medium"
            style={{ color: 'var(--app-text)' }}
          >
            Account Settings
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
            Manage your personal details, password, role permissions, and active session.
          </p>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="app-btn-secondary min-h-[42px] px-4 py-2 text-xs font-medium hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 flex items-center gap-2 self-start sm:self-auto"
          style={{ color: 'var(--app-muted)' }}
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>

      {/* Role & Active Session Card */}
      <div className="app-card p-6 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
          <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
            Role &amp; Session Security
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div
            className="rounded-xl border p-3.5"
            style={{ backgroundColor: 'var(--app-background)', borderColor: 'var(--app-border)' }}
          >
            <p style={{ color: 'var(--app-muted)' }}>Assigned Role</p>
            <p className="mt-1 text-sm font-medium capitalize" style={{ color: 'var(--app-text)' }}>
              {user.role.replace('_', ' ')}
            </p>
          </div>
          <div
            className="rounded-xl border p-3.5"
            style={{ backgroundColor: 'var(--app-background)', borderColor: 'var(--app-border)' }}
          >
            <p style={{ color: 'var(--app-muted)' }}>Session Transport</p>
            <p className="mt-1 text-sm font-medium" style={{ color: 'var(--app-text)' }}>
              {sessionInfo?.cookieProtected ? 'HTTP-Only Secure Cookie' : 'Verified Session'}
            </p>
          </div>
          <div
            className="rounded-xl border p-3.5"
            style={{ backgroundColor: 'var(--app-background)', borderColor: 'var(--app-border)' }}
          >
            <p style={{ color: 'var(--app-muted)' }}>Calendar Timezone</p>
            <p className="mt-1 text-sm font-medium" style={{ color: 'var(--app-text)' }}>
              {sessionInfo?.timezone || 'Europe/Bucharest'}
            </p>
          </div>
        </div>
      </div>

      {/* Profile Update Form */}
      <form onSubmit={handleSaveProfile} className="app-card p-6 space-y-4">
        <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
          Personal Details
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
              Full Name
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Your name"
              className="app-input w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
              Email Address
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="app-input w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={savingProfile}
          className="app-btn-primary min-h-[44px] px-5 py-2 text-sm font-medium flex items-center gap-2 disabled:opacity-50"
        >
          <Check className="w-4 h-4" />
          <span>{savingProfile ? 'Saving...' : 'Save Account Details'}</span>
        </button>
      </form>

      {/* Password Update Form */}
      <form onSubmit={handleChangePassword} className="app-card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4" style={{ color: 'var(--app-primary)' }} />
          <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
            Change Password
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            autoComplete="current-password"
            className="app-input min-h-[44px] px-3.5 py-2 text-base sm:text-sm"
          />
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (8+ chars)"
            autoComplete="new-password"
            className="app-input min-h-[44px] px-3.5 py-2 text-base sm:text-sm"
          />
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirm new password"
            autoComplete="new-password"
            className="app-input min-h-[44px] px-3.5 py-2 text-base sm:text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={updatingPw || !currentPassword || !newPassword}
          className="app-btn-secondary min-h-[42px] px-4 py-2 text-xs font-medium disabled:opacity-50"
        >
          {updatingPw ? 'Updating Password...' : 'Update Password'}
        </button>
      </form>
    </div>
  );
}
