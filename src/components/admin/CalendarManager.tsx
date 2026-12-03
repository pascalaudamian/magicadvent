import { useState } from 'react';
import { Edit3, Trash2, Image as ImageIcon } from 'lucide-react';
import type { CalendarDayAdmin, DayStatus } from '../../types/calendar';

interface CalendarManagerProps {
  days: CalendarDayAdmin[];
  onEditDay: (day: CalendarDayAdmin) => void;
  onDeleteDay: (day: CalendarDayAdmin) => Promise<void>;
}

const STATUS_FILTERS: Array<{ id: 'all' | DayStatus; label: string }> = [
  { id: 'all', label: 'All 24' },
  { id: 'published', label: 'Published' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'draft', label: 'Draft' },
  { id: 'empty', label: 'Empty' },
];

function statusLabelColor(status: DayStatus): string {
  if (status === 'published') return 'var(--app-success)';
  if (status === 'scheduled') return 'var(--app-primary)';
  if (status === 'draft') return 'var(--app-warning)';
  return 'var(--app-muted)';
}

export function CalendarManager({ days, onEditDay, onDeleteDay }: CalendarManagerProps) {
  const [filter, setFilter] = useState<'all' | DayStatus>('all');
  const [deletingDay, setDeletingDay] = useState<number | null>(null);

  const filtered = filter === 'all' ? days : days.filter((d) => d.status === filter);

  const handleDelete = async (day: CalendarDayAdmin) => {
    setDeletingDay(day.day_number);
    try {
      await onDeleteDay(day);
    } finally {
      setDeletingDay(null);
    }
  };

  return (
    <div className="space-y-6">
      <div
        className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b"
        style={{ borderColor: 'var(--app-border)' }}
      >
        <div>
          <h1
            className="font-serif-display text-3xl sm:text-4xl font-medium"
            style={{ color: 'var(--app-text)' }}
          >
            Manage Calendar
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
            Select any December door to upload a photo, write a note, or schedule publication.
          </p>
        </div>

        {/* Segmented status filter */}
        <div
          className="flex flex-wrap items-center gap-1 p-1 rounded-xl border self-start"
          style={{
            backgroundColor: 'var(--app-surface-tint)',
            borderColor: 'var(--app-border)',
          }}
        >
          {STATUS_FILTERS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                filter === tab.id ? 'shadow-xs' : ''
              }`}
              style={
                filter === tab.id
                  ? { backgroundColor: 'var(--app-surface)', color: 'var(--app-text)' }
                  : { color: 'var(--app-muted)' }
              }
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="app-card p-10 text-center">
          <p className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
            No days match this filter
          </p>
          <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
            Switch back to All 24 to view every door in your calendar.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
          {filtered.map((day) => {
            const hasContent = Boolean(day.storage_path || day.message.trim());
            return (
              <div
                key={day.day_number}
                className="app-card p-3 sm:p-4 flex flex-col justify-between gap-3 sm:gap-4 transition-colors"
              >
                <div>
                  <div className="flex items-baseline justify-between gap-1.5">
                    <span
                      className="font-serif-display text-xl sm:text-2xl font-medium tabular-nums"
                      style={{ color: 'var(--app-text)' }}
                    >
                      Day {String(day.day_number).padStart(2, '0')}
                    </span>
                    <span
                      className="text-[11px] sm:text-xs font-medium capitalize"
                      style={{ color: statusLabelColor(day.status) }}
                    >
                      {day.status}
                    </span>
                  </div>
                  <p className="text-[11px] sm:text-xs tabular-nums mt-0.5" style={{ color: 'var(--app-muted)' }}>
                    {day.scheduled_date}
                  </p>

                  {/* Thumbnail */}
                  <div
                    className="mt-2.5 sm:mt-3 aspect-[4/3] rounded-xl overflow-hidden border flex items-center justify-center"
                    style={{
                      backgroundColor: 'var(--app-background)',
                      borderColor: 'var(--app-border)',
                    }}
                  >
                    {day.thumbnail_url || day.photo_url ? (
                      <img
                        src={day.thumbnail_url || day.photo_url || ''}
                        alt={day.photo_title || `Day ${day.day_number}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center p-2 text-center opacity-60" style={{ color: 'var(--app-muted)' }}>
                        <ImageIcon className="w-5 h-5 mb-1" />
                        <span className="text-[11px]">No photo</span>
                      </div>
                    )}
                  </div>

                  {/* Message preview */}
                  <p className="mt-2.5 sm:mt-3 text-xs line-clamp-2 min-h-[2rem]" style={{ color: 'var(--app-muted)' }}>
                    {day.message.trim() || day.photo_title.trim() || 'No message added yet.'}
                  </p>
                </div>

                {/* Actions */}
                <div
                  className="flex items-center gap-1.5 sm:gap-2 pt-2 border-t"
                  style={{ borderColor: 'var(--app-border)' }}
                >
                  <button
                    type="button"
                    onClick={() => onEditDay(day)}
                    className="app-btn-secondary flex-1 min-h-[42px] px-2.5 sm:px-3 py-2 text-xs font-medium flex items-center justify-center gap-1.5"
                  >
                    <Edit3 className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
                    <span>Edit</span>
                  </button>

                  {hasContent && (
                    <button
                      type="button"
                      disabled={deletingDay === day.day_number}
                      onClick={() => handleDelete(day)}
                      aria-label={`Delete content for Day ${day.day_number}`}
                      className="min-h-[42px] min-w-[42px] px-2 py-2 rounded-xl border hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 flex items-center justify-center transition-colors disabled:opacity-50"
                      style={{
                        borderColor: 'var(--app-border)',
                        color: 'var(--app-muted)',
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
