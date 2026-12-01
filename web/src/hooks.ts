import { useEffect, useRef, useState } from 'react';
import { api, errorText, type Me, type Setup } from './api.ts';

// Runs fn now and then every ms while the page is open. The latest fn is always used.
export function usePoll(fn: () => Promise<void> | void, ms: number, deps: unknown[] = []): void {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        await latest.current();
      } finally {
        if (!stopped) timer = setTimeout(tick, document.hidden ? ms * 3 : ms);
      }
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, ...deps]);
}

let setupCache: Promise<Setup> | null = null;

export function useSetup(): Setup | null {
  const [setup, setSetup] = useState<Setup | null>(null);
  useEffect(() => {
    setupCache ??= api<Setup>('GET', '/setup').catch((e) => {
      setupCache = null;
      throw e;
    });
    setupCache.then(setSetup, () => {});
  }, []);
  return setup;
}

export type Loaded<T> = { data: T | null; error: string | null; reload: () => void };

export function useLoad<T>(path: string | null, deps: unknown[] = []): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setError(null);
    api<T>('GET', path).then(
      (d) => live && setData(d),
      (e) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, n, ...deps]);
  return { data, error, reload: () => setN((x) => x + 1) };
}

export function useMe(): Loaded<Me> {
  return useLoad<Me>('/me');
}
