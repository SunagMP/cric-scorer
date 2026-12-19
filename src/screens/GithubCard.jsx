import { useEffect, useState } from 'react';
import {
  DEFAULT_REPO, connect, disconnect, fetchBackup, getGithub, setAutoPush, setLive, subscribeGithub,
} from '../github.js';
import { useStore } from '../store.jsx';
import { Field, toast } from '../ui.jsx';

export function useGithub() {
  const [s, setS] = useState(getGithub);
  useEffect(() => subscribeGithub(setS), []);
  return s;
}

const ago = (ts) => (ts ? new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'never');

/** Pulls the backup from GitHub and merges it in (used by organizers and viewers). */
export async function pullFromGithub(mergeTournaments, data) {
  try {
    const b = await fetchBackup();
    const ids = new Set(data.tournaments.map((t) => t.id));
    const clash = b.tournaments.filter((t) => ids.has(t.id)).length;
    const msg = `Load ${b.tournaments.length} tournament(s) from GitHub?` +
      (clash ? ` ${clash} already on this device will be replaced by the GitHub version.` : '') +
      ' A snapshot of the current data is saved first.';
    if (!window.confirm(msg)) return;
    await mergeTournaments(b.tournaments);
    toast('Loaded the latest data from GitHub');
  } catch (e) {
    toast(e.message || 'Could not load from GitHub');
  }
}

export default function GithubCard() {
  const { data, mergeTournaments, pushShared } = useStore();
  const g = useGithub();
  const [editing, setEditing] = useState(!g.configured);
  const [repoUrl, setRepoUrl] = useState(g.owner ? `https://github.com/${g.owner}/${g.repo}` : DEFAULT_REPO);
  const [token, setToken] = useState('');
  const [path, setPath] = useState(g.path);
  const [branch, setBranch] = useState(g.branch);
  const [err, setErr] = useState('');
  const [testing, setTesting] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    setErr('');
    setTesting(true);
    try {
      const info = await connect({ repoUrl, token, path, branch });
      setToken('');
      setEditing(false);
      toast(`Connected to ${info.full_name}`);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setTesting(false);
    }
  };

  const pushNow = async () => {
    const r = await pushShared('Manual backup from Crick Tracker');
    if (r.ok) toast('Backed up to GitHub');
    else if (r.error) toast(r.error);
    else if (r.skipped === 'unchanged') toast('Already up to date on GitHub');
    else if (r.skipped === 'no data') toast('Nothing to back up yet');
  };

  return (
    <div className="card stack-s">
      <div className="row between">
        <b>GitHub backup</b>
        {g.configured && !g.lastError && <span className="pill">✓ Connected</span>}
        {g.configured && g.lastError && <span className="pill warn">Needs attention</span>}
      </div>
      <p className="muted small">
        Tournaments are shared with every phone through a GitHub repo (<code>{g.path || 'crick-tracker-backup.json'}</code>).
        Everyone reads it automatically. Organizers push changes. After you save the token, sign out and back in as organizer
        with the passkey once per tournament: the token is then stored in that tournament, locked with the passkey, so other
        phones unlock it by entering the passkey.
      </p>

      {editing ? (
        <form className="stack" onSubmit={save}>
          <Field label="Repository">
            <input value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="https://github.com/owner/repo" autoCapitalize="none" autoCorrect="off" />
          </Field>
          <Field
            label={g.token ? 'Access token (leave empty to keep the saved one)' : 'Access token'}
            hint={<>GitHub → Settings → Developer settings → Fine-grained tokens. Give access to this repo only, with <b>Contents: Read and write</b>.</>}
          >
            <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" autoComplete="off" />
          </Field>
          <div className="two-col">
            <Field label="File path">
              <input value={path} onChange={(e) => setPath(e.target.value)} autoCapitalize="none" />
            </Field>
            <Field label="Branch">
              <input value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="default" autoCapitalize="none" />
            </Field>
          </div>
          {err && <div className="error">{err}</div>}
          <div className="row gap wrap">
            <button className="btn small" type="submit" disabled={testing}>{testing ? 'Checking…' : 'Save & test'}</button>
            {g.configured && <button type="button" className="btn small outline" onClick={() => setEditing(false)}>Cancel</button>}
          </div>
        </form>
      ) : (
        <>
          <p className="small">
            Repo <b>{g.owner}/{g.repo}</b> · branch {g.branch} · last push {ago(g.lastPush)}
            {g.lastCommitUrl && <> · <a className="link" href={g.lastCommitUrl} target="_blank" rel="noreferrer">view commit</a></>}
          </p>
          {g.isPrivate === false && (
            <div className="notice">This repo is public: anyone can read the tournament data (players, scores). Make it private on GitHub if that matters.</div>
          )}
          {g.pending && !g.busy && <div className="notice">A backup is waiting to be pushed{g.lastError ? '' : ''}.</div>}
          {g.lastError && <div className="error">{g.lastError}</div>}
          <label className="check-row">
            <input type="checkbox" checked={g.autoPush} onChange={(e) => setAutoPush(e.target.checked)} />
            <span>Push automatically when a match finishes</span>
          </label>
          <label className="check-row">
            <input type="checkbox" checked={g.live} onChange={(e) => setLive(e.target.checked)} />
            <span>Also push live while scoring (every ~20 s) so other phones follow along</span>
          </label>
          <div className="row gap wrap">
            <button className="btn small" onClick={pushNow} disabled={g.busy}>{g.busy ? 'Pushing…' : 'Push now'}</button>
            <button className="btn small outline" onClick={() => pullFromGithub(mergeTournaments, data)}>Load from GitHub</button>
            <button className="btn small outline" onClick={() => setEditing(true)}>Edit</button>
            <button
              className="btn small outline danger"
              onClick={() => {
                if (window.confirm('Remove the GitHub token from this device? Automatic pushes will stop.')) {
                  disconnect();
                  setEditing(true);
                }
              }}
            >
              Remove token
            </button>
          </div>
        </>
      )}
    </div>
  );
}
