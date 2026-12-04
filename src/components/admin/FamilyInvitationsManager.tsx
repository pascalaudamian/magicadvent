import React, { useEffect, useState } from 'react';
import {
  Link2,
  Copy,
  Check,
  Mail,
  MessageCircle,
  Ban,
  RefreshCw,
} from 'lucide-react';
import {
  createFamilyInvitation,
  fetchFamilyInvitations,
  resendFamilyInvitation,
  revokeFamilyInvitation,
} from '../../lib/api';
import type {
  CalendarSummary,
  FamilyInvitationRecord,
  InvitationStatus,
  MemoryWallSummary,
  ResourceType,
} from '../../types/calendar';
import { useToast } from '../ToastContext';

interface FamilyInvitationsManagerProps {
  calendarId?: string;
  calendarTitle?: string;
  babyName?: string;
  ownedCalendars?: CalendarSummary[];
  ownedMemoryWalls?: MemoryWallSummary[];
  onChanged?: () => void;
}

function statusColorVar(
  status: InvitationStatus,
  isExhausted: boolean
): string {
  if (status === 'revoked') return 'var(--app-error)';
  if (status === 'expired' || isExhausted) return 'var(--app-warning)';
  if (status === 'accepted') return 'var(--app-success)';
  return 'var(--app-primary)';
}

function formatExpirationDate(expiresAt: string | null): string {
  if (!expiresAt) return 'No expiration';
  const d = new Date(expiresAt);
  if (Number.isNaN(d.getTime())) return expiresAt.slice(0, 10);
  return d.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function FamilyInvitationsManager({
  calendarId,
  calendarTitle,
  babyName,
  ownedCalendars = [],
  ownedMemoryWalls = [],
  onChanged,
}: FamilyInvitationsManagerProps) {
  const { notify, confirm } = useToast();
  const [invitations, setInvitations] = useState<FamilyInvitationRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [targetType, setTargetType] = useState<ResourceType>(() =>
    calendarId || ownedCalendars.length > 0 || ownedMemoryWalls.length === 0
      ? 'calendar'
      : 'memory_wall'
  );
  const [targetResourceId, setTargetResourceId] = useState<string>(() => {
    if (calendarId) return calendarId;
    if (ownedCalendars.length > 0) return ownedCalendars[0].id;
    if (ownedMemoryWalls.length > 0) return ownedMemoryWalls[0].id;
    return '';
  });

  useEffect(() => {
    if (targetType === 'calendar') {
      const exists = ownedCalendars.some((c) => c.id === targetResourceId);
      if (!exists) {
        setTargetResourceId(calendarId || ownedCalendars[0]?.id || '');
      }
    } else {
      const exists = ownedMemoryWalls.some((w) => w.id === targetResourceId);
      if (!exists) {
        setTargetResourceId(ownedMemoryWalls[0]?.id || '');
      }
    }
  }, [calendarId, ownedCalendars, ownedMemoryWalls, targetResourceId, targetType]);

  const [invitedName, setInvitedName] = useState('');
  const [invitedEmail, setInvitedEmail] = useState('');
  const [invitedRole, setInvitedRole] = useState<'viewer' | 'editor'>('viewer');
  const [expiresInDays, setExpiresInDays] = useState<number>(30);
  const [maxUsesOption, setMaxUsesOption] = useState<string>('10');
  const [creating, setCreating] = useState(false);

  const [latestUrl, setLatestUrl] = useState<string | null>(null);
  const [latestRecipient, setLatestRecipient] = useState<string>('');
  const [sessionUrls, setSessionUrls] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [filter, setFilter] = useState<'all' | InvitationStatus>('all');

  const activeCalArg = targetType === 'calendar' ? targetResourceId || calendarId : undefined;
  const activeWallArg = targetType === 'memory_wall' ? targetResourceId : undefined;

  const loadInvitations = async () => {
    if (!activeCalArg && !activeWallArg) {
      setInvitations([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchFamilyInvitations(activeCalArg, activeWallArg);
      setInvitations(res.invitations);
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadInvitations();
  }, [activeCalArg, activeWallArg]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCalArg && !activeWallArg) {
      notify('Please select or create a Calendar or Memory Wall first.', 'error');
      return;
    }
    setCreating(true);
    setCopied(false);
    try {
      const maxUsesValue =
        maxUsesOption === 'unlimited' ? null : Number(maxUsesOption);
      const res = await createFamilyInvitation(
        {
          invited_name: invitedName.trim() || 'Family & Friends',
          invited_email: invitedEmail.trim(),
          expires_in_days: expiresInDays > 0 ? expiresInDays : null,
          max_uses: maxUsesValue,
          resource_type: targetType,
          invited_role: invitedRole,
        },
        activeCalArg,
        activeWallArg
      );
      const url = `${window.location.origin}/invite/${encodeURIComponent(res.rawToken)}`;
      setLatestUrl(url);
      setLatestRecipient(res.invitation.invited_name);
      setSessionUrls((prev) => ({ ...prev, [res.invitation.id]: url }));
      setInvitations((prev) => [res.invitation, ...prev]);
      setInvitedName('');
      setInvitedEmail('');
      onChanged?.();
      notify('Private invitation link generated.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleResend = async (inv: FamilyInvitationRecord) => {
    try {
      const res = await resendFamilyInvitation(inv.id, activeCalArg, activeWallArg);
      const url = `${window.location.origin}/invite/${encodeURIComponent(res.rawToken)}`;
      setLatestUrl(url);
      setLatestRecipient(res.invitation.invited_name);
      setSessionUrls((prev) => ({ ...prev, [inv.id]: url }));
      setInvitations((prev) => prev.map((x) => (x.id === inv.id ? res.invitation : x)));
      onChanged?.();
      notify(`Fresh invitation link generated for ${inv.invited_name}.`, 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleCopyRowLink = async (inv: FamilyInvitationRecord) => {
    const existingUrl = sessionUrls[inv.id];
    if (existingUrl) {
      await navigator.clipboard?.writeText(existingUrl);
      setCopiedId(inv.id);
      setTimeout(() => setCopiedId((curr) => (curr === inv.id ? null : curr)), 2000);
      notify('Invitation link copied.', 'success');
      return;
    }
    try {
      const res = await resendFamilyInvitation(inv.id, activeCalArg, activeWallArg);
      const url = `${window.location.origin}/invite/${encodeURIComponent(res.rawToken)}`;
      setLatestUrl(url);
      setLatestRecipient(res.invitation.invited_name);
      setSessionUrls((prev) => ({ ...prev, [inv.id]: url }));
      setInvitations((prev) => prev.map((x) => (x.id === inv.id ? res.invitation : x)));
      await navigator.clipboard?.writeText(url);
      setCopiedId(inv.id);
      setTimeout(() => setCopiedId((curr) => (curr === inv.id ? null : curr)), 2000);
      onChanged?.();
      notify('Fresh invitation link generated and copied.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleRevoke = async (inv: FamilyInvitationRecord) => {
    const ok = await confirm({
      title: `Revoke invitation for "${inv.invited_name}"?`,
      description: 'This immediately blocks this invitation link and invalidates active guest sessions tied to it.',
      confirmLabel: 'Revoke Immediately',
      destructive: true,
    });
    if (!ok) return;

    try {
      await revokeFamilyInvitation(inv.id, activeCalArg, activeWallArg);
      setInvitations((prev) =>
        prev.map((x) =>
          x.id === inv.id ? { ...x, status: 'revoked', revoked_at: new Date().toISOString() } : x
        )
      );
      setSessionUrls((prev) => {
        const next = { ...prev };
        delete next[inv.id];
        return next;
      });
      onChanged?.();
      notify('Invitation link revoked immediately.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const selectedWall = ownedMemoryWalls.find((w) => w.id === activeWallArg);
  const selectedCal = ownedCalendars.find((c) => c.id === activeCalArg);
  const resolvedCalTitle = selectedCal?.calendar_title || calendarTitle || '24 Little Moments';
  const resolvedBabyName = selectedCal?.baby_name ?? babyName ?? '';

  const titleDisplay =
    targetType === 'memory_wall'
      ? `${selectedWall?.title || 'Memory Wall'}`
      : resolvedBabyName
      ? `${resolvedCalTitle} – ${resolvedBabyName}'s First Christmas`
      : `${resolvedCalTitle} – Baby's First Christmas`;

  const shareText = latestUrl
    ? `You're invited to discover ${titleDisplay}! Open your personal invitation here: ${latestUrl}`
    : '';

  const filtered =
    filter === 'all' ? invitations : invitations.filter((i) => i.status === filter);

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="pb-5 border-b" style={{ borderColor: 'var(--app-border)' }}>
        <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
          Private Access Control
        </p>
        <h1
          className="mt-1 font-serif-display text-3xl sm:text-4xl font-medium"
          style={{ color: 'var(--app-text)' }}
        >
          Invite Your Family &amp; Collaborators
        </h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
          Generate cryptographically secure invitation links for any of your Advent Calendars or Memory Walls, assign Viewer or Editor roles, and revoke links anytime.
        </p>
      </div>

      {/* Create Invitation Form */}
      <form onSubmit={handleGenerate} className="app-card p-5 sm:p-6 space-y-4">
        {(ownedCalendars.length > 0 || ownedMemoryWalls.length > 0) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pb-2 border-b" style={{ borderColor: 'var(--app-border)' }}>
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Resource Type
              </label>
              <select
                value={targetType}
                onChange={(e) => setTargetType(e.target.value as ResourceType)}
                className="app-input w-full min-h-[42px] px-3.5 py-2 text-sm"
              >
                {ownedCalendars.length > 0 && <option value="calendar">Advent Calendar</option>}
                {ownedMemoryWalls.length > 0 && <option value="memory_wall">Memory Wall</option>}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
                Target {targetType === 'calendar' ? 'Advent Calendar' : 'Memory Wall'}
              </label>
              <select
                value={targetResourceId}
                onChange={(e) => setTargetResourceId(e.target.value)}
                className="app-input w-full min-h-[42px] px-3.5 py-2 text-sm"
              >
                {targetType === 'calendar'
                  ? ownedCalendars.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.calendar_title} ({c.calendar_year})
                      </option>
                    ))
                  : ownedMemoryWalls.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.title}
                      </option>
                    ))}
              </select>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
              Recipient Name (Optional)
            </label>
            <input
              type="text"
              value={invitedName}
              onChange={(e) => setInvitedName(e.target.value)}
              placeholder="e.g. Aunt Clara"
              className="app-input w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
              Recipient Email (Optional)
            </label>
            <input
              type="email"
              value={invitedEmail}
              onChange={(e) => setInvitedEmail(e.target.value)}
              placeholder="clara@family.com"
              className="app-input w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
              Invited Role
            </label>
            <select
              value={invitedRole}
              onChange={(e) => setInvitedRole(e.target.value as 'viewer' | 'editor')}
              className="app-input w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm"
            >
              <option value="viewer">Viewer (Read Only)</option>
              <option value="editor">Editor (Can Upload &amp; Edit)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--app-text)' }}>
              Expiration
            </label>
            <select
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(Number(e.target.value))}
              className="app-input w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm"
            >
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
              <option value={90}>90 days</option>
              <option value={0}>No expiration</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="invite-max-uses"
              className="block text-xs font-medium mb-1.5"
              style={{ color: 'var(--app-text)' }}
            >
              Max Uses
            </label>
            <select
              id="invite-max-uses"
              value={maxUsesOption}
              onChange={(e) => setMaxUsesOption(e.target.value)}
              className="app-input w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm"
            >
              <option value="1">1 device / use</option>
              <option value="5">Up to 5 uses</option>
              <option value="10">Up to 10 uses</option>
              <option value="25">Up to 25 uses</option>
              <option value="100">Up to 100 uses</option>
              <option value="unlimited">Unlimited</option>
            </select>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creating}
            className="app-btn-primary min-h-[44px] px-5 py-2.5 text-sm font-medium flex items-center gap-2 disabled:opacity-60"
          >
            <Link2 className="w-4 h-4" />
            <span>{creating ? 'Generating...' : 'Generate Invitation Link'}</span>
          </button>
        </div>
      </form>

      {/* Latest Created URL Banner */}
      {latestUrl && (
        <div
          className="border rounded-2xl p-5 space-y-3"
          style={{
            backgroundColor: 'var(--app-background)',
            borderColor: 'var(--app-primary)',
          }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
              Ready to share for {latestRecipient || 'Family'} (plaintext URL shown once for security)
            </p>
          </div>
          <p
            className="text-xs break-all select-all border rounded-xl px-3.5 py-2.5"
            style={{
              color: 'var(--app-text)',
              backgroundColor: 'var(--app-surface)',
              borderColor: 'var(--app-border)',
            }}
          >
            {latestUrl}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(latestUrl);
                setCopied(true);
                notify('Invitation link copied.', 'success');
              }}
              className="app-btn-secondary min-h-[40px] px-4 py-1.5 text-xs font-medium flex items-center gap-1.5"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5" style={{ color: 'var(--app-success)' }} />
              ) : (
                <Copy className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
              )}
              <span>{copied ? 'Copied' : 'Copy Link'}</span>
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="app-btn-secondary min-h-[40px] px-4 py-1.5 text-xs font-medium flex items-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5" style={{ color: 'var(--app-success)' }} />
              <span>Share via WhatsApp</span>
            </a>
            <a
              href={`mailto:?subject=${encodeURIComponent(`You're Invited: ${titleDisplay}`)}&body=${encodeURIComponent(shareText)}`}
              className="app-btn-secondary min-h-[40px] px-4 py-1.5 text-xs font-medium flex items-center gap-1.5"
            >
              <Mail className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
              <span>Share via Email</span>
            </a>
          </div>
        </div>
      )}

      {/* Invitations History Table */}
      <div className="app-card overflow-hidden">
        <div
          className="px-5 py-4 border-b flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: 'var(--app-border)' }}
        >
          <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
            Invitation History
          </h2>
          <div
            className="flex flex-wrap items-center gap-1 p-1 border rounded-xl"
            style={{
              backgroundColor: 'var(--app-background)',
              borderColor: 'var(--app-border)',
            }}
          >
            {(['all', 'pending', 'accepted', 'expired', 'revoked'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                className={`px-3 py-1 min-h-[34px] text-xs font-medium rounded-lg capitalize transition-colors ${
                  filter === st ? 'shadow-xs' : ''
                }`}
                style={
                  filter === st
                    ? { backgroundColor: 'var(--app-surface)', color: 'var(--app-text)' }
                    : { color: 'var(--app-muted)' }
                }
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm" style={{ color: 'var(--app-muted)' }}>
            Loading invitations...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm" style={{ color: 'var(--app-muted)' }}>
            No invitations match this filter yet.
          </div>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--app-border)' }}>
            {filtered.map((inv) => {
              const isUnlimited = inv.max_uses === null || inv.max_uses === undefined;
              const isExhausted = !isUnlimited && inv.use_count >= inv.max_uses!;
              const statusLabel =
                inv.status === 'revoked'
                  ? 'Revoked'
                  : inv.status === 'expired'
                  ? 'Expired'
                  : isExhausted
                  ? 'Limit Reached'
                  : 'Active';

              return (
                <div
                  key={inv.id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  style={{ borderColor: 'var(--app-border)' }}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium" style={{ color: 'var(--app-text)' }}>
                        {inv.invited_name || 'Family Guest'}
                      </p>
                      <span aria-hidden="true" style={{ color: 'var(--app-border)' }}>
                        ·
                      </span>
                      <span
                        className="text-xs font-medium"
                        style={{ color: statusColorVar(inv.status, isExhausted) }}
                      >
                        Status: {statusLabel}
                      </span>
                      {isUnlimited && (
                        <>
                          <span aria-hidden="true" style={{ color: 'var(--app-border)' }}>
                            ·
                          </span>
                          <span
                            className="text-[11px] font-medium px-2 py-0.5 rounded-md border"
                            style={{
                              backgroundColor: 'var(--app-primary-soft)',
                              borderColor: 'var(--app-border)',
                              color: 'var(--app-primary)',
                            }}
                          >
                            Unlimited
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-xs tabular-nums" style={{ color: 'var(--app-muted)' }}>
                      {inv.invited_email ? `${inv.invited_email} · ` : ''}
                      Uses: {inv.use_count} / {isUnlimited ? 'Unlimited' : inv.max_uses} ·{' '}
                      Expiration: {formatExpirationDate(inv.expires_at)} · Token {inv.token_prefix}…
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {inv.status !== 'revoked' && inv.status !== 'expired' && (
                      <button
                        type="button"
                        onClick={() => void handleCopyRowLink(inv)}
                        className="app-btn-secondary min-h-[38px] px-3 py-1.5 text-xs font-medium flex items-center gap-1.5"
                      >
                        {copiedId === inv.id ? (
                          <Check className="w-3.5 h-3.5" style={{ color: 'var(--app-success)' }} />
                        ) : (
                          <Copy className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
                        )}
                        <span>{copiedId === inv.id ? 'Copied' : 'Copy Link'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleResend(inv)}
                      className="app-btn-secondary min-h-[38px] px-3 py-1.5 text-xs font-medium flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
                      <span>New Link</span>
                    </button>
                    {inv.status !== 'revoked' && (
                      <button
                        type="button"
                        onClick={() => handleRevoke(inv)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border hover:border-rose-300 hover:bg-rose-50 text-xs font-medium hover:text-rose-700 flex items-center gap-1.5"
                        style={{ borderColor: 'var(--app-border)', color: 'var(--app-muted)' }}
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Revoke</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
