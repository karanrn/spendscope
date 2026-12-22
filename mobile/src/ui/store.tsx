/**
 * App-wide state: the region preset, whether onboarding is done, and a data version that every
 * screen's queries depend on, bumped after each local change and each sync.
 */
import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { AUTO_SYNC_AFTER_MS } from '../config';
import { Preset, presetById } from '../core/presets';
import { getDb, getSetting, lastSuccessAt, listWorkbooks, setSetting } from '../db/db';
import { onSyncState, sync } from '../sync/engine';

interface Store {
  ready: boolean;
  onboarded: boolean;
  preset: Preset;
  version: number;
  syncing: boolean;
  syncError: string | null;
  changed: () => void;
  setPreset: (id: string) => Promise<void>;
  finishOnboarding: () => Promise<void>;
  resetOnboarding: () => Promise<void>;
  syncNow: (trigger?: string) => Promise<void>;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [onboarded, setOnboarded] = useState(false);
  const [preset, setPresetState] = useState(presetById('in'));
  const [version, setVersion] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      await getDb();
      setPresetState(presetById((await getSetting('region')) ?? 'in'));
      setOnboarded((await getSetting('onboarded')) === '1');
      setReady(true);
    })();
    return onSyncState((s) => {
      setSyncing(s.running);
      if (!s.running) {
        setSyncError(s.error ?? null);
        setVersion((v) => v + 1);
      }
    });
  }, []);

  const changed = useCallback(() => setVersion((v) => v + 1), []);
  const syncNow = useCallback(async (trigger = 'manual') => {
    try {
      await sync(trigger);
    } catch {
      // the error is shown from the sync state
    }
  }, []);

  const store: Store = {
    ready, onboarded, preset, version, syncing, syncError, changed, syncNow,
    setPreset: async (id) => {
      await setSetting('region', id);
      setPresetState(presetById(id));
    },
    finishOnboarding: async () => {
      await setSetting('onboarded', '1');
      setOnboarded(true);
    },
    resetOnboarding: async () => {
      await setSetting('onboarded', null);
      setOnboarded(false);
    },
  };
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside StoreProvider');
  return s;
}

/** Run an async query, again whenever local data changes or `deps` do. */
export function useData<T>(load: () => Promise<T>, deps: unknown[], initial: T): T {
  const { version } = useStore();
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    let live = true;
    load().then((v) => live && setValue(v));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);
  return value;
}

/** Sync when the app comes to the foreground and the last sync is stale. */
export function useAutoSync(): void {
  const { onboarded, syncNow } = useStore();
  const checking = useRef(false);
  useEffect(() => {
    if (!onboarded) return;
    const check = async () => {
      if (checking.current) return;
      checking.current = true;
      try {
        const last = await lastSuccessAt();
        const stale = !last || Date.now() - Date.parse(last) > AUTO_SYNC_AFTER_MS;
        if (stale && (await listWorkbooks()).length) await syncNow('open');
      } finally {
        checking.current = false;
      }
    };
    check();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => sub.remove();
  }, [onboarded, syncNow]);
}
