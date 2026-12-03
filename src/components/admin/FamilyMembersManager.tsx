import { useEffect, useState } from 'react';
import { Ban, Trash2, Users } from 'lucide-react';
import {
  fetchCalendarMembers,
  removeCalendarMember,
  revokeCalendarMember,
  updateCalendarMemberPermissions,
} from '../../lib/api';
import type { CalendarMemberRecord } from '../../types/calendar';
import { useToast } from '../ToastContext';

interface FamilyMembersManagerProps {
  calendarId: string;
  onChanged?: () => void;
  onGoToInvitations: () => void;
}

export function FamilyMembersManager({
  calendarId,
  onChanged,
  onGoToInvitations,
}: FamilyMembersManagerProps) {
  const { notify, confirm } = useToast();
  const [members, setMembers] = useState<CalendarMemberRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'active' | 'revoked'>('all');

  const loadMembers = async () => {
    setLoading(true);
    try {
      const res = await fetchCalendarMembers(calendarId);
      setMembers(res.members);
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMembers();
  }, [calendarId]);

  const handleRevoke = async (member: CalendarMemberRecord) => {
    const ok = await confirm({
      title: `Revoke access for ${member.member_name || 'this guest'}?`,
      description: 'They will immediately lose access to the private calendar and Memory Wall, even if they already accepted an invitation.',
      confirmLabel: 'Revoke Access',
      destructive: true,
    });
    if (!ok) return;

    try {
      await revokeCalendarMember(member.id, calendarId);
      setMembers((prev) =>
        prev.map((m) =>
          m.id === member.id
            ? { ...m, access_status: 'revoked', revoked_at: new Date().toISOString() }
            : m
        )
      );
      onChanged?.();
      notify('Family member access revoked immediately.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleRemove = async (member: CalendarMemberRecord) => {
    const ok = await confirm({
      title: `Remove ${member.member_name || 'member'}?`,
      description: 'This permanently deletes their access record and revokes their linked invitation.',
      confirmLabel: 'Remove Member',
      destructive: true,
    });
    if (!ok) return;

    try {
      await removeCalendarMember(member.id, calendarId);
      setMembers((prev) => prev.filter((m) => m.id !== member.id));
      onChanged?.();
      notify('Family member removed.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleRoleChange = async (
    member: CalendarMemberRecord,
    nextRole: 'parent' | 'editor' | 'family_member'
  ) => {
    try {
      await updateCalendarMemberPermissions(
        member.id,
        {
          role: nextRole,
          can_customize_theme:
            nextRole === 'family_member' ? false : Boolean(member.can_customize_theme),
        },
        calendarId
      );
      setMembers((prev) =>
        prev.map((m) =>
          m.id === member.id
            ? {
                ...m,
                role: nextRole,
                can_customize_theme:
                  nextRole === 'family_member' ? false : Boolean(m.can_customize_theme),
              }
            : m
        )
      );
      notify(`Updated role to ${nextRole.replace('_', ' ')}.`, 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleToggleCustomizeTheme = async (
    member: CalendarMemberRecord,
    canCustomize: boolean
  ) => {
    try {
      await updateCalendarMemberPermissions(
        member.id,
        { can_customize_theme: canCustomize },
        calendarId
      );
      setMembers((prev) =>
        prev.map((m) =>
          m.id === member.id ? { ...m, can_customize_theme: canCustomize } : m
        )
      );
      notify(
        canCustomize
          ? `Granted theme customization permission to ${member.member_name || 'member'}.`
          : `Restricted theme customization for ${member.member_name || 'member'}.`,
        'success'
      );
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const filtered =
    filter === 'all' ? members : members.filter((m) => m.access_status === filter);

  return (
    <div className="space-y-6 max-w-5xl">
      <div
        className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b"
        style={{ borderColor: 'var(--app-border)' }}
      >
        <div>
          <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
            Role &amp; Theme Permissions
          </p>
          <h1
            className="mt-1 font-serif-display text-3xl sm:text-4xl font-medium"
            style={{ color: 'var(--app-text)' }}
          >
            Family Members
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
            Assign Editor or Parent roles, control Design &amp; Themes customization access, and revoke sessions anytime.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToInvitations}
          className="app-btn-primary min-h-[42px] px-4 py-2 text-xs font-medium self-start sm:self-auto"
        >
          Generate New Invitation
        </button>
      </div>

      <div
        className="flex items-center gap-1 p-1 rounded-xl border w-fit"
        style={{
          backgroundColor: 'var(--app-surface-tint)',
          borderColor: 'var(--app-border)',
        }}
      >
        {(['all', 'active', 'revoked'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`px-3.5 py-1.5 min-h-[36px] text-xs font-medium rounded-lg capitalize transition-colors ${
              filter === tab ? 'shadow-xs' : ''
            }`}
            style={
              filter === tab
                ? { backgroundColor: 'var(--app-surface)', color: 'var(--app-text)' }
                : { color: 'var(--app-muted)' }
            }
          >
            {tab}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="app-card p-8 text-center text-sm" style={{ color: 'var(--app-muted)' }}>
          Loading family members...
        </div>
      ) : filtered.length === 0 ? (
        <div className="app-card p-10 text-center">
          <Users className="w-8 h-8 mx-auto mb-2" style={{ color: 'var(--app-primary)' }} />
          <p className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
            No family members yet
          </p>
          <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
            When relatives open and accept an invitation link, they will appear here with their access status.
          </p>
        </div>
      ) : (
        <div className="app-card divide-y" style={{ borderColor: 'var(--app-border)' }}>
          {filtered.map((member) => (
            <div
              key={member.id}
              className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              style={{ borderColor: 'var(--app-border)' }}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium" style={{ color: 'var(--app-text)' }}>
                    {member.member_name || member.account_name || 'Family Member'}
                  </p>
                  <span aria-hidden="true" style={{ color: 'var(--app-border)' }}>
                    ·
                  </span>
                  <span
                    className="text-xs font-medium capitalize"
                    style={{
                      color:
                        member.access_status === 'active'
                          ? 'var(--app-success)'
                          : 'var(--app-error)',
                    }}
                  >
                    {member.access_status}
                  </span>
                </div>
                <p className="text-xs tabular-nums" style={{ color: 'var(--app-muted)' }}>
                  {member.account_name &&
                  member.account_name.trim() &&
                  member.account_name.trim() !== (member.member_name || '').trim()
                    ? `Account: ${member.account_name} · `
                    : ''}
                  {member.member_email ? `${member.member_email} · ` : 'Invitation Guest · '}
                  Joined {member.created_at.slice(0, 10)}
                  {member.last_access_at
                    ? ` · Last access ${member.last_access_at.slice(0, 16).replace('T', ' ')}`
                    : ''}
                  {member.invitation_prefix ? ` · Invite ${member.invitation_prefix}…` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {member.user_id && member.role !== 'admin' && (
                  <>
                    <select
                      aria-label={`Role for ${member.member_name || 'member'}`}
                      value={member.role}
                      onChange={(e) =>
                        handleRoleChange(
                          member,
                          e.target.value as 'parent' | 'editor' | 'family_member'
                        )
                      }
                      className="app-input min-h-[38px] px-3 py-1 text-xs font-medium"
                    >
                      <option value="family_member">Family Member (Viewer)</option>
                      <option value="editor">Editor</option>
                      <option value="parent">Parent</option>
                    </select>

                    {member.role !== 'family_member' && (
                      <label
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border text-xs flex items-center gap-2 cursor-pointer"
                        style={{
                          backgroundColor: 'var(--app-background)',
                          borderColor: 'var(--app-border)',
                          color: 'var(--app-text)',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(member.can_customize_theme)}
                          onChange={(e) =>
                            handleToggleCustomizeTheme(member, e.target.checked)
                          }
                          className="w-3.5 h-3.5"
                          style={{ accentColor: 'var(--app-primary)' }}
                        />
                        <span>Can Customize Theme</span>
                      </label>
                    )}
                  </>
                )}

                {member.access_status === 'active' && (
                  <button
                    type="button"
                    onClick={() => handleRevoke(member)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border hover:border-rose-300 hover:bg-rose-50 text-xs font-medium hover:text-rose-700 flex items-center gap-1.5"
                    style={{ borderColor: 'var(--app-border)', color: 'var(--app-muted)' }}
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>Revoke Access</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleRemove(member)}
                  aria-label={`Remove ${member.member_name || 'member'}`}
                  className="min-h-[38px] min-w-[38px] px-2.5 py-1.5 rounded-xl border hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 flex items-center justify-center"
                  style={{ borderColor: 'var(--app-border)', color: 'var(--app-muted)' }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
