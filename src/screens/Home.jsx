import { useRef, useState } from 'react';
import { genPasskey, hashPass, matchInfo, uid } from '../cricket.js';
import { getGithub } from '../github.js';
import { canShare, sealToken } from '../secret.js';
import { fileSupported, lastDownloadAt, parseBackup, requestPersist } from '../persist.js';
import { reconnectAndSync, timeAgo, useFileState } from './DataBackup.jsx';
import { useGithub } from './GithubCard.jsx';
import { go } from '../router.js';
import { getRole, setRole, useStore } from '../store.jsx';
import { copyText, Empty, Field, Header, Sheet, toast } from '../ui.jsx';

export default function Home() {
  const { data, savedAt, sync, pull, createTournament, mergeTournaments, replaceAll } = useStore();
  const file = useFileState();
  const gh = useGithub();
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(null);
  const fileRef = useRef(null);

  const list = [...data.tournaments].sort((a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt));

  const onImport = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const b = parseBackup(await f.text());
    if (!b || !b.tournaments.length) {
      toast('That file is not a Crick Tracker tournament or backup');
      return;
    }
    const ids = new Set(data.tournaments.map((t) => t.id));
    const clash = b.tournaments.filter((t) => ids.has(t.id));
    if (clash.length && !window.confirm(`${clash.map((t) => `"${t.name}"`).join(', ')} already on this device. Replace with the imported copy?`)) return;
    await mergeTournaments(b.tournaments);
    requestPersist();
    toast(b.tournaments.length === 1 ? `Imported "${b.tournaments[0].name}"` : `Imported ${b.tournaments.length} tournaments`);
  };

  const dl = lastDownloadAt();
  const fileOn = file.linked && file.permission === 'granted';
  const isOrganizerHere = list.some((t) => getRole(t) === 'organizer');
  const needsBackup = isOrganizerHere && !fileOn && !gh.configured && (!dl || Date.now() - dl > 3 * 86400000);

  return (
    <>
      <Header title="Crick Tracker" subtitle="Local cricket tournaments, ball by ball" />
      <main className="page">
        <div className="hero-card">
          <div>
            <h2>Run your tournament</h2>
            <p>Create a tournament, add teams and players, and score every ball. Viewers follow along read-only.</p>
          </div>
          <div className="row gap wrap">
            <button className="btn light" onClick={() => setCreating(true)}>+ Create tournament</button>
            <button className="btn ghost-light" onClick={() => fileRef.current?.click()}>Import file</button>
            <button className="btn ghost-light" disabled={sync.busy} onClick={async () => toast((await pull()) ? 'Up to date' : 'Could not reach GitHub')}>
              {sync.busy ? 'Syncing…' : '⟳ Sync now'}
            </button>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={onImport} />
          </div>
        </div>

        {file.linked && file.permission !== 'granted' && (
          <button className="banner" onClick={() => reconnectAndSync(data, replaceAll)}>
            <b>Auto-save to file is paused</b>
            <span>Tap to reconnect {file.name} so every change is written to it again.</span>
          </button>
        )}
        {!file.linked && needsBackup && (
          <button className="banner" onClick={() => go('/data')}>
            <b>Back up your tournaments</b>
            <span>
              Last backup: {timeAgo(dl)}. {fileSupported() ? 'Turn on auto-save to a file' : 'Download a backup file'} so nothing is lost if the browser's data is cleared.
            </span>
          </button>
        )}

        <div className="sync-line">
          <span className={`dot ${sync.error ? 'bad' : sync.last ? 'ok' : ''}`} />
          {sync.error ? sync.error : sync.last ? `Shared data checked ${timeAgo(sync.last)}` : 'Checking for shared tournaments…'}
        </div>

        <h2 className="section-title">Select a tournament</h2>
        {list.length === 0 ? (
          <Empty
            icon="🏆"
            title="No tournaments yet"
            text={sync.last ? 'Create one, or ask the organizer to start one. New tournaments appear here automatically.' : 'Looking for tournaments shared by organizers…'}
          />
        ) : (
          <div className="list">
            {list.map((t) => {
              const live = t.matches.filter((m) => matchInfo(t, m).state === 'live').length;
              return (
                <button key={t.id} className="card card-btn tour-card" onClick={() => go(`/t/${t.id}`)}>
                  <div className="tour-icon">🏏</div>
                  <div className="grow">
                    <div className="card-title">{t.name}</div>
                    <div className="muted small">
                      {t.location ? `${t.location} · ` : ''}
                      {t.teams.length} team{t.teams.length === 1 ? '' : 's'} · {t.matches.length} match{t.matches.length === 1 ? '' : 'es'}
                    </div>
                  </div>
                  {live > 0 && <span className="pill live">LIVE</span>}
                  <span className="chev">›</span>
                </button>
              );
            })}
          </div>
        )}
        <button className="card card-btn data-card" onClick={() => go('/data')}>
          <span className="tour-icon">💾</span>
          <div className="grow">
            <div className="card-title">Data & backup</div>
            <div className="muted small">
              Saved on this device · {timeAgo(savedAt)}
              {fileOn ? ` · auto-saving to ${file.name}` : ''}
              {gh.configured ? ` · GitHub ${gh.lastError ? 'needs attention' : `pushed ${timeAgo(gh.lastPush)}`}` : ''}
            </div>
          </div>
          <span className="chev">›</span>
        </button>
      </main>

      {creating && (
        <CreateTournament
          onClose={() => setCreating(false)}
          onCreate={(t, passkey) => {
            createTournament(t);
            requestPersist();
            setRole(t, 'organizer');
            setCreating(false);
            setCreated({ t, passkey });
          }}
        />
      )}

      <Sheet open={!!created} onClose={() => setCreated(null)} title="Tournament created">
        {created && (
          <div className="stack">
            <p>
              This is the organizer passkey for <b>{created.t.name}</b>. Anyone who wants to add teams or score matches needs it.
              It can't be recovered, so save it now.
            </p>
            <div className="passkey-box">
              <span>{created.passkey}</span>
              <button className="btn small" onClick={() => copyText(created.passkey)}>Copy</button>
            </div>
            <button className="btn block" onClick={() => go(`/t/${created.t.id}/teams`)}>Open tournament</button>
          </div>
        )}
      </Sheet>
    </>
  );
}

function CreateTournament({ onClose, onCreate }) {
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [passkey, setPasskey] = useState(genPasskey);
  const [err, setErr] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setErr('Enter a tournament name');
    if (passkey.trim().length < 4) return setErr('Passkey must be at least 4 characters');
    const now = Date.now();
    const tok = getGithub().token;
    const orgSecret = tok && canShare() ? await sealToken(tok, passkey) : null;
    onCreate(
      {
        id: uid(),
        name: name.trim(),
        location: location.trim(),
        passHash: hashPass(passkey),
        orgSecret,
        createdAt: now,
        updatedAt: now,
        teams: [],
        players: [],
        matches: [],
      },
      passkey.trim().toUpperCase(),
    );
  };

  return (
    <Sheet open onClose={onClose} title="Create tournament">
      <form className="stack" onSubmit={submit}>
        <Field label="Tournament name">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Summer Premier League" autoFocus maxLength={60} />
        </Field>
        <Field label="Location (optional)">
          <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. City Ground" maxLength={60} />
        </Field>
        <Field label="Organizer passkey" hint="Share this only with people who will manage or score. Not case-sensitive.">
          <div className="row gap">
            <input className="grow mono" value={passkey} onChange={(e) => setPasskey(e.target.value.toUpperCase())} maxLength={24} />
            <button type="button" className="btn outline" onClick={() => setPasskey(genPasskey())}>New</button>
          </div>
        </Field>
        {err && <div className="error">{err}</div>}
        <button className="btn block" type="submit">Create</button>
      </form>
    </Sheet>
  );
}
