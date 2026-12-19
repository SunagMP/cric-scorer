import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from './ui.jsx';
import { getTeam, matchInfo } from './cricket.js';
import { getGithub, markSynced, mergeRemote, pullRemote, pushBackup, setSeenIds, tournamentsSig } from './github.js';
import {
  LS_KEY, getFileState, initFile, newest, persistAll, readIdb, readLinkedFile, readLocal, snapshotNow,
} from './persist.js';

// No backend, no database: data is kept in several browser-side layers (see persist.js).
const ROLE_KEY = (id) => `crick-tracker:role:${id}`;
const EMPTY = { tournaments: [] };

/** Keys of all matches that have finished (completed or abandoned), with a short description. */
function concludedMatches(data) {
  const out = new Map();
  for (const t of data.tournaments) {
    for (const m of t.matches) {
      const info = matchInfo(t, m);
      if (info.state === 'completed' || info.state === 'abandoned') {
        const vs = `${getTeam(t, m.teamA)?.tag ?? '?'} vs ${getTeam(t, m.teamB)?.tag ?? '?'}`;
        out.set(`${t.id}:${m.id}`, `${t.name} – Match ${m.number} (${vs}): ${info.result}`);
      }
    }
  }
  return out;
}

const Ctx = createContext(null);

export function StoreProvider({ children }) {
  const [data, setData] = useState(() => readLocal() || EMPTY);
  const [ready, setReady] = useState(false);
  const [savedAt, setSavedAt] = useState(() => readLocal()?.savedAt ?? null);
  const fromOtherTab = useRef(false);

  // On startup, reconcile localStorage with IndexedDB (newest wins). If both are empty
  // but an auto-save file is linked and readable, restore from it.
  useEffect(() => {
    let alive = true;
    (async () => {
      const [idbCopy] = await Promise.all([readIdb(), initFile()]);
      let best = newest(readLocal(), idbCopy);
      if (!best?.tournaments.length && getFileState().permission === 'granted') {
        try {
          const fromFile = await readLinkedFile();
          if (fromFile?.tournaments.length) {
            best = { tournaments: fromFile.tournaments };
            toast('Browser storage was empty – restored from your backup file');
          }
        } catch {
          /* file moved or unreadable */
        }
      }
      if (!alive) return;
      if (best) setData(best);
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Save every change to all layers (only after startup reconciliation, so an
  // older copy never overwrites a newer one).
  useEffect(() => {
    if (!ready) return;
    if (fromOtherTab.current) {
      fromOtherTab.current = false;
      return;
    }
    persistAll(data).then((r) => {
      if (!r.lsOk && !r.idbOk) toast('Could not save – browser storage is full or blocked. Download a backup!');
      else setSavedAt(r.savedAt);
    });
  }, [data, ready]);

  /* ---------- sharing through the GitHub repo ---------- */
  const concludedRef = useRef(null);
  const latestData = useRef(data);
  latestData.current = data;
  const [sync, setSync] = useState({ busy: false, last: null, error: '' });
  const pullBusy = useRef(false);

  /** Merges remote data into local state. Returns the resulting data. */
  const applyRemote = useCallback((remote) => {
    const res = mergeRemote(latestData.current, remote);
    setSeenIds(remote.tournaments.map((t) => t.id));
    if (res.changed) {
      concludedRef.current = null; // matches that finished elsewhere must not trigger a push from here
      latestData.current = res.data;
      setData(res.data);
    }
    return res.data;
  }, []);

  /** Downloads the shared data and merges it in. Works for everyone, no token needed. */
  const pull = useCallback(async () => {
    if (pullBusy.current) return false;
    pullBusy.current = true;
    setSync((x) => ({ ...x, busy: true }));
    try {
      const remote = await pullRemote();
      if (remote) applyRemote(remote);
      setSync({ busy: false, last: Date.now(), error: '' });
      return true;
    } catch (e) {
      setSync((x) => ({ busy: false, last: x.last, error: e instanceof TypeError ? 'Offline – showing saved data' : e.message }));
      return false;
    } finally {
      pullBusy.current = false;
    }
  }, [applyRemote]);

  /** Pulls what others changed, then pushes this device's data (skipped if nothing differs). */
  const pushShared = useCallback(
    async (message) => {
      if (!getGithub().configured) return { skipped: 'not configured' };
      let remote = null;
      try {
        remote = await pullRemote();
      } catch {
        /* push anyway; the next pull will reconcile */
      }
      const merged = remote ? applyRemote(remote) : latestData.current;
      if (remote && tournamentsSig(remote.tournaments) === tournamentsSig(merged.tournaments)) {
        const gh = getGithub();
        if (gh.pending) markSynced(); // nothing differs, so whatever was waiting has been delivered
        return { skipped: 'unchanged' };
      }
      const r = await pushBackup(merged, message);
      if (r.ok) setSeenIds(merged.tournaments.map((t) => t.id));
      return r;
    },
    [applyRemote],
  );

  // On open, when the app comes back to the foreground, when online, and every 20 s: fetch shared data.
  useEffect(() => {
    if (!ready) return undefined;
    pull();
    const tick = () => document.visibilityState === 'visible' && pull();
    const id = setInterval(tick, 20000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('online', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('online', tick);
    };
  }, [ready, pull]);

  // When a match concludes, push right away with the result as the commit message.
  useEffect(() => {
    if (!ready) return;
    const now = concludedMatches(data);
    const before = concludedRef.current;
    concludedRef.current = now;
    if (!before) return; // first run after loading or after a remote update: just record the baseline
    const fresh = [...now.keys()].filter((k) => !before.has(k));
    const gh = getGithub();
    if (!fresh.length || !gh.configured || !gh.autoPush) return;
    const message = fresh.length === 1 ? now.get(fresh[0]) : `${fresh.length} matches concluded`;
    pushShared(message).then((r) => {
      if (r.ok) toast('Match result shared via GitHub');
      else if (r.error) toast(`GitHub backup failed: ${r.error}`);
    });
  }, [data, ready, pushShared]);

  // Live updates: while data is changing (e.g. scoring), push at most once every 20 s so viewers follow along.
  const liveTimer = useRef(null);
  useEffect(() => {
    if (!ready || liveTimer.current) return;
    const gh = getGithub();
    if (!gh.configured || !gh.autoPush || !gh.live) return;
    liveTimer.current = setTimeout(() => {
      liveTimer.current = null;
      pushShared('Live update');
    }, 20000);
  }, [data, ready, pushShared]);

  // Retry a push that failed earlier (e.g. no internet) on startup and when back online.
  useEffect(() => {
    if (!ready) return undefined;
    const retry = () => {
      const gh = getGithub();
      if (gh.configured && gh.pending && !gh.busy) pushShared('Retry: update Crick Tracker backup');
    };
    retry();
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [ready, pushShared]);

  // Keep several open tabs of the app in sync.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== LS_KEY) return;
      const d = readLocal();
      if (!d) return;
      fromOtherTab.current = true;
      setData(d);
      setSavedAt(d.savedAt ?? null);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const createTournament = useCallback((t) => {
    setData((d) => ({ tournaments: [...d.tournaments, t] }));
  }, []);

  // mutator receives a deep copy of the tournament and may change it in place.
  const updateTournament = useCallback((id, mutator) => {
    setData((d) => {
      const copy = structuredClone(d);
      const t = copy.tournaments.find((x) => x.id === id);
      if (!t) return d;
      mutator(t);
      t.updatedAt = Date.now();
      return { tournaments: copy.tournaments };
    });
  }, []);

  const deleteTournament = useCallback(
    (id) => {
      snapshotNow(data, 'Before deleting a tournament').catch(() => {});
      setData((d) => ({ tournaments: d.tournaments.filter((x) => x.id !== id) }));
    },
    [data],
  );

  /** Adds tournaments, replacing any with the same id. Snapshots first. */
  const mergeTournaments = useCallback(
    async (list) => {
      await snapshotNow(data, 'Before import').catch(() => {});
      setData((d) => {
        const ids = new Set(list.map((t) => t.id));
        return { tournaments: [...d.tournaments.filter((x) => !ids.has(x.id)), ...list] };
      });
    },
    [data],
  );

  /** Replaces everything (used for restoring). Snapshots first. */
  const replaceAll = useCallback(
    async (tournaments) => {
      await snapshotNow(data, 'Before restore').catch(() => {});
      setData({ tournaments });
    },
    [data],
  );

  const importTournament = useCallback((t) => mergeTournaments([t]), [mergeTournaments]);

  const value = useMemo(
    () => ({
      data, ready, savedAt, sync, pull, pushShared,
      createTournament, updateTournament, deleteTournament, importTournament, mergeTournaments, replaceAll,
    }),
    [data, ready, savedAt, sync, pull, pushShared, createTournament, updateTournament, deleteTournament, importTournament, mergeTournaments, replaceAll],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useStore = () => useContext(Ctx);

export function useTournament(id) {
  const { data, updateTournament } = useStore();
  const t = data.tournaments.find((x) => x.id === id) ?? null;
  const update = useCallback((mutator) => updateTournament(id, mutator), [id, updateTournament]);
  return [t, update];
}

/* Role per tournament on this device. Organizer access is tied to the current passkey,
   so changing the passkey signs everyone else out. */
export function getRole(t) {
  const v = localStorage.getItem(ROLE_KEY(t.id));
  if (v === 'player') return 'player';
  if (v && v === `org:${t.passHash}`) return 'organizer';
  return null;
}
export function setRole(t, role) {
  if (!role) localStorage.removeItem(ROLE_KEY(t.id));
  else localStorage.setItem(ROLE_KEY(t.id), role === 'organizer' ? `org:${t.passHash}` : 'player');
}
