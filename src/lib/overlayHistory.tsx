import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';

interface OverlayStackEntry {
  id: string;
  token: string;
  onClose: () => void;
  prevFocus: HTMLElement | null;
  closedByPopstate: boolean;
  clearedForNav: boolean;
}

interface OverlayHistoryContextValue {
  registerOverlay: (id: string, onClose: () => void) => () => void;
  pushRouteHistory: (targetPath: string) => void;
  setRoutePopStateHandler: (handler: (() => void) | null) => void;
}

const OverlayHistoryContext = createContext<OverlayHistoryContextValue | null>(null);

let overlayTokenSeq = 0;

function readOverlayTokenFromState(state: unknown): string | null {
  if (state && typeof state === 'object' && '__lmTopOverlayToken' in state) {
    const val = (state as { __lmTopOverlayToken?: unknown }).__lmTopOverlayToken;
    return typeof val === 'string' ? val : null;
  }
  return null;
}

export function OverlayHistoryProvider({ children }: { children: React.ReactNode }) {
  const stackRef = useRef<OverlayStackEntry[]>([]);
  const suppressPopCountRef = useRef(0);
  const routePopHandlerRef = useRef<(() => void) | null>(null);
  const previousOverflowRef = useRef<string | null>(null);

  const syncBodyScrollLock = useCallback(() => {
    if (typeof document === 'undefined') return;
    const hasOpenOverlay = stackRef.current.length > 0;
    if (hasOpenOverlay && previousOverflowRef.current === null) {
      previousOverflowRef.current = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    } else if (!hasOpenOverlay && previousOverflowRef.current !== null) {
      document.body.style.overflow = previousOverflowRef.current;
      previousOverflowRef.current = null;
    }
  }, []);

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      if (suppressPopCountRef.current > 0) {
        suppressPopCountRef.current -= 1;
        return;
      }

      const top = stackRef.current[stackRef.current.length - 1];
      const stateToken = readOverlayTokenFromState(event.state);

      if (top && stateToken !== top.token) {
        // Priority 1: Close ONLY the topmost active overlay without navigating away
        stackRef.current.pop();
        top.closedByPopstate = true;
        syncBodyScrollLock();
        try {
          top.prevFocus?.focus?.();
        } catch {
          // ignore focus restore failures
        }
        top.onClose();
        return;
      }

      // Priority 2: No overlay popped — delegate to route history handler
      routePopHandlerRef.current?.();
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [syncBodyScrollLock]);

  const registerOverlay = useCallback(
    (id: string, onClose: () => void) => {
      const token = `ov-${++overlayTokenSeq}-${id}`;
      const prevFocus =
        typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;

      const entry: OverlayStackEntry = {
        id,
        token,
        onClose,
        prevFocus,
        closedByPopstate: false,
        clearedForNav: false,
      };

      stackRef.current.push(entry);
      syncBodyScrollLock();

      try {
        const baseState =
          window.history.state && typeof window.history.state === 'object'
            ? window.history.state
            : {};
        window.history.pushState({ ...baseState, __lmTopOverlayToken: token }, '');
      } catch {
        // ignore history push failures in restricted environments
      }

      return () => {
        const idx = stackRef.current.indexOf(entry);
        if (idx !== -1) {
          stackRef.current.splice(idx, 1);
        }
        syncBodyScrollLock();

        if (entry.closedByPopstate || entry.clearedForNav) {
          return;
        }

        try {
          entry.prevFocus?.focus?.();
        } catch {
          // ignore focus restore failures
        }

        const currentToken = readOverlayTokenFromState(window.history.state);
        if (currentToken === entry.token) {
          suppressPopCountRef.current += 1;
          window.history.back();
        }
      };
    },
    [syncBodyScrollLock]
  );

  const pushRouteHistory = useCallback(
    (targetPath: string) => {
      if (stackRef.current.length > 0) {
        for (const entry of stackRef.current) {
          entry.clearedForNav = true;
        }
        stackRef.current = [];
        syncBodyScrollLock();
        // Replace the ephemeral overlay history slot cleanly so Back from destination returns to previous page
        if (readOverlayTokenFromState(window.history.state)) {
          window.history.replaceState({}, '', targetPath);
          return;
        }
      }
      const currentFull = `${window.location.pathname}${window.location.search}`;
      if (currentFull !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
    },
    [syncBodyScrollLock]
  );

  const setRoutePopStateHandler = useCallback((handler: (() => void) | null) => {
    routePopHandlerRef.current = handler;
  }, []);

  return (
    <OverlayHistoryContext.Provider
      value={{ registerOverlay, pushRouteHistory, setRoutePopStateHandler }}
    >
      {children}
    </OverlayHistoryContext.Provider>
  );
}

export function useOverlayBack(id: string, isOpen: boolean, onClose: () => void): void {
  const ctx = useContext(OverlayHistoryContext);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || !ctx) return;
    return ctx.registerOverlay(id, () => onCloseRef.current());
  }, [ctx, id, isOpen]);
}

export function useOverlayHistoryNavigation() {
  const ctx = useContext(OverlayHistoryContext);
  if (!ctx) {
    return {
      pushRouteHistory: (targetPath: string) => {
        const currentFull = `${window.location.pathname}${window.location.search}`;
        if (currentFull !== targetPath) {
          window.history.pushState({}, '', targetPath);
        }
      },
      setRoutePopStateHandler: (_handler: (() => void) | null) => {},
    };
  }
  return {
    pushRouteHistory: ctx.pushRouteHistory,
    setRoutePopStateHandler: ctx.setRoutePopStateHandler,
  };
}
