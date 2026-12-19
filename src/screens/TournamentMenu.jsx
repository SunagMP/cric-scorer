import { useState } from 'react';
import { genPasskey, hashPass } from '../cricket.js';
import { saveTournament } from '../api.js';
import { go } from '../router.js';
import { setRole } from '../store.jsx';
import { copyText, Field, Sheet, toast } from '../ui.jsx';

function exportTournament(t) {
  const payload = { app: 'crick-tracker', version: 1, exportedAt: new Date().toISOString(), tournament: t };
  const blob = new Blob([JSON.stringify(payload, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${t.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'tournament'}.crick.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Data file downloaded');
}

export default function TournamentMenu({ open, onClose, t, update, isOrg, onSwitchRole, onDelete }) {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <Sheet open={open && !editing} onClose={onClose} title="Tournament">
        <div className="menu-list">
          <button onClick={() => exportTournament(t)}>
            <b>Export data</b>
            <span>Download a file others can import to see this tournament on their device.</span>
          </button>
          {isOrg && (
            <button onClick={() => setEditing(true)}>
              <b>Edit tournament</b>
              <span>Change the name, location or passkey.</span>
            </button>
          )}
          <button onClick={onSwitchRole}>
            <b>{isOrg ? 'Sign out of organizer' : 'Switch role'}</b>
            <span>Go back to choosing Organizer or Player.</span>
          </button>
          <button onClick={() => go('/')}>
            <b>All tournaments</b>
            <span>Pick a different tournament.</span>
          </button>
          {isOrg && (
            <button
              className="danger"
              onClick={() => {
                if (window.confirm(`Delete "${t.name}" and all its teams, players and matches from this device? This can't be undone.`)) onDelete();
              }}
            >
              <b>Delete tournament</b>
              <span>Removes it from this device permanently.</span>
            </button>
          )}
        </div>
      </Sheet>
      {editing && (
        <EditTournament
          t={t}
          onClose={() => setEditing(false)}
          onSave={(patch, newKey) => {
            update((tt) => Object.assign(tt, patch));
            if (patch.passHash) setRole({ ...t, ...patch }, 'organizer');
            setEditing(false);
            onClose();
            toast(newKey ? `Saved. New passkey: ${newKey}` : 'Saved');
          }}
        />
      )}
    </>
  );
}

function EditTournament({ t, onClose, onSave }) {
  const [name, setName] = useState(t.name);
  const [location, setLocation] = useState(t.location ?? '');
  const [newKey, setNewKey] = useState('');
  const [err, setErr] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setErr('Enter a name');
    if (newKey && newKey.trim().length < 4) return setErr('Passkey must be at least 4 characters');
    const patch = { name: name.trim(), location: location.trim() };
    if (newKey.trim()) {
      // the server checks the old passkey and stores the new one, so this needs a connection
      const newHash = hashPass(newKey);
      try {
        const r = await saveTournament({ ...t, ...patch, updatedAt: Date.now() }, t.passHash, newHash);
        if (r.unauthorized) return setErr('The current passkey is no longer valid. Sign in again first.');
        if (r.stale) return setErr('Someone updated this tournament meanwhile. Close this and try again.');
      } catch (ex) {
        return setErr(ex instanceof TypeError ? 'You are offline. Changing the passkey needs an internet connection.' : ex.message);
      }
      patch.passHash = newHash;
    }
    onSave(patch, newKey.trim());
  };

  return (
    <Sheet open onClose={onClose} title="Edit tournament">
      <form className="stack" onSubmit={submit}>
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </Field>
        <Field label="Location">
          <input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={60} />
        </Field>
        <Field label="New passkey (optional)" hint="Leave empty to keep the current passkey. Changing it signs out other organizers.">
          <div className="row gap">
            <input className="grow mono" value={newKey} onChange={(e) => setNewKey(e.target.value.toUpperCase())} maxLength={24} />
            <button type="button" className="btn outline" onClick={() => setNewKey(genPasskey())}>Generate</button>
            {newKey && <button type="button" className="btn outline" onClick={() => copyText(newKey)}>Copy</button>}
          </div>
        </Field>
        {err && <div className="error">{err}</div>}
        <button className="btn block" type="submit">Save</button>
      </form>
    </Sheet>
  );
}
