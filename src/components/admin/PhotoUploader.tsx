import React, { useRef, useState } from 'react';
import { Upload, X, CheckCircle2, AlertCircle } from 'lucide-react';
import type { CalendarDayAdmin, DayStatus } from '../../types/calendar';
import { uploadAdminDayPhoto } from '../../lib/api';
import { useToast } from '../ToastContext';

interface QueuedUpload {
  id: string;
  file: File;
  previewUrl: string;
  dayNumber: number;
  photoTitle: string;
  caption: string;
  message: string;
  progress: number;
  state: 'queued' | 'uploading' | 'done' | 'error';
  errorMessage?: string;
}

interface PhotoUploaderProps {
  calendarId: string;
  days: CalendarDayAdmin[];
  onUploaded: () => Promise<void>;
}

const ACCEPTED_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/heic',
  'image/heic-sequence',
  'image/heif',
  'image/heif-sequence',
  'image/gif',
  'image/bmp',
  'image/x-ms-bmp',
  'image/tiff',
  'image/tif',
];
const ACCEPTED_EXTENSION_RE = /\.(jpe?g|png|webp|avif|heic|heif|gif|bmp|tiff?)$/i;
const ACCEPTED_INPUT_ATTR =
  'image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/gif,image/bmp,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.gif,.bmp,.tif,.tiff';
const MAX_PHOTO_BYTES = 20 * 1024 * 1024;

function isSupportedImageFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime && ACCEPTED_TYPES.includes(mime)) return true;
  if ((!mime || mime === 'application/octet-stream') && ACCEPTED_EXTENSION_RE.test(file.name)) {
    return true;
  }
  return false;
}

export function PhotoUploader({ calendarId, days, onUploaded }: PhotoUploaderProps) {
  const { notify } = useToast();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [queue, setQueue] = useState<QueuedUpload[]>([]);
  const [targetStatus, setTargetStatus] = useState<DayStatus>('scheduled');
  const [dragActive, setDragActive] = useState(false);
  const [isUploadingAll, setIsUploadingAll] = useState(false);

  const enqueueFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;

    const emptyDayNumbers = days
      .filter((d) => !d.storage_path)
      .map((d) => d.day_number);

    const usedInQueue = new Set(queue.map((q) => q.dayNumber));
    const availablePool = [
      ...emptyDayNumbers.filter((n) => !usedInQueue.has(n)),
      ...days.map((d) => d.day_number).filter((n) => !usedInQueue.has(n)),
    ];

    const added: QueuedUpload[] = [];
    let rejectedCount = 0;

    Array.from(fileList).forEach((file) => {
      if (!isSupportedImageFile(file) || file.size > MAX_PHOTO_BYTES) {
        rejectedCount++;
        return;
      }
      const nextDay =
        availablePool.find((n) => !added.some((a) => a.dayNumber === n)) ||
        ((queue.length + added.length) % days.length) + 1;

      added.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        dayNumber: nextDay,
        photoTitle: '',
        caption: '',
        message: '',
        progress: 0,
        state: 'queued',
      });
    });

    if (rejectedCount > 0) {
      notify(
        `${rejectedCount} file(s) skipped. Supported formats: JPG, PNG, WEBP, AVIF, HEIC, HEIF, GIF, BMP, TIFF under 20 MB.`,
        'error'
      );
    }

    if (added.length > 0) {
      setQueue((prev) => [...prev, ...added]);
    }
  };

  const updateItem = (id: string, patch: Partial<QueuedUpload>) => {
    setQueue((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeItem = (id: string) => {
    setQueue((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.id !== id);
    });
  };

  const handleUploadAll = async () => {
    const pending = queue.filter((q) => q.state === 'queued' || q.state === 'error');
    if (pending.length === 0) return;

    setIsUploadingAll(true);
    let successCount = 0;

    for (const item of pending) {
      updateItem(item.id, { state: 'uploading', progress: 5, errorMessage: undefined });
      try {
        await uploadAdminDayPhoto(
          item.dayNumber,
          item.file,
          {
            photo_title: item.photoTitle || undefined,
            caption: item.caption || undefined,
            message: item.message || undefined,
            status: targetStatus,
            allowDuplicate: true,
          },
          (pct) => updateItem(item.id, { progress: pct }),
          calendarId
        );
        updateItem(item.id, { state: 'done', progress: 100 });
        successCount++;
      } catch (err) {
        updateItem(item.id, {
          state: 'error',
          errorMessage: (err as Error).message,
        });
      }
    }

    await onUploaded();
    setIsUploadingAll(false);

    if (successCount > 0) {
      notify(`Uploaded and optimized ${successCount} photograph(s).`, 'success');
    }
  };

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
            Upload Photos
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--app-muted)' }}>
            Upload one or multiple baby photographs, map them to calendar days, and optimize automatically.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <label
            htmlFor="bulk-target-status"
            className="text-xs font-medium"
            style={{ color: 'var(--app-muted)' }}
          >
            Assign as:
          </label>
          <select
            id="bulk-target-status"
            value={targetStatus}
            onChange={(e) => setTargetStatus(e.target.value as DayStatus)}
            className="app-input min-h-[40px] px-3 py-1.5 text-xs font-medium"
          >
            <option value="draft">Draft</option>
            <option value="scheduled">Scheduled</option>
            <option value="published">Published</option>
          </select>
        </div>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          enqueueFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className="cursor-pointer rounded-3xl border-2 border-dashed p-8 sm:p-12 text-center transition-colors"
        style={
          dragActive
            ? {
                borderColor: 'var(--app-primary)',
                backgroundColor: 'var(--app-primary-soft)',
              }
            : {
                borderColor: 'var(--app-border)',
                backgroundColor: 'var(--app-surface)',
              }
        }
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPTED_INPUT_ATTR}
          onChange={(e) => {
            enqueueFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
        <div
          className="w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto"
          style={{
            backgroundColor: 'var(--app-background)',
            borderColor: 'var(--app-border)',
            color: 'var(--app-primary)',
          }}
        >
          <Upload className="w-5 h-5" />
        </div>
        <h2 className="mt-4 font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
          Drop photographs here or browse device
        </h2>
        <p className="mt-1.5 text-sm" style={{ color: 'var(--app-muted)' }}>
          Select multiple JPG, PNG, WEBP, AVIF, HEIC, GIF, BMP, or TIFF photos (up to 20 MB each).
        </p>
      </div>

      {/* Bulk Mapping Queue */}
      {queue.length > 0 && (
        <div className="app-card overflow-hidden">
          <div
            className="px-5 py-4 border-b flex flex-wrap items-center justify-between gap-3"
            style={{ borderColor: 'var(--app-border)' }}
          >
            <p className="text-sm font-medium tabular-nums" style={{ color: 'var(--app-text)' }}>
              {queue.length} photo(s) mapped for upload
            </p>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={isUploadingAll}
                onClick={() => {
                  queue.forEach((q) => URL.revokeObjectURL(q.previewUrl));
                  setQueue([]);
                }}
                className="app-btn-secondary min-h-[40px] px-3.5 py-1.5 text-xs font-medium disabled:opacity-50"
              >
                Clear Queue
              </button>
              <button
                type="button"
                disabled={
                  isUploadingAll ||
                  queue.every((q) => q.state === 'done')
                }
                onClick={handleUploadAll}
                className="app-btn-primary min-h-[40px] px-5 py-1.5 text-xs font-medium disabled:opacity-50"
              >
                {isUploadingAll ? 'Uploading...' : 'Confirm & Upload All'}
              </button>
            </div>
          </div>

          <div className="divide-y" style={{ borderColor: 'var(--app-border)' }}>
            {queue.map((item, idx) => (
              <div
                key={item.id}
                className="p-4 sm:p-5 flex flex-col md:flex-row gap-4"
                style={{ borderColor: 'var(--app-border)' }}
              >
                <div
                  className="w-full md:w-32 aspect-[4/3] rounded-xl overflow-hidden border shrink-0"
                  style={{
                    backgroundColor: 'var(--app-background)',
                    borderColor: 'var(--app-border)',
                  }}
                >
                  <img
                    src={item.previewUrl}
                    alt={`Queued photo ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                </div>

                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-start">
                  <div>
                    <label
                      className="block text-[11px] font-medium mb-1"
                      style={{ color: 'var(--app-muted)' }}
                    >
                      Photo {idx + 1} → Calendar Day
                    </label>
                    <select
                      value={item.dayNumber}
                      disabled={item.state === 'uploading' || item.state === 'done'}
                      onChange={(e) => updateItem(item.id, { dayNumber: Number(e.target.value) })}
                      className="app-input w-full min-h-[44px] px-3 text-base sm:text-xs font-medium"
                    >
                      {days.map((d) => (
                        <option key={d.day_number} value={d.day_number}>
                          Day {d.day_number} ({d.scheduled_date})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      className="block text-[11px] font-medium mb-1"
                      style={{ color: 'var(--app-muted)' }}
                    >
                      Title (Optional)
                    </label>
                    <input
                      type="text"
                      value={item.photoTitle}
                      disabled={item.state === 'uploading' || item.state === 'done'}
                      onChange={(e) => updateItem(item.id, { photoTitle: e.target.value })}
                      placeholder="Cozy morning"
                      className="app-input w-full min-h-[44px] px-3 text-base sm:text-xs"
                    />
                  </div>

                  <div>
                    <label
                      className="block text-[11px] font-medium mb-1"
                      style={{ color: 'var(--app-muted)' }}
                    >
                      Message (Optional)
                    </label>
                    <input
                      type="text"
                      value={item.message}
                      disabled={item.state === 'uploading' || item.state === 'done'}
                      onChange={(e) => updateItem(item.id, { message: e.target.value })}
                      placeholder="We love you..."
                      className="app-input w-full min-h-[44px] px-3 text-base sm:text-xs"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 sm:pt-5">
                    {item.state === 'done' ? (
                      <span
                        className="inline-flex items-center gap-1.5 text-xs font-medium"
                        style={{ color: 'var(--app-success)' }}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Uploaded
                      </span>
                    ) : item.state === 'error' ? (
                      <span
                        className="inline-flex items-center gap-1.5 text-xs"
                        style={{ color: 'var(--app-error)' }}
                      >
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span className="truncate max-w-[160px]">{item.errorMessage}</span>
                      </span>
                    ) : item.state === 'uploading' ? (
                      <div className="flex-1">
                        <div
                          className="h-1.5 rounded-full overflow-hidden"
                          style={{ backgroundColor: 'var(--app-background)' }}
                        >
                          <div
                            className="h-full transition-all"
                            style={{
                              width: `${item.progress}%`,
                              backgroundColor: 'var(--app-primary)',
                            }}
                          />
                        </div>
                        <p className="text-[11px] mt-1 tabular-nums" style={{ color: 'var(--app-muted)' }}>
                          {item.progress}%
                        </p>
                      </div>
                    ) : (
                      <span className="text-xs" style={{ color: 'var(--app-muted)' }}>
                        {(item.file.size / 1024 / 1024).toFixed(1)} MB
                      </span>
                    )}

                    {item.state !== 'uploading' && (
                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        aria-label="Remove from upload queue"
                        className="min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center hover:text-rose-700"
                        style={{ color: 'var(--app-muted)' }}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
