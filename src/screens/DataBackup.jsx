import { useEffect, useRef, useState } from 'react';
import {
  downloadBackup, fileSupported, getFileState, lastDownloadAt, linkFile, listSnapshots, parseBackup,
  persistStatus, readLinkedFile, reconnectFile, requestPersist, subscribeFileState, unlinkFile, writeLinkedFileNow,
} from '../persist.js';
import { go } from '../router.js';
import { useStore } from '../store.jsx';
import { Header, toast } from '../ui.jsx';
import GithubCard from './GithubCard.jsx';

export function useFileState() {
  const [s, setS] = useState(getFileState);
  useEffect(() => subscribeFileState(setS), []);
  return s;
}

export const timeAgo = (ts) => {
  if (!ts) return 'never';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleString();
};

const count = (tournaments) => ({
  t: tournaments.length,
  m: tournaments.reduce((a, t) => a + t.matches.length, 0),
});

/** Reconnects the auto-save file after a browser restart; restores from it if local data is empty. */
export async function reconnectAndSync(data, replaceAll) {
  const p = await reconnectFile();
  if (p !== 'granted') {
    toast('Permission not given – auto-save to file is paused');
    return;
  }
  if (!data.tournaments.length) {
    const fromFile = await readLinkedFile().catch(() => null);
    if (fromFile?.tournaments.length) {
      await replaceAll(fromFile.tournaments);
      toast('Restored your data from the backup file');
      return;
    }
  }
  await writeLinkedFileNow(data);
  toast('Backup file reconnected – auto-save is on');
}

export default function DataBackup() {
  const { data, savedAt, mergeTournaments, replaceAll } = useStore();
  const file = useFileState();
  const [persisted, setPersisted] = useState(undefined);
  const [snaps, setSnaps] = useState([]);
  const [, tick] = useState(0);
  const inputRef = useRef(null);
  const c = count(data.tournaments);

  useEffect(() => {
    persistStatus().then(setPersisted);
    listSnapshots().then(setSnaps);
    const i = setInterval(() => tick((x) => x + 1), 30000);
    return () => clearInterval(i);
  }, [data]);

  const protect = async () => {
    const ok = await requestPersist();
    setPersisted(await persistStatus());
    if (ok) toast('Protected – the browser will not clear this data on its own');
    else toast('The browser declined. Bookmark or install the app (Add to Home Screen), use it a bit, then try again.');
  };

  const link = async () => {
    try {
      await linkFile(data);
      toast('Auto-save to file is on');
    } catch (e) {
      if (e?.name !== 'AbortError') toast('Could not create the file');
    }
  };

  const restoreFromLinked = async () => {
    try {
      const b = await readLinkedFile();
      if (!b) return toast('That file is not a Crick Tracker backup');
      const k = count(b.tournaments);
      if (!window.confirm(`Replace all data on this device with the file's contents (${k.t} tournaments, ${k.m} matches)? A snapshot of the current data is kept.`)) return;
      await replaceAll(b.tournaments);
      toast('Restored from file');
    } catch {
      toast('Could not read the file. Reconnect it first.');
    }
  };

  const onRestoreUpload = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const b = parseBackup(await f.text());
    if (!b) return toast('That file is not a Crick Tracker backup');
    const existing = new Set(data.tournaments.map((t) => t.id));
    const overwrite = b.tournaments.filter((t) => existing.has(t.id)).length;
    const msg = `Import ${b.tournaments.length} tournament(s) from this file?` +
      (overwrite ? ` ${overwrite} already on this device will be replaced by the file's version.` : '') +
      ' Others are kept. A snapshot of the current data is saved first.';
    if (!window.confirm(msg)) return;
    await mergeTournaments(b.tournaments);
    toast('Backup restored');
  };

  const restoreSnap = async (s) => {
    const k = count(s.data.tournaments);
    if (!window.confirm(`Go back to the data from ${new Date(s.at).toLocaleString()} (${k.t} tournaments, ${k.m} matches)? Current data is snapshotted first, so this can be undone.`)) return;
    await replaceAll(s.data.tournaments);
    toast('Snapshot restored');
  };

  const dl = lastDownloadAt();

  return (
    <>
      <Header title="Data & backup" subtitle="Keep your tournaments safe" onBack={() => go('/')} />
      <main className="page">
        <div className="card stack-s">
          <div className="row between">
            <b>Saved on this device</b>
            <span className="pill">✓ Auto-save</span>
          </div>
          <p className="muted small">
            Every change is saved straight away in two separate browser stores. It stays when you close the browser or restart the
            computer. {c.t} tournament{c.t === 1 ? '' : 's'}, {c.m} match{c.m === 1 ? '' : 'es'} · last saved {timeAgo(savedAt)}.
          </p>
        </div>

        <div className="card stack-s">
          <div className="row between">
            <b>Protection from clearing</b>
            {persisted === true && <span className="pill">✓ Protected</span>}
            {persisted === false && <span className="pill warn">Not protected</span>}
          </div>
          <p className="muted small">
            {persisted === true && 'The browser has agreed not to clear this data when it runs low on space or after inactivity. Clearing browsing data manually still removes it, so keep a file backup too.'}
            {persisted === false && 'The browser may remove this data if it runs low on space or (Safari) if the app is not used for a while.'}
            {persisted === null && 'This browser does not support storage protection. Keep a file backup.'}
          </p>
          {persisted === false && <button className="btn small" onClick={protect}>Protect my data</button>}
        </div>

        <div className="card stack-s">
          <div className="row between">
            <b>Auto-save to a file</b>
            {file.linked && file.permission === 'granted' && <span className="pill">✓ On</span>}
            {file.linked && file.permission !== 'granted' && <span className="pill warn">Paused</span>}
          </div>
          {!fileSupported() ? (
            <p className="muted small">
              This browser can't write to files automatically (Chrome and Edge on a computer can). Use <b>Download backup</b> below after each match day.
            </p>
          ) : !file.linked ? (
            <>
              <p className="muted small">
                Pick a file, for example in your OneDrive or Documents folder, and every change will also be written to it. This copy survives
                even if the browser's data is cleared, and it can be opened on another computer.
              </p>
              <button className="btn small" onClick={link}>Choose backup file</button>
            </>
          ) : (
            <>
              <p className="muted small">
                File: <b>{file.name}</b> · last written {timeAgo(file.lastWrite)}
                {file.permission !== 'granted' && <><br />The browser needs your OK again after a restart before it can keep writing.</>}
              </p>
              {file.error && <div className="error">{file.error}</div>}
              <div className="row gap wrap">
                {file.permission !== 'granted' && (
                  <button className="btn small" onClick={() => reconnectAndSync(data, replaceAll)}>Reconnect file</button>
                )}
                <button className="btn small outline" onClick={restoreFromLinked} disabled={file.permission !== 'granted'}>Restore from file</button>
                <button className="btn small outline danger" onClick={() => unlinkFile().then(() => toast('Auto-save to file stopped'))}>Stop</button>
              </div>
            </>
          )}
        </div>

        <GithubCard />

        <div className="card stack-s">
          <b>Backup file</b>
          <p className="muted small">
            Download every tournament as one file, or restore one. Works on any browser or phone. Last download: {timeAgo(dl)}.
          </p>
          <div className="row gap wrap">
            <button className="btn small" disabled={!c.t} onClick={() => { downloadBackup(data); tick((x) => x + 1); toast('Backup downloaded'); }}>
              Download backup
            </button>
            <button className="btn small outline" onClick={() => inputRef.current?.click()}>Restore from file</button>
            <input ref={inputRef} type="file" accept=".json,application/json" hidden onChange={onRestoreUpload} />
          </div>
        </div>

        <div className="card stack-s">
          <b>Snapshots</b>
          <p className="muted small">
            A copy is taken automatically every 30 minutes while you edit, and before any delete, import or restore (last 20 kept).
            Use these to undo a mistake. They live in this browser, so they don't replace a file backup.
          </p>
          {snaps.length === 0 ? (
            <p className="muted small">No snapshots yet.</p>
          ) : (
            <div className="snap-list">
              {snaps.map((s) => {
                const k = count(s.data.tournaments);
                return (
                  <div key={s.at} className="snap-row">
                    <div className="grow">
                      <b>{new Date(s.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</b>
                      <div className="muted small">{s.reason} · {k.t} tournaments · {k.m} matches</div>
                    </div>
                    <button className="btn small outline" onClick={() => restoreSnap(s)}>Restore</button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </>
  );
}
