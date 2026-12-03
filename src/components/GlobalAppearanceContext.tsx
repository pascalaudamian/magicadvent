import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Eye, Check, X } from 'lucide-react';
import type {
  GlobalAppearanceConfig,
  GlobalAppearanceHistoryRecord,
  GlobalThemeId,
} from '../types/calendar';
import {
  buildDefaultGlobalAppearance,
  buildGlobalCssVariables,
  getGlobalThemeDefinition,
  mergeGlobalAppearance,
} from '../lib/globalThemes';
import {
  applyGlobalAppearanceTheme,
  fetchAdminGlobalAppearance,
  fetchGlobalAppearance,
  resetGlobalAppearance,
  restorePreviousGlobalAppearance,
  updateAdminGlobalAppearance,
} from '../lib/api';
import { useToast } from './ToastContext';

const CACHE_KEY = 'lm_global_appearance_cache_v1';
const CONFIG_CACHE_KEY = 'lm_global_appearance_config_v1';

interface GlobalAppearanceContextValue {
  savedAppearance: GlobalAppearanceConfig;
  effectiveAppearance: GlobalAppearanceConfig;
  previewAppearance: GlobalAppearanceConfig | null;
  history: GlobalAppearanceHistoryRecord[];
  hasPrevious: boolean;
  loading: boolean;
  saving: boolean;
  refreshAppearance: () => Promise<void>;
  refreshAdminAppearance: () => Promise<void>;
  startPreview: (config: GlobalAppearanceConfig) => void;
  exitPreview: () => void;
  applyTheme: (themeId: GlobalThemeId, skipConfirm?: boolean) => Promise<boolean>;
  saveCustomAppearance: (
    payload: Partial<GlobalAppearanceConfig>
  ) => Promise<GlobalAppearanceConfig>;
  restorePrevious: () => Promise<void>;
  resetAppearance: (scope: 'theme' | 'all', themeId?: GlobalThemeId) => Promise<void>;
}

const GlobalAppearanceContext = createContext<GlobalAppearanceContextValue | null>(null);

function applyCssVarsToDocument(config: GlobalAppearanceConfig) {
  const vars = buildGlobalCssVariables(config);
  const root = document.documentElement;
  for (const [key, value] of Object.entries(vars)) {
    root.style.setProperty(key, value);
  }
}

function writeCache(config: GlobalAppearanceConfig) {
  try {
    const vars = buildGlobalCssVariables(config);
    localStorage.setItem(CACHE_KEY, JSON.stringify(vars));
    localStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

function readInitialCachedConfig(): GlobalAppearanceConfig {
  try {
    const raw = localStorage.getItem(CONFIG_CACHE_KEY);
    if (!raw) return buildDefaultGlobalAppearance('ruby-christmas');
    const parsed = JSON.parse(raw) as Partial<GlobalAppearanceConfig>;
    return mergeGlobalAppearance(parsed);
  } catch {
    return buildDefaultGlobalAppearance('ruby-christmas');
  }
}

export function GlobalAppearanceProvider({ children }: { children: React.ReactNode }) {
  const { notify, confirm } = useToast();
  const [savedAppearance, setSavedAppearance] = useState<GlobalAppearanceConfig>(() =>
    readInitialCachedConfig()
  );
  const [previewAppearance, setPreviewAppearance] = useState<GlobalAppearanceConfig | null>(null);
  const [history, setHistory] = useState<GlobalAppearanceHistoryRecord[]>([]);
  const [hasPrevious, setHasPrevious] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const effectiveAppearance = useMemo(
    () => previewAppearance || savedAppearance,
    [previewAppearance, savedAppearance]
  );

  useEffect(() => {
    applyCssVarsToDocument(effectiveAppearance);
  }, [effectiveAppearance]);

  const refreshAppearance = useCallback(async () => {
    try {
      const res = await fetchGlobalAppearance();
      const merged = mergeGlobalAppearance(res.appearance);
      setSavedAppearance(merged);
      setHasPrevious(Boolean(res.hasPrevious));
      writeCache(merged);
    } catch {
      // keep fallback tokens
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshAdminAppearance = useCallback(async () => {
    try {
      const res = await fetchAdminGlobalAppearance();
      const merged = mergeGlobalAppearance(res.appearance);
      setSavedAppearance(merged);
      setHistory(res.history || []);
      setHasPrevious(Boolean(res.hasPrevious));
      writeCache(merged);
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  }, [notify]);

  useEffect(() => {
    void refreshAppearance();
  }, [refreshAppearance]);

  const startPreview = useCallback((config: GlobalAppearanceConfig) => {
    setPreviewAppearance(mergeGlobalAppearance(config));
  }, []);

  const exitPreview = useCallback(() => {
    setPreviewAppearance(null);
  }, []);

  const applyTheme = useCallback(
    async (themeId: GlobalThemeId, skipConfirm = false): Promise<boolean> => {
      const themeDef = getGlobalThemeDefinition(themeId);
      if (!skipConfirm) {
        const ok = await confirm({
          title: `Apply "${themeDef.name}" Globally?`,
          description:
            'This updates the platform-wide brand colors, typography, and interface styling across the dashboard, navigation, authentication pages, and studio dialogs. Individual Advent Calendars will retain their own chosen designs.',
          confirmLabel: `Apply ${themeDef.name}`,
        });
        if (!ok) return false;
      }

      setSaving(true);
      try {
        const res = await applyGlobalAppearanceTheme(themeId);
        const merged = mergeGlobalAppearance(res.appearance);
        setSavedAppearance(merged);
        setHistory(res.history || []);
        setHasPrevious(Boolean(res.hasPrevious));
        setPreviewAppearance(null);
        writeCache(merged);
        notify(`Global theme switched to ${themeDef.name}.`, 'success');
        return true;
      } catch (err) {
        notify((err as Error).message, 'error');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [confirm, notify]
  );

  const saveCustomAppearance = useCallback(
    async (payload: Partial<GlobalAppearanceConfig>): Promise<GlobalAppearanceConfig> => {
      setSaving(true);
      try {
        const res = await updateAdminGlobalAppearance(payload);
        const merged = mergeGlobalAppearance(res.appearance);
        setSavedAppearance(merged);
        setHistory(res.history || []);
        setHasPrevious(Boolean(res.hasPrevious));
        setPreviewAppearance(null);
        writeCache(merged);
        notify('Global appearance settings saved.', 'success');
        return merged;
      } finally {
        setSaving(false);
      }
    },
    [notify]
  );

  const restorePrevious = useCallback(async () => {
    const ok = await confirm({
      title: 'Restore Previous Global Theme?',
      description:
        'Revert global colors, typography, and interface styling back to the previous saved configuration.',
      confirmLabel: 'Restore Previous',
    });
    if (!ok) return;

    setSaving(true);
    try {
      const res = await restorePreviousGlobalAppearance();
      const merged = mergeGlobalAppearance(res.appearance);
      setSavedAppearance(merged);
      setHistory(res.history || []);
      setHasPrevious(Boolean(res.hasPrevious));
      setPreviewAppearance(null);
      writeCache(merged);
      notify('Restored previous global theme.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  }, [confirm, notify]);

  const resetAppearance = useCallback(
    async (scope: 'theme' | 'all', themeId?: GlobalThemeId) => {
      const ok = await confirm({
        title:
          scope === 'all'
            ? 'Reset to Default Ruby Christmas Theme?'
            : 'Reset Current Theme Customizations?',
        description:
          scope === 'all'
            ? 'All global colors, fonts, and interface styles will be restored to Ruby Christmas defaults. Individual calendar designs will not change.'
            : 'All custom color, font, and interface overrides for the active global theme will be reset to its built-in defaults.',
        confirmLabel: 'Reset Theme',
        destructive: true,
      });
      if (!ok) return;

      setSaving(true);
      try {
        const res = await resetGlobalAppearance(scope, themeId);
        const merged = mergeGlobalAppearance(res.appearance);
        setSavedAppearance(merged);
        setHistory(res.history || []);
        setHasPrevious(Boolean(res.hasPrevious));
        setPreviewAppearance(null);
        writeCache(merged);
        notify('Global appearance reset to defaults.', 'success');
      } catch (err) {
        notify((err as Error).message, 'error');
      } finally {
        setSaving(false);
      }
    },
    [confirm, notify]
  );

  const previewDef = previewAppearance
    ? getGlobalThemeDefinition(previewAppearance.active_theme_id)
    : null;

  return (
    <GlobalAppearanceContext.Provider
      value={{
        savedAppearance,
        effectiveAppearance,
        previewAppearance,
        history,
        hasPrevious,
        loading,
        saving,
        refreshAppearance,
        refreshAdminAppearance,
        startPreview,
        exitPreview,
        applyTheme,
        saveCustomAppearance,
        restorePrevious,
        resetAppearance,
      }}
    >
      {children}

      {/* Non-intrusive Live Theme Preview Floating Bar */}
      {previewAppearance && previewDef && (
        <div
          role="region"
          aria-label="Global theme preview controls"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[65] w-[calc(100%-2rem)] max-w-2xl rounded-2xl border px-4 py-3 shadow-2xl flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--app-text)',
            color: '#FFFFFF',
            borderColor: 'var(--app-highlight)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--app-primary)',
                color: 'var(--app-primary-fg)',
              }}
            >
              <Eye className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-medium truncate">
                Previewing Global Theme: {previewDef.name}
              </p>
              <p className="text-[11px] opacity-80 truncate">
                Draft preview active in your browser only — not saved yet.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={exitPreview}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/12 hover:bg-white/20 text-xs font-medium text-white flex items-center gap-1.5 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span>Exit Preview</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                await saveCustomAppearance({
                  active_theme_id: previewAppearance.active_theme_id,
                  custom_color_tokens: previewAppearance.custom_color_tokens,
                  typography_settings: previewAppearance.typography_settings,
                  interface_settings: previewAppearance.interface_settings,
                }).catch((err) => notify((err as Error).message, 'error'));
              }}
              className="min-h-[38px] px-4 py-1.5 text-xs font-medium flex items-center gap-1.5 transition-colors"
              style={{
                backgroundColor: 'var(--app-highlight)',
                color: '#1B1714',
                borderRadius: 'var(--app-btn-radius)',
              }}
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? 'Applying...' : 'Apply & Save'}</span>
            </button>
          </div>
        </div>
      )}
    </GlobalAppearanceContext.Provider>
  );
}

export function useGlobalAppearance(): GlobalAppearanceContextValue {
  const ctx = useContext(GlobalAppearanceContext);
  if (!ctx) {
    throw new Error('useGlobalAppearance must be used within GlobalAppearanceProvider');
  }
  return ctx;
}
