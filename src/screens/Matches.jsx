import { useState } from 'react';
import { fmtOvers, getTeam, matchInfo, statusText, teamPlayers, uid } from '../cricket.js';
import { go } from '../router.js';
import { Empty, Field, Segmented, Sheet, TeamBadge, toast } from '../ui.jsx';

export default function Matches({ t, update, isOrg, base }) {
  const [creating, setCreating] = useState(false);
  const items = t.matches.map((m) => ({ m, info: matchInfo(t, m) }));
  const groups = [
    ['Live', items.filter((x) => x.info.state === 'live')],
    ['Upcoming', items.filter((x) => x.info.state === 'upcoming')],
    ['Results', items.filter((x) => x.info.state === 'completed' || x.info.state === 'abandoned').reverse()],
  ];

  return (
    <div className="page">
      <div className="page-head">
        <h2 className="section-title">Matches ({t.matches.length})</h2>
        {isOrg && (
          <button
            className="btn small"
            onClick={() => (t.teams.length < 2 ? toast('Add at least 2 teams first') : setCreating(true))}
          >
            + Create match
          </button>
        )}
      </div>
      {t.matches.length === 0 && (
        <Empty
          title="No matches yet"
          text={isOrg ? (t.teams.length < 2 ? 'Add at least two teams, then create a match.' : 'Create the first match of the tournament.') : 'The organizer has not scheduled any matches yet.'}
          action={isOrg && t.teams.length < 2 ? <button className="btn" onClick={() => go(`${base}/teams`)}>Go to teams</button> : null}
        />
      )}
      {groups.map(([label, list]) =>
        list.length ? (
          <section key={label}>
            <h3 className="group-title">{label}</h3>
            <div className="list">
              {list.map(({ m, info }) => (
                <MatchCard key={m.id} t={t} m={m} info={info} onClick={() => go(`${base}/match/${m.id}`)} />
              ))}
            </div>
          </section>
        ) : null,
      )}
      {creating && (
        <MatchForm
          t={t}
          onClose={() => setCreating(false)}
          onSave={(fields) => {
            const id = uid();
            const number = Math.max(0, ...t.matches.map((m) => m.number || 0)) + 1;
            update((tt) => {
              tt.matches.push({
                id, number, ...fields, createdAt: Date.now(), abandoned: false, draft: null,
                innings: [{ overs: [], closed: false }, { overs: [], closed: false }],
              });
            });
            setCreating(false);
            go(`${base}/match/${id}`);
          }}
        />
      )}
    </div>
  );
}

export function teamScore(info, teamId) {
  const s = info.s.find((x) => x.batting === teamId && x.started);
  if (!s) return null;
  return { text: `${s.runs}/${s.wkts}`, overs: fmtOvers(s.legal) };
}

export function MatchCard({ t, m, info, onClick }) {
  const winner = info.winner;
  return (
    <button className="card card-btn match-card" onClick={onClick}>
      <div className="match-meta">
        <span>Match {m.number}{m.venue ? ` · ${m.venue}` : ''}{m.date ? ` · ${new Date(m.date + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : ''}</span>
        {info.state === 'live' ? <span className="pill live">● LIVE</span> : <span className="muted">{m.overs} ov</span>}
      </div>
      {[m.teamA, m.teamB].map((id) => {
        const sc = teamScore(info, id);
        const tm = getTeam(t, id);
        return (
          <div key={id} className={`match-team ${winner && winner !== id ? 'dim' : ''}`}>
            <TeamBadge team={tm} size={30} />
            <span className="grow team-name">{tm?.name ?? 'Deleted team'}</span>
            {sc ? (
              <span className="score">
                {sc.text} <small>({sc.overs})</small>
              </span>
            ) : (
              <span className="muted small">{info.state === 'upcoming' ? '' : 'Yet to bat'}</span>
            )}
          </div>
        );
      })}
      <div className={`match-status ${info.state}`}>{statusText(t, m, info)}</div>
    </button>
  );
}

export function MatchForm({ t, match, onClose, onSave }) {
  const today = new Date().toISOString().slice(0, 10);
  const [teamA, setTeamA] = useState(match?.teamA ?? t.teams[0]?.id ?? '');
  const [teamB, setTeamB] = useState(match?.teamB ?? t.teams[1]?.id ?? '');
  const [tossWinner, setTossWinner] = useState(match?.tossWinner ?? '');
  const [tossDecision, setTossDecision] = useState(match?.tossDecision ?? 'bat');
  const [overs, setOvers] = useState(String(match?.overs ?? 10));
  const [maxBowler, setMaxBowler] = useState(match?.maxBowlerOvers ? String(match.maxBowlerOvers) : '');
  const [date, setDate] = useState(match?.date ?? today);
  const [venue, setVenue] = useState(match?.venue ?? '');
  const [err, setErr] = useState('');

  const ov = parseInt(overs, 10);
  const autoMax = ov > 0 ? Math.ceil(ov / 5) : 1;

  const submit = (e) => {
    e.preventDefault();
    if (!teamA || !teamB) return setErr('Pick both teams');
    if (teamA === teamB) return setErr('A team cannot play itself');
    if (tossWinner !== teamA && tossWinner !== teamB) return setErr('Pick who won the toss');
    if (!(ov >= 1 && ov <= 50)) return setErr('Overs must be between 1 and 50');
    const mb = maxBowler ? parseInt(maxBowler, 10) : autoMax;
    if (!(mb >= 1 && mb <= ov)) return setErr(`Max overs per bowler must be between 1 and ${ov}`);
    const small = [teamA, teamB].filter((id) => teamPlayers(t, id).length < 2).map((id) => getTeam(t, id).name);
    if (small.length && !match) toast(`Note: ${small.join(' & ')} need at least 2 players before scoring`);
    onSave({ teamA, teamB, tossWinner, tossDecision, overs: ov, maxBowlerOvers: mb, date, venue: venue.trim() });
  };

  const teamOpts = t.teams.map((tm) => <option key={tm.id} value={tm.id}>{tm.name} ({tm.tag})</option>);
  const a = getTeam(t, teamA);
  const b = getTeam(t, teamB);

  return (
    <Sheet open onClose={onClose} title={match ? 'Edit match' : 'Create match'}>
      <form className="stack" onSubmit={submit}>
        <div className="vs-row">
          <Field label="Team A">
            <select value={teamA} onChange={(e) => { setTeamA(e.target.value); setTossWinner(''); }}>{teamOpts}</select>
          </Field>
          <span className="vs">vs</span>
          <Field label="Team B">
            <select value={teamB} onChange={(e) => { setTeamB(e.target.value); setTossWinner(''); }}>{teamOpts}</select>
          </Field>
        </div>
        <Field label="Toss won by">
          <Segmented
            value={tossWinner}
            onChange={setTossWinner}
            options={[
              { value: teamA, label: a?.tag ?? '—', disabled: !a },
              { value: teamB, label: b?.tag ?? '—', disabled: !b || teamA === teamB },
            ]}
          />
        </Field>
        <Field label="Elected to">
          <Segmented
            value={tossDecision}
            onChange={setTossDecision}
            options={[{ value: 'bat', label: 'Bat first' }, { value: 'bowl', label: 'Bowl (chase)' }]}
          />
        </Field>
        <div className="two-col">
          <Field label="Overs per innings">
            <input type="number" inputMode="numeric" min="1" max="50" value={overs} onChange={(e) => setOvers(e.target.value)} />
          </Field>
          <Field label="Max overs / bowler">
            <input type="number" inputMode="numeric" min="1" value={maxBowler} placeholder={`${autoMax} (auto)`} onChange={(e) => setMaxBowler(e.target.value)} />
          </Field>
        </div>
        <div className="two-col">
          <Field label="Date">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Venue (optional)">
            <input value={venue} onChange={(e) => setVenue(e.target.value)} maxLength={40} />
          </Field>
        </div>
        {err && <div className="error">{err}</div>}
        <button className="btn block" type="submit">{match ? 'Save changes' : 'Create match'}</button>
      </form>
    </Sheet>
  );
}
