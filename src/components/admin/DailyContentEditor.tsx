import React, { useRef, useState } from 'react';
import { ArrowLeft, Upload, Trash2, Check, Image as ImageIcon } from 'lucide-react';
import type { CalendarDayAdmin, DayStatus } from '../../types/calendar';
import {
  deleteAdminDayPhoto,
  resetAdminDay,
  updateAdminDay,
  uploadAdminDayPhoto,
} from '../../lib/api';
import { useToast } from '../ToastContext';

interface DailyContentEditorProps {
  calendarId: string;
  day: CalendarDayAdmin;
  onBack: () => void;
  onSaved: (updated: CalendarDayAdmin) => void;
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
const MAX_PHOTO_BYTES = 20 * 1024 * 1024;

function isSupportedImageFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime && ACCEPTED_TYPES.includes(mime)) return true;
  if ((!mime || mime === 'application/octet-stream') && ACCEPTED_EXTENSION_RE.test(file.name)) {
    return true;
  }
  return false;
}

export function DailyContentEditor({
  calendarId,
  day,
  onBack,
  onSaved,
}: DailyContentEditorProps) {
  const { notify, confirm } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [currentDay, setCurrentDay] = useState<CalendarDayAdmin>(day);
  const [scheduledDate, setScheduledDate] = useState(day.scheduled_date);
  const [photoTitle, setPhotoTitle] = useState(day.photo_title || '');
  const [message, setMessage] = useState(day.message || '');
  const [caption, setCaption] = useState(day.caption || '');
  const [status, setStatus] = useState<DayStatus>(day.status);

  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [saving, setSaving] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const handleFileSelected = (file: File | undefined) => {
    if (!file) return;
    if (!isSupportedImageFile(file)) {
      notify(
        'Please select a JPG, PNG, WEBP, AVIF, HEIC, HEIF, GIF, BMP, or TIFF photograph.',
        'error'
      );
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      notify('File size exceeds the 20 MB limit.', 'error');
      return;
    }
    if (localPreview) URL.revokeObjectURL(localPreview);
    setPendingFile(file);
    setLocalPreview(URL.createObjectURL(file));
  };

  const handleSave = async (targetStatus: DayStatus) => {
    setSaving(true);
    try {
      let latest = currentDay;

      if (pendingFile) {
        const uploadAttempt = async (allowDuplicate: boolean) =>
          uploadAdminDayPhoto(
            currentDay.day_number,
            pendingFile,
            {
              photo_title: photoTitle,
              message,
              caption,
              status: targetStatus,
              allowDuplicate,
            },
            (pct) => setUploadProgress(pct),
            calendarId
          );

        try {
          const res = await uploadAttempt(false);
          latest = res.day;
        } catch (err) {
          const typed = err as Error & { code?: string };
          if (typed.code === 'DUPLICATE_PHOTO') {
            const proceed = await confirm({
              title: 'Duplicate Photograph Detected',
              description: `${typed.message}. Would you still like to assign this photograph to Day ${currentDay.day_number}?`,
              confirmLabel: 'Use Anyway',
            });
            if (!proceed) {
              setSaving(false);
              setUploadProgress(0);
              return;
            }
            const res = await uploadAttempt(true);
            latest = res.day;
          } else {
            throw err;
          }
        }
        setPendingFile(null);
      }

      // Persist text/date/status fields
      const updatedRes = await updateAdminDay(
        currentDay.day_number,
        {
          photo_title: photoTitle,
          message,
          caption,
          scheduled_date: scheduledDate,
          status: targetStatus,
        },
        calendarId
      );
      latest = updatedRes.day;
      setCurrentDay(latest);
      setStatus(latest.status);
      setUploadProgress(0);
      if (localPreview) {
        URL.revokeObjectURL(localPreview);
        setLocalPreview(null);
      }
      onSaved(latest);
      notify(
        targetStatus === 'published'
          ? `Day ${latest.day_number} published.`
          : targetStatus === 'scheduled'
          ? `Day ${latest.day_number} scheduled for ${latest.scheduled_date}.`
          : `Day ${latest.day_number} saved.`,
        'success'
      );
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRemovePhoto = async () => {
    if (pendingFile) {
      setPendingFile(null);
      if (localPreview) URL.revokeObjectURL(localPreview);
      setLocalPreview(null);
      return;
    }
    if (!currentDay.storage_path) return;
    const ok = await confirm({
      title: `Remove Photo from Day ${currentDay.day_number}?`,
      description: 'This permanently deletes the uploaded image from storage. Your message text will remain.',
      confirmLabel: 'Delete Photo',
      destructive: true,
    });
    if (!ok) return;

    setSaving(true);
    try {
      const res = await deleteAdminDayPhoto(currentDay.day_number, calendarId);
      setCurrentDay(res.day);
      setStatus(res.day.status);
      onSaved(res.day);
      notify('Photograph deleted from storage.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAllContent = async () => {
    const ok = await confirm({
      title: `Clear All Content for Day ${currentDay.day_number}?`,
      description: 'This removes the photograph, title, caption, and message and resets this day to Empty.',
      confirmLabel: 'Reset Day',
      destructive: true,
    });
    if (!ok) return;

    setSaving(true);
    try {
      const res = await resetAdminDay(currentDay.day_number, calendarId);
      setCurrentDay(res.day);
      setPhotoTitle('');
      setMessage('');
      setCaption('');
      setStatus('empty');
      setPendingFile(null);
      if (localPreview) {
        URL.revokeObjectURL(localPreview);
        setLocalPreview(null);
      }
      onSaved(res.day);
      notify(`Day ${currentDay.day_number} reset to empty.`, 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const activePhotoSrc = localPreview || currentDay.photo_url || currentDay.thumbnail_url;

  return (
    <div className="space-y-6">
      <div
        className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b"
        style={{ borderColor: 'var(--app-border)' }}
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="app-btn-secondary min-h-[44px] px-3.5 text-sm font-medium flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <div>
            <h1
              className="font-serif-display text-3xl font-medium"
              style={{ color: 'var(--app-text)' }}
            >
              Day {String(currentDay.day_number).padStart(2, '0')} Editor
            </h1>
            <p className="text-xs capitalize" style={{ color: 'var(--app-muted)' }}>
              Current status: {status} · Scheduled for {scheduledDate}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleDeleteAllContent}
          className="min-h-[44px] px-4 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 transition-colors disabled:opacity-50"
          style={{
            borderColor: 'var(--app-error)',
            color: 'var(--app-error)',
            backgroundColor: 'var(--app-surface)',
          }}
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Delete Content</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Photo Upload & Preview */}
        <div className="lg:col-span-5 space-y-4">
          <div className="app-card p-5">
            <h2
              className="font-serif-display text-xl font-medium mb-3"
              style={{ color: 'var(--app-text)' }}
            >
              Daily Photograph
            </h2>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                handleFileSelected(e.dataTransfer.files?.[0]);
              }}
              className="relative aspect-[4/3] rounded-2xl overflow-hidden border-2 border-dashed transition-colors flex flex-col items-center justify-center"
              style={
                dragActive
                  ? {
                      borderColor: 'var(--app-primary)',
                      backgroundColor: 'var(--app-primary-soft)',
                    }
                  : {
                      borderColor: 'var(--app-border)',
                      backgroundColor: 'var(--app-background)',
                    }
              }
            >
              {activePhotoSrc ? (
                <img
                  src={activePhotoSrc}
                  alt={photoTitle || `Day ${currentDay.day_number} preview`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="p-6 text-center">
                  <ImageIcon
                    className="w-8 h-8 mx-auto mb-2"
                    style={{ color: 'var(--app-primary)' }}
                  />
                  <p className="text-sm font-medium" style={{ color: 'var(--app-text)' }}>
                    Drag &amp; drop baby photograph here
                  </p>
                  <p className="mt-1 text-xs" style={{ color: 'var(--app-muted)' }}>
                    JPG, PNG, WEBP, AVIF, HEIC, GIF, BMP, or TIFF up to 20 MB
                  </p>
                </div>
              )}
            </div>

            {saving && uploadProgress > 0 && (
              <div className="mt-3">
                <div className="flex justify-between text-xs mb-1" style={{ color: 'var(--app-muted)' }}>
                  <span>Optimizing &amp; uploading...</span>
                  <span className="tabular-nums">{uploadProgress}%</span>
                </div>
                <div
                  className="h-1.5 rounded-full overflow-hidden"
                  style={{ backgroundColor: 'var(--app-background)' }}
                >
                  <div
                    className="h-full transition-all duration-150"
                    style={{
                      width: `${uploadProgress}%`,
                      backgroundColor: 'var(--app-primary)',
                    }}
                  />
                </div>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/gif,image/bmp,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.gif,.bmp,.tif,.tiff"
              onChange={(e) => handleFileSelected(e.target.files?.[0])}
              className="hidden"
            />

            <div className="mt-4 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="app-btn-secondary flex-1 min-h-[44px] px-4 py-2 text-xs font-medium flex items-center justify-center gap-2"
              >
                <Upload className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
                <span>{activePhotoSrc ? 'Replace Photo' : 'Choose Photo'}</span>
              </button>

              {activePhotoSrc && (
                <button
                  type="button"
                  onClick={handleRemovePhoto}
                  disabled={saving}
                  className="min-h-[44px] px-4 py-2 rounded-xl border hover:border-rose-300 hover:text-rose-700 text-xs font-medium transition-colors"
                  style={{ borderColor: 'var(--app-border)', color: 'var(--app-muted)' }}
                >
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right: Copy, Schedule & Publication Actions */}
        <div className="lg:col-span-7 app-card p-5 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="editor-scheduled-date"
                className="block text-xs font-medium mb-1.5"
                style={{ color: 'var(--app-text)' }}
              >
                Scheduled Publication Date
              </label>
              <input
                id="editor-scheduled-date"
                type="date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="app-input w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="editor-status"
                className="block text-xs font-medium mb-1.5"
                style={{ color: 'var(--app-text)' }}
              >
                Publication Status
              </label>
              <select
                id="editor-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as DayStatus)}
                className="app-input w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm"
              >
                <option value="empty">Empty</option>
                <option value="draft">Draft</option>
                <option value="scheduled">Scheduled</option>
                <option value="published">Published</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="editor-photo-title"
              className="block text-xs font-medium mb-1.5"
              style={{ color: 'var(--app-text)' }}
            >
              Photo Title (Optional)
            </label>
            <input
              id="editor-photo-title"
              type="text"
              value={photoTitle}
              onChange={(e) => setPhotoTitle(e.target.value)}
              placeholder="First Morning by the Tree"
              className="app-input w-full min-h-[44px] px-4 py-2 text-base sm:text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="editor-message"
              className="block text-xs font-medium mb-1.5"
              style={{ color: 'var(--app-text)' }}
            >
              Personalized Daily Message
            </label>
            <textarea
              id="editor-message"
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Your little smile makes every day brighter. We love you more than words can say."
              className="app-input w-full px-4 py-3 text-base sm:text-sm leading-relaxed"
            />
          </div>

          <div>
            <label
              htmlFor="editor-caption"
              className="block text-xs font-medium mb-1.5"
              style={{ color: 'var(--app-text)' }}
            >
              Short Polaroid Caption (Optional)
            </label>
            <input
              id="editor-caption"
              type="text"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="3 months old · Cozy cashmere morning"
              className="app-input w-full min-h-[44px] px-4 py-2 text-base sm:text-sm"
            />
          </div>

          <div
            className="pt-4 border-t grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-3"
            style={{ borderColor: 'var(--app-border)' }}
          >
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave('draft')}
              className="app-btn-secondary min-h-[46px] px-5 py-2.5 text-sm font-medium disabled:opacity-50"
            >
              Save Draft
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave('scheduled')}
              className="min-h-[46px] px-5 py-2.5 rounded-xl border text-sm font-medium transition-colors disabled:opacity-50"
              style={{
                backgroundColor: 'var(--app-surface)',
                borderColor: 'var(--app-primary)',
                color: 'var(--app-primary)',
              }}
            >
              Schedule
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave('published')}
              className="app-btn-primary col-span-2 sm:col-span-1 min-h-[46px] px-6 py-2.5 text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Publish'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
