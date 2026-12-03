import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import type { CalendarDayAdmin } from '../../types/calendar';
import { updateAdminDay } from '../../lib/api';
import { useToast } from '../ToastContext';

interface MessagesManagerProps {
  calendarId: string;
  days: CalendarDayAdmin[];
  onDayUpdated: (day: CalendarDayAdmin) => void;
}

export function MessagesManager({ calendarId, days, onDayUpdated }: MessagesManagerProps) {
  const { notify } = useToast();
  const [drafts, setDrafts] = useState<Record<number, { title: string; message: string; caption: string }>>(() => {
    const initial: Record<number, { title: string; message: string; caption: string }> = {};
    for (const d of days) {
      initial[d.day_number] = {
        title: d.photo_title || '',
        message: d.message || '',
        caption: d.caption || '',
      };
    }
    return initial;
  });
  const [savingDay, setSavingDay] = useState<number | null>(null);

  useEffect(() => {
    const initial: Record<number, { title: string; message: string; caption: string }> = {};
    for (const d of days) {
      initial[d.day_number] = {
        title: d.photo_title || '',
        message: d.message || '',
        caption: d.caption || '',
      };
    }
    setDrafts(initial);
  }, [calendarId, days]);

  const handleFieldChange = (
    dayNumber: number,
    field: 'title' | 'message' | 'caption',
    value: string
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [dayNumber]: {
        ...(prev[dayNumber] || { title: '', message: '', caption: '' }),
        [field]: value,
      },
    }));
  };

  const handleSaveRow = async (day: CalendarDayAdmin) => {
    const entry = drafts[day.day_number];
    if (!entry) return;
    setSavingDay(day.day_number);
    try {
      const nextStatus =
        day.status === 'empty' && entry.message.trim() ? 'draft' : day.status;
      const res = await updateAdminDay(
        day.day_number,
        {
          photo_title: entry.title,
          message: entry.message,
          caption: entry.caption,
          status: nextStatus,
        },
        calendarId
      );
      onDayUpdated(res.day);
      notify(`Day ${day.day_number} message saved.`, 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSavingDay(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b" style={{ borderColor: 'var(--app-border)' }}>
        <h1
          className="font-serif-display text-3xl sm:text-4xl font-medium"
          style={{ color: 'var(--app-text)' }}
        >
          Daily Messages
        </h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
          Write and refine the personal notes family members will read each morning.
        </p>
      </div>

      <div className="space-y-4">
        {days.map((day) => {
          const entry = drafts[day.day_number] || {
            title: day.photo_title || '',
            message: day.message || '',
            caption: day.caption || '',
          };
          const isSaving = savingDay === day.day_number;

          return (
            <div key={day.day_number} className="app-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2.5">
                  <span
                    className="font-serif-display text-2xl font-medium tabular-nums"
                    style={{ color: 'var(--app-text)' }}
                  >
                    Day {String(day.day_number).padStart(2, '0')}
                  </span>
                  <span className="text-xs tabular-nums" style={{ color: 'var(--app-muted)' }}>
                    {day.scheduled_date} · <span className="capitalize">{day.status}</span>
                  </span>
                </div>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleSaveRow(day)}
                  className="app-btn-secondary min-h-[40px] px-4 py-1.5 text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
                  <span>{isSaving ? 'Saving...' : 'Save Note'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={entry.title}
                  onChange={(e) => handleFieldChange(day.day_number, 'title', e.target.value)}
                  placeholder="Optional title (e.g. Morning by the Tree)"
                  className="app-input min-h-[42px] px-3.5 py-2 text-base sm:text-sm"
                />
                <input
                  type="text"
                  value={entry.caption}
                  onChange={(e) => handleFieldChange(day.day_number, 'caption', e.target.value)}
                  placeholder="Optional Polaroid caption"
                  className="app-input min-h-[42px] px-3.5 py-2 text-base sm:text-sm"
                />
              </div>

              <textarea
                rows={2}
                value={entry.message}
                onChange={(e) => handleFieldChange(day.day_number, 'message', e.target.value)}
                placeholder="Your little smile makes every day brighter. We love you more than words can say."
                className="app-input w-full px-3.5 py-2.5 text-base sm:text-sm"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
