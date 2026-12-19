import { useState } from 'react';
import { hashPass } from '../cricket.js';
import { go } from '../router.js';
import { Header } from '../ui.jsx';

export default function RoleSelect({ t, onRole }) {
  const [mode, setMode] = useState(null);
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');

  const verify = (e) => {
    e.preventDefault();
    if (hashPass(key) === t.passHash) onRole('organizer');
    else setErr('Wrong passkey. Ask the tournament creator for it.');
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
            <button className="btn block" type="submit" disabled={!key.trim()}>Continue as organizer</button>
          </form>
        )}
      </main>
    </>
  );
}
