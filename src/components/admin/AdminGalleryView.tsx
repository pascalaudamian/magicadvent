import { useState } from 'react';
import { Trash2, Edit3, Images, Maximize2, X } from 'lucide-react';
import type { CalendarDayAdmin } from '../../types/calendar';
import { ResponsivePicture } from '../ResponsivePicture';
import { useOverlayBack } from '../../lib/overlayHistory';

interface AdminGalleryViewProps {
  days: CalendarDayAdmin[];
  onEditDay: (day: CalendarDayAdmin) => void;
  onDeletePhoto: (day: CalendarDayAdmin) => Promise<void>;
  onGoToUpload: () => void;
}

export function AdminGalleryView({
  days,
  onEditDay,
  onDeletePhoto,
  onGoToUpload,
}: AdminGalleryViewProps) {
  const [lightboxDay, setLightboxDay] = useState<CalendarDayAdmin | null>(null);
  useOverlayBack('admin-gallery-lightbox', Boolean(lightboxDay), () => setLightboxDay(null));

  const photos = days.filter((d) =>
    Boolean(d.storage_path && (d.thumbnail_url || d.photo_url || d.variants))
  );

  return (
    <div className="space-y-6">
      <div
        className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b"
        style={{ borderColor: 'var(--app-border)' }}
      >
        <div>
          <h1
            className="font-serif-display text-3xl sm:text-4xl font-medium"
            style={{ color: 'var(--app-text)' }}
          >
            Uploaded Photo Vault
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
            All {photos.length} stored photographs across Draft, Scheduled, and Published doors.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToUpload}
          className="app-btn-primary min-h-[44px] px-5 py-2.5 text-sm font-medium self-start sm:self-auto"
        >
          Upload More
        </button>
      </div>

      {photos.length === 0 ? (
        <div className="app-card p-10 text-center max-w-lg mx-auto">
          <Images className="w-8 h-8 mx-auto mb-3" style={{ color: 'var(--app-primary)' }} />
          <h2 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
            No photographs uploaded yet
          </h2>
          <p className="mt-1.5 text-sm" style={{ color: 'var(--app-muted)' }}>
            Upload your baby&apos;s photographs and assign them to any of the 24 days of December.
          </p>
          <button
            type="button"
            onClick={onGoToUpload}
            className="app-btn-primary mt-5 min-h-[44px] px-5 py-2 text-sm font-medium"
          >
            Go to Upload Photos
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {photos.map((day) => (
            <div key={day.day_number} className="app-card p-3.5 flex flex-col justify-between">
              <div>
                <div
                  className="relative aspect-[4/3] rounded-xl overflow-hidden group"
                  style={{ backgroundColor: 'var(--app-background)' }}
                >
                  <ResponsivePicture
                    variants={day.variants}
                    photoUrl={day.photo_url}
                    thumbnailUrl={day.thumbnail_url}
                    context="grid"
                    loading="lazy"
                    alt={day.photo_title || `Day ${day.day_number}`}
                    className="block w-full h-full"
                    imgClassName="w-full h-full object-cover"
                  />
                  {(day.photo_url || day.variants) && (
                    <button
                      type="button"
                      onClick={() => setLightboxDay(day)}
                      aria-label={`Preview Day ${day.day_number} photograph`}
                      className="absolute top-2.5 right-2.5 min-h-[38px] min-w-[38px] rounded-lg bg-white/90 flex items-center justify-center sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shadow-xs"
                      style={{ color: 'var(--app-text)' }}
                    >
                      <Maximize2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="mt-3 px-1">
                  <div
                    className="flex items-center justify-between text-xs"
                    style={{ color: 'var(--app-muted)' }}
                  >
                    <span className="font-medium" style={{ color: 'var(--app-primary)' }}>
                      Day {String(day.day_number).padStart(2, '0')} · {day.scheduled_date}
                    </span>
                    <span className="capitalize">{day.status}</span>
                  </div>
                  <p className="mt-1 font-serif-display text-xl truncate" style={{ color: 'var(--app-text)' }}>
                    {day.photo_title || 'Untitled memory'}
                  </p>
                </div>
              </div>

              <div
                className="mt-4 pt-3 border-t flex items-center gap-2"
                style={{ borderColor: 'var(--app-border)' }}
              >
                <button
                  type="button"
                  onClick={() => onEditDay(day)}
                  className="app-btn-secondary flex-1 min-h-[40px] px-3 py-1.5 text-xs font-medium flex items-center justify-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
                  <span>Edit / Replace</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeletePhoto(day)}
                  aria-label={`Delete photo from Day ${day.day_number}`}
                  className="min-h-[40px] min-w-[40px] rounded-xl border hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 flex items-center justify-center"
                  style={{ borderColor: 'var(--app-border)', color: 'var(--app-muted)' }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {lightboxDay && (
        <div
          className="fixed inset-0 z-50 bg-[#1B1714]/92 flex items-center justify-center p-4 pb-safe"
          onClick={() => setLightboxDay(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`Day ${lightboxDay.day_number} full size preview`}
        >
          <button
            type="button"
            onClick={() => setLightboxDay(null)}
            aria-label="Close full size preview"
            className="absolute top-4 right-4 min-h-[48px] min-w-[48px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <div onClick={(e) => e.stopPropagation()} className="max-h-[88dvh] max-w-[94vw]">
            <ResponsivePicture
              variants={lightboxDay.variants}
              photoUrl={lightboxDay.photo_url}
              thumbnailUrl={lightboxDay.thumbnail_url}
              context="fullscreen"
              alt={lightboxDay.photo_title || `Day ${lightboxDay.day_number} full size preview`}
              imgClassName="max-h-[88dvh] max-w-[94vw] w-auto h-auto object-contain rounded-xl shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
