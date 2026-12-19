import { useState } from 'react';
import {
  ballClass, ballLabel, battingCard, bowlingCard, bowlerRuns, ballTotal, dismissalText, economy,
  fmtOvers, getTeam, inningsTeams, matchInfo, pName, runRate, statusText, strikeRate, teamPlayers,
} from '../cricket.js';
import { go } from '../router.js';
import { Header, TeamBadge, toast } from '../ui.jsx';
import { MatchForm, teamScore } from './Matches.jsx';

export default function MatchDetail({ t, update, isOrg, base, m }) {
  const info = matchInfo(t, m);
  const [tab, setTab] = useState(info.current === 1 ? 1 : 0);
  const [editing, setEditing] = useState(false);
  const A = getTeam(t, m.teamA);
  const B = getTeam(t, m.teamB);
  const order = [inningsTeams(m, 0).batting, inningsTeams(m, 1).batting];
  const hasOvers = m.innings.some((i) => i.overs.length || i.closed);

  const mutate = (fn) => update((tt) => fn(tt.matches.find((x) => x.id === m.id)));

  const undoLastOver = () => {
    const msg = m.draft?.balls?.length
      ? 'Undo the last submitted over? The over currently being scored will also be discarded.'
      : 'Undo the last submitted over?';
    if (!window.confirm(msg)) return;
    mutate((mm) => {
      mm.draft = null;
      for (const i of [1, 0]) {
        const inn = mm.innings[i];
        if (inn.closed) { inn.closed = false; return; }
        if (inn.overs.length) { inn.overs.pop(); return; }
      }
    });
    toast('Last over removed');
  };

  const remove = () => {
    if (!window.confirm(`Delete Match ${m.number}? All its scoring will be lost and stats recalculated.`)) return;
    update((tt) => { tt.matches = tt.matches.filter((x) => x.id !== m.id); });
    go(`${base}/matches`);
  };

  const abandon = () => {
    if (m.abandoned) { mutate((mm) => { mm.abandoned = false; }); return; }
    if (!window.confirm('Mark this match as abandoned (no result)? Both teams get 1 point.')) return;
    mutate((mm) => { mm.abandoned = true; mm.draft = null; });
  };

  return (
    <>
      <Header title={`${A?.tag ?? '?'} vs ${B?.tag ?? '?'}`} subtitle={`Match ${m.number} · ${m.overs} overs`} onBack={() => go(`${base}/matches`)} />
      <div className="page">
        <div className="card score-hero">
          {order.map((id) => {
            const tm = getTeam(t, id);
            const sc = teamScore(info, id);
            return (
              <div key={id} className={`hero-team ${info.winner && info.winner !== id ? 'dim' : ''}`}>
                <TeamBadge team={tm} size={40} />
                <div className="grow">
                  <div className="card-title">{tm?.name}</div>
                </div>
                {sc ? <div className="hero-score">{sc.text}<small> ({sc.overs})</small></div> : <span className="muted small">Yet to bat</span>}
              </div>
            );
          })}
          <div className={`match-status ${info.state}`}>
            {info.state === 'live' && <span className="live-dot" />} {statusText(t, m, info)}
          </div>
          <div className="muted small">
            {info.state !== 'upcoming' && `Toss: ${getTeam(t, m.tossWinner)?.name} chose to ${m.tossDecision === 'bat' ? 'bat' : 'bowl'}`}
            {m.venue ? `${info.state !== 'upcoming' ? ' · ' : ''}${m.venue}` : ''}
            {m.date ? `${info.state !== 'upcoming' || m.venue ? ' · ' : ''}${new Date(m.date + 'T00:00').toLocaleDateString()}` : ''}
          </div>
        </div>

        {isOrg && (
          <div className="org-actions">
            {(info.state === 'upcoming' || info.state === 'live') && (
              <button className="btn block big" onClick={() => go(`${base}/match/${m.id}/score`)}>
                🏏 Score this match
              </button>
            )}
            <div className="row gap wrap">
              {info.state === 'upcoming' && <button className="btn small outline" onClick={() => setEditing(true)}>Edit match</button>}
              {hasOvers && !m.abandoned && <button className="btn small outline" onClick={undoLastOver}>Undo last over</button>}
              {info.state !== 'completed' && (
                <button className="btn small outline" onClick={abandon}>{m.abandoned ? 'Restore match' : 'Abandon'}</button>
              )}
              <button className="btn small outline danger" onClick={remove}>Delete</button>
            </div>
          </div>
        )}

        <div className="tabs">
          {[0, 1].map((i) => (
            <button key={i} className={tab === i ? 'active' : ''} onClick={() => setTab(i)}>
              {getTeam(t, order[i])?.tag} innings
            </button>
          ))}
          <button className={tab === 'overs' ? 'active' : ''} onClick={() => setTab('overs')}>Overs</button>
        </div>

        {tab === 'overs' ? <OversView t={t} m={m} /> : <Scorecard t={t} m={m} i={tab} info={info} />}
      </div>

      {editing && (
        <MatchForm
          t={t}
          match={m}
          onClose={() => setEditing(false)}
          onSave={(fields) => {
            mutate((mm) => Object.assign(mm, fields));
            setEditing(false);
            toast('Match updated');
          }}
        />
      )}
    </>
  );
}

export function Scorecard({ t, m, i, info }) {
  const s = info.s[i];
  const { batting, bowling } = inningsTeams(m, i);
  const bat = battingCard(t, m, i);
  const bowl = bowlingCard(t, m, i);
  if (!s.started && !m.innings[i].closed) {
    return <div className="card muted center pad">{getTeam(t, batting)?.name} have not batted yet.</div>;
  }
  const batted = new Set(bat.map((b) => b.id));
  const yetToBat = teamPlayers(t, batting).filter((p) => !batted.has(p.id));
  const capt = getTeam(t, batting)?.captainId;
  const bcapt = getTeam(t, bowling)?.captainId;
  const e = s.extras;

  return (
    <>
      <div className="card table-card">
        <div className="table-title">
          <span>Batting · {getTeam(t, batting)?.name}</span>
          <span>{s.runs}/{s.wkts} ({fmtOvers(s.legal)})</span>
        </div>
        <table className="sc-table">
          <thead>
            <tr><th className="left">Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr>
          </thead>
          <tbody>
            {bat.map((b) => (
              <tr key={b.id}>
                <td className="left">
                  <div className="bat-name">{pName(t, b.id)}{b.id === capt ? ' (c)' : ''}{!b.out ? <span className="not-out">*</span> : ''}</div>
                  <div className="dismissal">{dismissalText(t, b.out)}</div>
                </td>
                <td><b>{b.runs}</b></td>
                <td>{b.balls}</td>
                <td>{b.fours}</td>
                <td>{b.sixes}</td>
                <td>{strikeRate(b.runs, b.balls)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="sc-line">
          <span>Extras</span>
          <span><b>{s.extrasTotal}</b> <small className="muted">(wd {e.wd}, nb {e.nb}, b {e.b}, lb {e.lb})</small></span>
        </div>
        <div className="sc-line total">
          <span>Total</span>
          <span>{s.runs}/{s.wkts} <small className="muted">({fmtOvers(s.legal)} ov, RR {runRate(s.runs, s.legal)})</small></span>
        </div>
        {yetToBat.length > 0 && (
          <div className="sc-line yet">
            <span>{s.ended ? 'Did not bat' : 'Yet to bat'}</span>
            <span className="muted">{yetToBat.map((p) => p.name).join(', ')}</span>
          </div>
        )}
      </div>

      <div className="card table-card">
        <div className="table-title"><span>Bowling · {getTeam(t, bowling)?.name}</span></div>
        <table className="sc-table">
          <thead>
            <tr><th className="left">Bowler</th><th>O</th><th>M</th><th>R</th><th>W</th><th>Dots</th><th>Econ</th></tr>
          </thead>
          <tbody>
            {bowl.map((b) => (
              <tr key={b.id}>
                <td className="left">
                  <div className="bat-name">{pName(t, b.id)}{b.id === bcapt ? ' (c)' : ''}</div>
                  {(b.wd > 0 || b.nb > 0) && <div className="dismissal">{b.wd ? `${b.wd} wd` : ''}{b.wd && b.nb ? ', ' : ''}{b.nb ? `${b.nb} nb` : ''}</div>}
                </td>
                <td>{fmtOvers(b.balls)}</td>
                <td>{b.maidens}</td>
                <td>{b.runs}</td>
                <td><b>{b.wkts}</b></td>
                <td>{b.dots}</td>
                <td>{economy(b.runs, b.balls)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function OversView({ t, m }) {
  const blocks = [0, 1].map((i) => ({ i, team: getTeam(t, inningsTeams(m, i).batting), overs: m.innings[i].overs })).filter((x) => x.overs.length);
  if (!blocks.length) return <div className="card muted center pad">No overs bowled yet.</div>;
  return blocks.reverse().map(({ i, team, overs }) => (
    <div key={i} className="card">
      <div className="table-title"><span>{team?.name} innings</span></div>
      {overs.map((o, n) => ({ o, n })).reverse().map(({ o, n }) => {
        const runs = o.balls.reduce((a, b) => a + ballTotal(b), 0);
        const conceded = o.balls.reduce((a, b) => a + bowlerRuns(b), 0);
        return (
          <div key={n} className="over-row">
            <div className="over-no">Ov {n + 1}</div>
            <div className="grow">
              <div className="small muted">{pName(t, o.bowler)} · {runs} run{runs === 1 ? '' : 's'}{conceded !== runs ? ` (${conceded} to bowler)` : ''}</div>
              <div className="balls">
                {o.balls.map((b, k) => <span key={k} className={`ball ${ballClass(b)}`}>{ballLabel(b)}</span>)}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  ));
}
