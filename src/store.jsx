import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from './ui.jsx';
import { fetchAll, removeTournament, saveTournament } from './api.js';
import {
  LS_KEY, getFileState, initFile, newest, persistAll, readIdb, readLinkedFile, readLocal, snapshotNow,
} from './persist.js';

// The shared copy of every tournament lives on the server (the Vercel deployment's storage).
// This device keeps a local copy too (several browser-side layers, see persist.js), so the app
// works offline and changes made without a connection are sent as soon as it returns.
const ROLE_KEY = (id) => `crick-tracker:role:${id}`;
const SYNC_KEY = 'crick-tracker:sync';
const EMPTY = { tournaments: [] };
const POLL_MS = 15000;
const PUSH_DELAY_MS = 1200;

const loadSync = () => {
  try {
    const s = JSON.parse(localStorage.getItem(SYNC_KEY));
    return { dirty: s?.dirty ?? [], deletes: s?.deletes ?? {}, seen: s?.seen ?? [] };
  } catch {
    return { dirty: [], deletes: {}, seen: [] };
  }
};

/**
 * Combines the server's tournaments with this device's:
 *  - a tournament with unsent local changes keeps the local version (it is sent next);
 *  - otherwise the more recently updated version wins;
 *  - one the server doesn't have is removed here if it was deleted there, or sent if it is new here.
 */
function mergeServer(local, remote, s) {
  const rm = new Map(remote.map((t) => [t.id, t]));
  const out = [];
  const removed = [];
  const toSend = [];
  let changed = false;
  for (const lt of local) {
    const rt = rm.get(lt.id);
    if (!rt) {
      const wasOnServer = s.seen.includes(lt.id);
      if (wasOnServer && !s.dirty.includes(lt.id) && remote.length > 0) {
        removed.push(lt); // deleted on the server by an organizer
        changed = true;
      } else {
        out.push(lt);
        if (lt.passHash && !s.dirty.includes(lt.id)) toSend.push(lt.id);
      }
      continue;
    }
    rm.delete(lt.id);
    if (s.dirty.includes(lt.id)) out.push(lt);
    else if ((rt.updatedAt || 0) > (lt.updatedAt || 0)) {
      out.push({ ...rt, passHash: lt.passHash }); // the server never sends the passkey hash; keep ours
      changed = true;
    } else out.push(lt);
  }
  for (const rt of rm.values()) {
    if (s.deletes[rt.id]) continue; // this device is deleting it right now
    out.push(rt);
    changed = true;
  }
  return { tournaments: out, changed, removed, toSend };
}

const Ctx = createContext(null);

export function StoreProvider({ children }) {
  const [data, setData] = useState(() => readLocal() || EMPTY);
  const [ready, setReady] = useState(false);
  const [savedAt, setSavedAt] = useState(() => readLocal()?.savedAt ?? null);
  const [sync, setSync] = useState({ busy: false, last: null, error: '', pending: 0 });
  const fromOtherTab = useRef(false);
  const latestData = useRef(data);
  latestData.current = data;
  const syncRef = useRef(loadSync());
  const remoteInfo = useRef(null); // {max,count} of the last full download

  const saveSync = () => {
    localStorage.setItem(SYNC_KEY, JSON.stringify(syncRef.current));
    setSync((x) => ({ ...x, pending: syncRef.current.dirty.length + Object.keys(syncRef.current.deletes).length }));
  };
  const markDirty = (ids) => {
    const s = syncRef.current;
    for (const id of ids) if (!s.dirty.includes(id)) s.dirty.push(id);
    saveSync();
  };

  /* ---------- startup: reconcile the local copies ---------- */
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
      setSync((x) => ({ ...x, pending: syncRef.current.dirty.length + Object.keys(syncRef.current.deletes).length }));
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Save every change to all local layers.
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

  /* ---------- sending changes to the server ---------- */
  const flushing = useRef(false);
  const again = useRef(false);
  const timer = useRef(null);
  const flushRef = useRef(null);

  const patchLocal = useCallback((id, fn) => {
    // local-only change: does not touch updatedAt and is not sent to the server
    setData((d) => ({ tournaments: d.tournaments.map((t) => (t.id === id ? fn({ ...t }) : t)) }));
  }, []);

  const revokeKey = useCallback(
    (id) => {
      patchLocal(id, (t) => {
        delete t.passHash;
        return t;
      });
      localStorage.removeItem(ROLE_KEY(id));
    },
    [patchLocal],
  );

  function scheduleFlush(ms = PUSH_DELAY_MS) {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flushRef.current(), ms);
  }

  flushRef.current = async () => {
    if (flushing.current) {
      again.current = true;
      return;
    }
    flushing.current = true;
    const s = syncRef.current;
    try {
      for (const [id, key] of Object.entries({ ...s.deletes })) {
        await removeTournament(id, key); // a wrong key means someone changed the passkey; drop it either way
        delete s.deletes[id];
        s.seen = s.seen.filter((x) => x !== id);
        saveSync();
      }
      for (const id of [...s.dirty]) {
        const t = latestData.current.tournaments.find((x) => x.id === id);
        if (!t?.passHash) {
          s.dirty = s.dirty.filter((x) => x !== id);
          saveSync();
          continue;
        }
        const sentAt = t.updatedAt;
        const r = await saveTournament(t, t.passHash);
        if (r.ok) {
          const now = latestData.current.tournaments.find((x) => x.id === id);
          if (now && now.updatedAt === sentAt) s.dirty = s.dirty.filter((x) => x !== id);
          if (!s.seen.includes(id)) s.seen.push(id);
        } else if (r.stale) {
          s.dirty = s.dirty.filter((x) => x !== id);
          setData((d) => ({ tournaments: d.tournaments.map((x) => (x.id === id ? { ...r.tournament, passHash: x.passHash } : x)) }));
          toast(`"${t.name}" was updated on another device. Showing the newer version.`);
        } else if (r.unauthorized) {
          s.dirty = s.dirty.filter((x) => x !== id);
          revokeKey(id);
          toast(`The organizer passkey for "${t.name}" was changed. Sign in again with the new one.`);
        }
        saveSync();
      }
      remoteInfo.current = null; // our own change: next poll downloads everything
      setSync((x) => ({ ...x, error: '', last: Date.now() }));
    } catch (e) {
      setSync((x) => ({ ...x, error: e instanceof TypeError ? 'Offline – changes will be sent when you are back online' : e.message }));
    } finally {
      flushing.current = false;
      if (again.current) {
        again.current = false;
        scheduleFlush();
      }
    }
  };

  /* ---------- getting changes from the server ---------- */
  const pullBusy = useRef(false);
  const pull = useCallback(async () => {
    if (pullBusy.current) return false;
    pullBusy.current = true;
    setSync((x) => ({ ...x, busy: true }));
    try {
      const r = await fetchAll(remoteInfo.current);
      if (!r.unchanged) {
        const s = syncRef.current;
        const m = mergeServer(latestData.current.tournaments, r.tournaments, s);
        s.seen = [...new Set([...r.tournaments.map((t) => t.id), ...s.seen.filter((id) => !m.removed.some((t) => t.id === id))])];
        if (m.removed.length) await snapshotNow(latestData.current, 'Before removing deleted tournaments').catch(() => {});
        if (m.toSend.length) {
          s.dirty.push(...m.toSend.filter((id) => !s.dirty.includes(id)));
          scheduleFlush(300);
        }
        saveSync();
        if (m.changed) {
          latestData.current = { tournaments: m.tournaments };
          setData(latestData.current);
        }
        remoteInfo.current = { max: r.max, count: r.count };
      }
      setSync((x) => ({ ...x, busy: false, last: Date.now(), error: '' }));
      return true;
    } catch (e) {
      setSync((x) => ({ ...x, busy: false, error: e instanceof TypeError ? 'Offline – showing saved data' : e.message }));
      return false;
    } finally {
      pullBusy.current = false;
    }
  }, []);

  // Fetch on open, when the app returns to the foreground, when back online, and every few seconds.
  useEffect(() => {
    if (!ready) return undefined;
    const run = () => {
      if (document.visibilityState !== 'visible') return;
      if (syncRef.current.dirty.length || Object.keys(syncRef.current.deletes).length) flushRef.current();
      pull();
    };
    run();
    const id = setInterval(run, POLL_MS);
    document.addEventListener('visibilitychange', run);
    window.addEventListener('online', run);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('online', run);
    };
  }, [ready, pull]);

  // Keep several open tabs of the app on this device in sync.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === SYNC_KEY) syncRef.current = loadSync();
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

  /* ---------- actions ---------- */
  const createTournament = useCallback((t) => {
    setData((d) => ({ tournaments: [...d.tournaments, t] }));
    markDirty([t.id]);
    scheduleFlush(300);
  }, []);

  // mutator receives a copy of the tournament and may change it in place.
  const updateTournament = useCallback((id, mutator) => {
    setData((d) => {
      const copy = structuredClone(d);
      const t = copy.tournaments.find((x) => x.id === id);
      if (!t) return d;
      mutator(t);
      t.updatedAt = Date.now();
      return { tournaments: copy.tournaments };
    });
    markDirty([id]);
    scheduleFlush();
  }, []);

  const deleteTournament = useCallback((id) => {
    const t = latestData.current.tournaments.find((x) => x.id === id);
    snapshotNow(latestData.current, 'Before deleting a tournament').catch(() => {});
    const s = syncRef.current;
    s.dirty = s.dirty.filter((x) => x !== id);
    if (t?.passHash) s.deletes[id] = t.passHash;
    setData((d) => ({ tournaments: d.tournaments.filter((x) => x.id !== id) }));
    saveSync();
    scheduleFlush(300);
  }, []);

  /** Adds tournaments from a file, replacing any with the same id, and shares them. Snapshots first. */
  const mergeTournaments = useCallback(async (list) => {
    await snapshotNow(latestData.current, 'Before import').catch(() => {});
    const now = Date.now();
    const incoming = list.map((t) => ({ ...t, updatedAt: now })); // newer than the server's copy, so it wins
    setData((d) => {
      const ids = new Set(incoming.map((t) => t.id));
      return { tournaments: [...d.tournaments.filter((x) => !ids.has(x.id)), ...incoming] };
    });
    markDirty(incoming.filter((t) => t.passHash).map((t) => t.id));
    scheduleFlush(300);
  }, []);

  /** Replaces everything on this device (restoring). Snapshots first. */
  const replaceAll = useCallback(async (tournaments) => {
    await snapshotNow(latestData.current, 'Before restore').catch(() => {});
    const now = Date.now();
    const incoming = tournaments.map((t) => ({ ...t, updatedAt: now }));
    setData({ tournaments: incoming });
    markDirty(incoming.filter((t) => t.passHash).map((t) => t.id));
    scheduleFlush(300);
  }, []);

  const importTournament = useCallback((t) => mergeTournaments([t]), [mergeTournaments]);

  const value = useMemo(
    () => ({
      data, ready, savedAt, sync, pull, patchLocal,
      createTournament, updateTournament, deleteTournament, importTournament, mergeTournaments, replaceAll,
    }),
    [data, ready, savedAt, sync, pull, patchLocal, createTournament, updateTournament, deleteTournament, importTournament, mergeTournaments, replaceAll],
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

/* Role per tournament on this device. A device is an organizer for a tournament when it holds the
   tournament's passkey hash (kept only on organizer devices) and signed in with it. */
export function getRole(t) {
  const v = localStorage.getItem(ROLE_KEY(t.id));
  if (v === 'player') return 'player';
  if (v && t.passHash && v === `org:${t.passHash}`) return 'organizer';
  return null;
}
export function setRole(t, role) {
  if (!role) localStorage.removeItem(ROLE_KEY(t.id));
  else localStorage.setItem(ROLE_KEY(t.id), role === 'organizer' ? `org:${t.passHash}` : 'player');
}
