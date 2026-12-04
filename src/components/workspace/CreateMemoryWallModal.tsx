import React, { useState } from 'react';
import { Images, X } from 'lucide-react';
import type {
  AccessMode,
  MemoryWallLayout,
  MemoryWallRecord,
  ThemeId,
} from '../../types/calendar';
import { createMemoryWall } from '../../lib/api';
import { useToast } from '../ToastContext';
import { ThemeGalleryGrid } from '../admin/ThemeGalleryGrid';
import { useOverlayBack } from '../../lib/overlayHistory';

interface CreateMemoryWallModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (wall: MemoryWallRecord) => void;
}

export function CreateMemoryWallModal({
  open,
  onClose,
  onCreated,
}: CreateMemoryWallModalProps) {
  const { notify } = useToast();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [layoutStyle, setLayoutStyle] = useState<MemoryWallLayout>('masonry');
  const [accessMode, setAccessMode] = useState<AccessMode>('invite');
  const [selectedThemeId, setSelectedThemeId] = useState<ThemeId>('elegant-christmas');
  const [creating, setCreating] = useState(false);

  useOverlayBack('create-memory-wall-modal', open, onClose);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      notify('Please enter a title for your Memory Wall.', 'error');
      return;
    }

    setCreating(true);
    try {
      const res = await createMemoryWall({
        title: title.trim(),
        description: description.trim(),
        layout_style: layoutStyle,
        access_mode: accessMode,
        theme_id: selectedThemeId,
      });
      notify(`Created "${res.memoryWall.title}".`, 'success');
      setTitle('');
      setDescription('');
      setLayoutStyle('masonry');
      setAccessMode('invite');
      onCreated(res.memoryWall);
      onClose();
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="app-surface w-full max-w-3xl shadow-2xl overflow-hidden my-6 flex flex-col max-h-[90dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-6 py-5 border-b flex items-center justify-between gap-4 shrink-0"
          style={{ borderColor: 'var(--app-border)' }}
        >
          <div>
            <p className="text-xs font-medium" style={{ color: 'var(--app-primary)' }}>
              Personal Memory Wall
            </p>
            <h2
              className="mt-0.5 font-serif-display text-3xl font-medium"
              style={{ color: 'var(--app-text)' }}
            >
              Create New Memory Wall
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center"
            style={{ color: 'var(--app-muted)' }}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label
                htmlFor="mw-title"
                className="block text-xs font-medium mb-1.5"
                style={{ color: 'var(--app-text)' }}
              >
                Memory Wall Title *
              </label>
              <input
                id="mw-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Baby's First Year & Holiday Keepsakes"
                className="app-input w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="mw-description"
                className="block text-xs font-medium mb-1.5"
                style={{ color: 'var(--app-text)' }}
              >
                Description (Optional)
              </label>
              <textarea
                id="mw-description"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="A private place to collect special family photographs, milestones, and stories..."
                className="app-input w-full px-3.5 py-2.5 text-base sm:text-sm resize-y"
              />
            </div>

            <div>
              <label
                htmlFor="mw-layout"
                className="block text-xs font-medium mb-1.5"
                style={{ color: 'var(--app-text)' }}
              >
                Gallery Layout
              </label>
              <select
                id="mw-layout"
                value={layoutStyle}
                onChange={(e) => setLayoutStyle(e.target.value as MemoryWallLayout)}
                className="app-input w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm"
              >
                <option value="masonry">Masonry Collage</option>
                <option value="grid">Balanced Photo Grid</option>
                <option value="timeline">Chronological Timeline</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="mw-privacy"
                className="block text-xs font-medium mb-1.5"
                style={{ color: 'var(--app-text)' }}
              >
                Privacy Setting
              </label>
              <select
                id="mw-privacy"
                value={accessMode}
                onChange={(e) => setAccessMode(e.target.value as AccessMode)}
                className="app-input w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm"
              >
                <option value="invite">Private (Invite &amp; Collaborators Only)</option>
                <option value="public">Public Viewer Link</option>
              </select>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <h3 className="font-serif-display text-2xl" style={{ color: 'var(--app-text)' }}>
                Choose Initial Wall Theme
              </h3>
              <p className="text-xs" style={{ color: 'var(--app-muted)' }}>
                You can customize colors, typography, and desktop/mobile backgrounds at any time.
              </p>
            </div>
            <ThemeGalleryGrid
              selectedThemeId={selectedThemeId}
              onSelectTheme={setSelectedThemeId}
              compact
            />
          </div>

          <div
            className="pt-4 border-t flex items-center justify-end gap-3"
            style={{ borderColor: 'var(--app-border)' }}
          >
            <button
              type="button"
              onClick={onClose}
              className="app-btn-secondary min-h-[44px] px-4 py-2 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="app-btn-primary min-h-[44px] px-6 py-2.5 text-sm font-medium flex items-center gap-2 disabled:opacity-60"
            >
              <Images className="w-4 h-4" />
              <span>{creating ? 'Creating Memory Wall...' : 'Create Memory Wall'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
