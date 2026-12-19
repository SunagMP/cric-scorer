// Layered, backend-free persistence for tournament data.
//
//  1. localStorage            – fast synchronous copy, read on startup
//  2. IndexedDB               – second independent copy; the newer of the two wins on load
//  3. navigator.storage.persist() – asks the browser never to evict this site's storage
//  4. Auto-save file          – (Chrome/Edge desktop) every change is written to a .json file on disk
//                               that survives even "clear browsing data"
//  5. Snapshots               – rolling history in IndexedDB to undo mistakes
//  6. Manual full backup      – download / restore a .json file (works everywhere)

export const LS_KEY = 'crick-tracker:v1';
const LAST_DOWNLOAD_KEY = 'crick-tracker:lastDownload';
const DB_NAME = 'crick-tracker';
const STORE = 'kv';
const SNAP_EVERY = 30 * 60 * 1000; // at most one automatic snapshot per 30 minutes of editing
const SNAP_MAX = 20;

export const isValidData = (d) => !!d && Array.isArray(d.tournaments);

/* ---------------- IndexedDB (tiny key-value wrapper) ---------------- */

let dbPromise = null;
function openDb() {
  if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB not available'));
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

async function idb(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
const idbGet = (k) => idb('readonly', (s) => s.get(k));
const idbSet = (k, v) => idb('readwrite', (s) => s.put(v, k));
const idbDel = (k) => idb('readwrite', (s) => s.delete(k));

/* ---------------- reading ---------------- */

export function readLocal() {
  try {
    const d = JSON.parse(localStorage.getItem(LS_KEY));
    return isValidData(d) ? d : null;
  } catch {
    return null;
  }
}

export async function readIdb() {
  try {
    const d = await idbGet('data');
    return isValidData(d) ? d : null;
  } catch {
    return null;
  }
}

/** Picks whichever copy was saved most recently. */
export function newest(...copies) {
  return copies.filter(Boolean).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))[0] ?? null;
}

/* ---------------- writing ---------------- */

let lastSnapAt = null;

export async function persistAll(data) {
  const payload = { tournaments: data.tournaments, savedAt: Date.now() };
  let lsOk = true;
  let idbOk = true;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(payload));
  } catch {
    lsOk = false;
  }
  try {
    await idbSet('data', payload);
  } catch {
    idbOk = false;
  }
  if (idbOk) await maybeSnapshot(payload);
  scheduleFileWrite(payload);
  return { lsOk, idbOk, savedAt: payload.savedAt };
}

/* ---------------- snapshots ---------------- */

async function maybeSnapshot(payload) {
  if (!payload.tournaments.length) return;
  try {
    if (lastSnapAt == null) lastSnapAt = (await idbGet('snapshots'))?.[0]?.at ?? 0;
    if (payload.savedAt - lastSnapAt < SNAP_EVERY) return;
    await snapshotNow(payload, 'Automatic');
  } catch {
    /* snapshots are best-effort */
  }
}

export async function snapshotNow(data, reason) {
  if (!data?.tournaments?.length) return;
  const snaps = (await idbGet('snapshots').catch(() => null)) || [];
  const at = Date.now();
  snaps.unshift({ at, reason, data: { tournaments: data.tournaments } });
  await idbSet('snapshots', snaps.slice(0, SNAP_MAX));
  lastSnapAt = at;
}

export async function listSnapshots() {
  try {
    return (await idbGet('snapshots')) || [];
  } catch {
    return [];
  }
}

/* ---------------- eviction protection ---------------- */

export async function persistStatus() {
  try {
    if (!navigator.storage?.persisted) return null;
    return await navigator.storage.persisted();
  } catch {
    return null;
  }
}

export async function requestPersist() {
  try {
    if (!navigator.storage?.persist) return null;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/* ---------------- backup file format ---------------- */

export function backupPayload(data) {
  return {
    app: 'crick-tracker',
    kind: 'full',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: { tournaments: data.tournaments },
  };
}

const validTournament = (t) =>
  t && t.id && t.name && t.passHash && Array.isArray(t.teams) && Array.isArray(t.players) && Array.isArray(t.matches);

/** Accepts a full backup, a single-tournament export, or a raw storage dump. */
export function parseBackup(text) {
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    return null;
  }
  let list = null;
  if (j?.app === 'crick-tracker' && j.kind === 'full' && isValidData(j.data)) list = j.data.tournaments;
  else if (j?.app === 'crick-tracker' && j.tournament) list = [j.tournament];
  else if (isValidData(j)) list = j.tournaments;
  if (!list) return null;
  const tournaments = list.filter(validTournament);
  return tournaments.length || list.length === 0 ? { tournaments } : null;
}

export function downloadBackup(data) {
  const blob = new Blob([JSON.stringify(backupPayload(data), null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `crick-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  localStorage.setItem(LAST_DOWNLOAD_KEY, String(Date.now()));
}

export const lastDownloadAt = () => Number(localStorage.getItem(LAST_DOWNLOAD_KEY)) || null;

/* ---------------- auto-save to a file on disk (File System Access API) ---------------- */

export const fileSupported = () => typeof window !== 'undefined' && 'showSaveFilePicker' in window;

let handle = null;
let fileState = { linked: false, name: '', permission: '', lastWrite: null, error: '' };
const fileSubs = new Set();

export const getFileState = () => fileState;
export function subscribeFileState(fn) {
  fileSubs.add(fn);
  return () => fileSubs.delete(fn);
}
function setFileState(patch) {
  fileState = { ...fileState, ...patch };
  fileSubs.forEach((f) => f(fileState));
}

export async function initFile() {
  if (!fileSupported()) return;
  try {
    handle = (await idbGet('fileHandle')) || null;
    if (!handle) return;
    const permission = await handle.queryPermission({ mode: 'readwrite' });
    setFileState({ linked: true, name: handle.name, permission, lastWrite: (await idbGet('fileLastWrite')) || null });
  } catch {
    handle = null;
  }
}

async function writeFile(data) {
  // Never overwrite a backup file with an empty dataset: if browser storage was wiped,
  // the file is what we restore from.
  if (!handle || fileState.permission !== 'granted' || !data?.tournaments?.length) return;
  try {
    const w = await handle.createWritable();
    await w.write(JSON.stringify(backupPayload(data), null, 1));
    await w.close();
    const at = Date.now();
    idbSet('fileLastWrite', at).catch(() => {});
    setFileState({ lastWrite: at, error: '' });
  } catch (e) {
    setFileState({ error: e?.message || 'Could not write the backup file' });
  }
}

let pendingFileData = null;
let fileTimer = null;
function scheduleFileWrite(data) {
  if (!handle) return;
  pendingFileData = data;
  clearTimeout(fileTimer);
  fileTimer = setTimeout(() => writeFile(pendingFileData), 700);
}

/** Must be called from a click. Creates/chooses the file and writes current data to it. */
export async function linkFile(data) {
  const h = await window.showSaveFilePicker({
    suggestedName: 'crick-tracker-autosave.json',
    types: [{ description: 'Crick Tracker backup', accept: { 'application/json': ['.json'] } }],
  });
  handle = h;
  await idbSet('fileHandle', h);
  setFileState({ linked: true, name: h.name, permission: 'granted', error: '' });
  await writeFile(data);
}

/** Must be called from a click. Browsers ask again for permission after a restart. */
export async function reconnectFile() {
  if (!handle) return 'denied';
  const permission = await handle.requestPermission({ mode: 'readwrite' });
  setFileState({ permission });
  return permission;
}

export async function readLinkedFile() {
  if (!handle) return null;
  const f = await handle.getFile();
  return parseBackup(await f.text());
}

export async function writeLinkedFileNow(data) {
  clearTimeout(fileTimer);
  await writeFile(data);
}

export async function unlinkFile() {
  handle = null;
  clearTimeout(fileTimer);
  await idbDel('fileHandle').catch(() => {});
  await idbDel('fileLastWrite').catch(() => {});
  setFileState({ linked: false, name: '', permission: '', lastWrite: null, error: '' });
}
