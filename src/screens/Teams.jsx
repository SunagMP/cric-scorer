import { useState } from 'react';
import { TEAM_COLORS, pName, teamPlayers, uid } from '../cricket.js';
import { go } from '../router.js';
import { Empty, Field, Sheet, TeamBadge, toast } from '../ui.jsx';

export default function Teams({ t, update, isOrg, base }) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="page">
      <div className="page-head">
        <h2 className="section-title">Teams ({t.teams.length})</h2>
        {isOrg && <button className="btn small" onClick={() => setAdding(true)}>+ Add team</button>}
      </div>
      {t.teams.length === 0 ? (
        <Empty icon="👥" title="No teams yet" text={isOrg ? 'Add the teams taking part in this tournament.' : 'The organizer has not added teams yet.'} />
      ) : (
        <div className="list">
          {t.teams.map((tm) => {
            const n = teamPlayers(t, tm.id).length;
            return (
              <button key={tm.id} className="card card-btn team-row" onClick={() => go(`${base}/team/${tm.id}`)}>
                <TeamBadge team={tm} size={42} />
                <div className="grow">
                  <div className="card-title">{tm.name}</div>
                  <div className="muted small">
                    {n} player{n === 1 ? '' : 's'}
                    {tm.captainId ? ` · Captain: ${pName(t, tm.captainId)}` : ''}
                  </div>
                </div>
                <span className="chev">›</span>
              </button>
            );
          })}
        </div>
      )}
      {adding && (
        <TeamForm
          t={t}
          onClose={() => setAdding(false)}
          onSave={({ name, tag }) => {
            const id = uid();
            const color = TEAM_COLORS[t.teams.length % TEAM_COLORS.length];
            update((tt) => {
              tt.teams.push({ id, name, tag, color, captainId: null });
            });
            setAdding(false);
            toast(`${name} added`);
          }}
        />
      )}
    </div>
  );
}

export function TeamForm({ t, team, onClose, onSave }) {
  const [name, setName] = useState(team?.name ?? '');
  const [tag, setTag] = useState(team?.tag ?? '');
  const [err, setErr] = useState('');

  const submit = (e) => {
    e.preventDefault();
    const n = name.trim();
    const g = tag.trim().toUpperCase();
    if (!n) return setErr('Enter a team name');
    if (!g) return setErr('Enter a short tag, e.g. CSK');
    const clash = t.teams.find((x) => x.id !== team?.id && (x.name.toLowerCase() === n.toLowerCase() || x.tag === g));
    if (clash) return setErr(`"${clash.name}" already uses that name or tag`);
    onSave({ name: n, tag: g });
  };

  return (
    <Sheet open onClose={onClose} title={team ? 'Edit team' : 'Add team'}>
      <form className="stack" onSubmit={submit}>
        <Field label="Team name">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Royal Strikers" autoFocus maxLength={40} />
        </Field>
        <Field label="Tag" hint="Up to 15 characters, shown on scorecards">
          <input className="mono" value={tag} onChange={(e) => setTag(e.target.value.toUpperCase().replace(/[^A-Z0-9 ]/g, ''))} placeholder="RST" maxLength={15} />
        </Field>
        {err && <div className="error">{err}</div>}
        <button className="btn block" type="submit">{team ? 'Save' : 'Add team'}</button>
      </form>
    </Sheet>
  );
}
