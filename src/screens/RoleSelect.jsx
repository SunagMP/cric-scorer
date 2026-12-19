import { useState } from 'react';
import { verifyKey } from '../api.js';
import { hashPass } from '../cricket.js';
import { go } from '../router.js';
import { useStore } from '../store.jsx';
import { Header } from '../ui.jsx';

export default function RoleSelect({ t, onRole }) {
  const { patchLocal } = useStore();
  const [mode, setMode] = useState(null);
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const verify = async (e) => {
    e.preventDefault();
    const hash = hashPass(key);
    setBusy(true);
    setErr('');
    try {
      let ok;
      try {
        const r = await verifyKey(t.id, hash); // the server holds the real passkey hash
        if (r === 'missing') ok = t.passHash === hash; // not shared yet: only the device that created it can check
        else ok = r === 'ok';
      } catch (ex) {
        if (!(ex instanceof TypeError)) throw ex;
        ok = t.passHash ? t.passHash === hash : null; // offline: only a device that knows the hash can check
        if (ok === null) return setErr('You are offline. Connect to the internet to sign in as organizer.');
      }
      if (!ok) return setErr('Wrong passkey. Ask the tournament creator for it.');
      patchLocal(t.id, (x) => ({ ...x, passHash: hash })); // this device now holds the key and can save changes
      onRole('organizer', hash);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Header title={t.name} subtitle={t.location} onBack={() => (mode ? setMode(null) : go('/'))} />
      <main className="page">
        {mode !== 'org' ? (
          <>
            <h2 className="section-title center">How do you want to continue?</h2>
            <div className="role-grid">
              <button className="role-card" onClick={() => setMode('org')}>
                <span className="role-emoji">🧢</span>
                <b>As Organizer</b>
                <span>Manage teams, players and matches, and score every ball. Needs the passkey.</span>
              </button>
              <button className="role-card" onClick={() => onRole('player')}>
                <span className="role-emoji">🏏</span>
                <b>As Player</b>
                <span>Follow scores, the points table and player stats. Read-only.</span>
              </button>
            </div>
          </>
        ) : (
          <form className="card stack" onSubmit={verify}>
            <h2 className="card-title">Organizer passkey</h2>
            <p className="muted">Enter the passkey you got when this tournament was created.</p>
            <input
              className="mono big-input"
              value={key}
              onChange={(e) => {
                setKey(e.target.value.toUpperCase());
                setErr('');
              }}
              placeholder="PASSKEY"
              autoFocus
              autoCapitalize="characters"
              autoComplete="off"
            />
            {err && <div className="error">{err}</div>}
            <button className="btn block" type="submit" disabled={!key.trim() || busy}>{busy ? 'Checking…' : 'Continue as organizer'}</button>
          </form>
        )}
      </main>
    </>
  );
}
