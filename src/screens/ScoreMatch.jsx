import { useState } from 'react';
import {
  WICKET_KINDS, applyBallToCrease, ballClass, ballLabel, ballTotal, battingCard, bowlingCard,
  creaseAfterInnings, economy, fmtOvers, getTeam, inningsSummary, inningsTeams, isLegal, matchInfo,
  pName, runRate, teamPlayers, wicketKind, withDraft,
} from '../cricket.js';
import { go } from '../router.js';
import { Empty, Field, Header, Segmented, Sheet, TeamBadge, toast } from '../ui.jsx';

// Flow: pick bowling team -> pick bowler -> (pick openers) -> enter each ball -> submit over.
export default function ScoreMatch({ t, update, base, m }) {
  const info = matchInfo(t, m);
  const [teamConfirmed, setTeamConfirmed] = useState(!!m.draft);
  const [sheet, setSheet] = useState(null); // {kind:'extra', type} | {kind:'wicket'}
  const [openers, setOpeners] = useState({ s: '', n: '' });
  const back = () => go(`${base}/match/${m.id}`);

  const header = <Header title="Score match" subtitle={`Match ${m.number} · ${getTeam(t, m.teamA)?.tag} vs ${getTeam(t, m.teamB)?.tag}`} onBack={back} />;

  if (info.state === 'completed' || info.state === 'abandoned') {
    return <>{header}<Empty icon="🏁" title="Match finished" text={info.result} action={<button className="btn" onClick={back}>View scorecard</button>} /></>;
  }

  const i = info.current;
  const { batting, bowling } = inningsTeams(m, i);
  const batTeam = getTeam(t, batting);
  const bowlTeam = getTeam(t, bowling);
  const batSquad = teamPlayers(t, batting);
  const bowlSquad = teamPlayers(t, bowling);

  if (batSquad.length < 2 || bowlSquad.length < 2) {
    return (
      <>{header}
        <Empty icon="👥" title="Not enough players" text="Each team needs at least 2 players before the match can be scored."
          action={<button className="btn" onClick={() => go(`${base}/teams`)}>Go to teams</button>} />
      </>
    );
  }

  const inn = m.innings[i];
  const draft = m.draft && m.draft.innings === i ? m.draft : null;
  const setDraft = (d) => update((tt) => { tt.matches.find((x) => x.id === m.id).draft = d; });
  const vm = withDraft(m, i, draft);
  const vs = inningsSummary(t, vm, i);

  const afterInningsChange = (ended) => {
    if (!ended) return;
    if (i === 1) {
      toast('Match complete');
      back();
    } else {
      toast(`Innings complete · ${batTeam?.tag} ${vs.runs}/${vs.wkts}`);
      setTeamConfirmed(false);
      setOpeners({ s: '', n: '' });
    }
  };

  const endInnings = () => {
    if (!window.confirm(`End ${batTeam?.name}'s innings now (e.g. bad light / time)? ${i === 1 ? 'The result will be decided on the current scores.' : ''}`)) return;
    update((tt) => {
      const mm = tt.matches.find((x) => x.id === m.id);
      if (mm.draft?.balls?.length) mm.innings[i].overs.push({ bowler: mm.draft.bowler, balls: mm.draft.balls });
      mm.draft = null;
      mm.innings[i].closed = true;
    });
    afterInningsChange(true);
  };

  /* ---------- step 1: bowling team ---------- */
  if (!draft && !teamConfirmed) {
    return (
      <>{header}
        <div className="page">
          <Steps step={1} />
          <h2 className="section-title">{i === 0 ? '1st' : '2nd'} innings · Select the bowling team</h2>
          {i === 1 && <p className="muted">{batTeam?.name} need {vs.target} runs to win from {m.overs} overs.</p>}
          <div className="list">
            {[bowling, batting].map((id) => {
              const tm = getTeam(t, id);
              const ok = id === bowling;
              return (
                <button key={id} className={`card card-btn pick-team ${ok ? '' : 'disabled'}`} disabled={!ok} onClick={() => setTeamConfirmed(true)}>
                  <TeamBadge team={tm} size={44} />
                  <div className="grow">
                    <div className="card-title">{tm?.name}</div>
                    <div className="muted small">{ok ? 'Bowling this innings' : 'Batting this innings'}</div>
                  </div>
                  {ok && <span className="chev">›</span>}
                </button>
              );
            })}
          </div>
          <p className="footnote">The batting order follows the toss: {getTeam(t, m.tossWinner)?.name} chose to {m.tossDecision}.</p>
        </div>
      </>
    );
  }

  /* ---------- step 2: bowler ---------- */
  if (!draft) {
    const prev = inn.overs.at(-1)?.bowler;
    const oversBy = (id) => inn.overs.filter((o) => o.bowler === id).length;
    const bowl = new Map(bowlingCard(t, m, i).map((b) => [b.id, b]));
    const strict = (id) => (id === prev ? 'Bowled the last over' : oversBy(id) >= m.maxBowlerOvers ? 'Quota complete' : '');
    // Small local squads can run out of eligible bowlers: relax the quota, then the consecutive-over rule.
    const relaxed = bowlSquad.every((p) => strict(p.id));
    const blockReason = (id) => {
      if (!relaxed) return strict(id);
      const onlyPrev = bowlSquad.every((p) => p.id === prev);
      return id === prev && !onlyPrev ? 'Bowled the last over' : '';
    };
    return (
      <>{header}
        <div className="page">
          <Steps step={2} />
          <LiveStrip t={t} vs={vs} batTeam={batTeam} m={m} />
          <h2 className="section-title">Over {inn.overs.length + 1} · Select the bowler ({bowlTeam?.tag})</h2>
          {relaxed && <div className="notice">No bowler is eligible under the normal limits, so the per-bowler quota is relaxed.</div>}
          <div className="card list-card">
            {bowlSquad.map((p) => {
              const n = oversBy(p.id);
              const b = bowl.get(p.id);
              const reason = blockReason(p.id);
              return (
                <button
                  key={p.id}
                  className={`list-row ${reason ? 'disabled' : ''}`}
                  disabled={!!reason}
                  onClick={() => setDraft({ innings: i, bowler: p.id, balls: [], crease: creaseAfterInnings(inn) })}
                >
                  <span className="avatar">{p.name[0].toUpperCase()}</span>
                  <div className="grow">
                    <b>{p.name}</b>
                    <div className="muted small">
                      {reason || (b ? `${fmtOvers(b.balls)}-${b.maidens}-${b.runs}-${b.wkts} · Econ ${economy(b.runs, b.balls)}` : p.role || 'Player')}
                    </div>
                  </div>
                  <span className="muted small">{n}/{m.maxBowlerOvers} ov</span>
                </button>
              );
            })}
          </div>
          <EndInningsButton onClick={endInnings} />
        </div>
      </>
    );
  }

  /* ---------- step 3: ball by ball ---------- */
  const crease = draft.crease;
  const appeared = new Set();
  for (const b of vs.balls) {
    appeared.add(b.striker); appeared.add(b.nonStriker);
    if (b.wicket?.newBatter) appeared.add(b.wicket.newBatter);
  }
  if (crease.s) appeared.add(crease.s);
  if (crease.n) appeared.add(crease.n);
  const available = batSquad.filter((p) => !appeared.has(p.id));
  const needBatters = !vs.ended && (!crease.s || !crease.n);
  const overLegal = draft.balls.filter(isLegal).length;
  const overDone = overLegal >= 6 || vs.ended;
  const canBowl = !overDone && !needBatters;
  const batCard = new Map(battingCard(t, vm, i).map((b) => [b.id, b]));
  const bowlerFig = bowlingCard(t, vm, i).find((b) => b.id === draft.bowler);

  const addBall = (partial) => {
    const b = { type: 'legal', runs: 0, wicket: null, ...partial, striker: crease.s, nonStriker: crease.n };
    setDraft({ ...draft, balls: [...draft.balls, b], crease: applyBallToCrease(b) });
    setSheet(null);
  };

  const undoBall = () => {
    const last = draft.balls.at(-1);
    if (!last) return;
    setDraft({ ...draft, balls: draft.balls.slice(0, -1), crease: { s: last.striker, n: last.nonStriker } });
  };

  const submitOver = () => {
    update((tt) => {
      const mm = tt.matches.find((x) => x.id === m.id);
      mm.innings[i].overs.push({ bowler: draft.bowler, balls: draft.balls });
      mm.draft = null;
    });
    if (vs.ended) afterInningsChange(true);
    else toast(`Over ${inn.overs.length + 1} submitted · ${draft.balls.reduce((a, b) => a + ballTotal(b), 0)} runs`);
  };

  return (
    <>{header}
      <div className="page score-page">
        <LiveStrip t={t} vs={vs} batTeam={batTeam} m={m} />

        <div className="card bowler-line">
          <div>
            <div className="muted small">Over {inn.overs.length + 1} · Bowler ({bowlTeam?.tag})</div>
            <b>{pName(t, draft.bowler)}</b>
            {bowlerFig && <span className="muted small"> {fmtOvers(bowlerFig.balls)}-{bowlerFig.runs}-{bowlerFig.wkts}</span>}
          </div>
          {draft.balls.length === 0 && (
            <button className="btn small outline" onClick={() => setDraft(null)}>Change</button>
          )}
        </div>

        {needBatters ? (
          <div className="card stack">
            <b>{vs.started ? 'Select the next batter' : 'Select the opening batters'}</b>
            {!crease.s && (
              <Field label="On strike">
                <select value={openers.s} onChange={(e) => setOpeners({ ...openers, s: e.target.value })}>
                  <option value="">Choose…</option>
                  {available.filter((p) => p.id !== openers.n).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
            )}
            {!crease.n && (
              <Field label="Non-striker">
                <select value={openers.n} onChange={(e) => setOpeners({ ...openers, n: e.target.value })}>
                  <option value="">Choose…</option>
                  {available.filter((p) => p.id !== openers.s).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
            )}
            <button
              className="btn block"
              disabled={(!crease.s && !openers.s) || (!crease.n && !openers.n)}
              onClick={() => {
                setDraft({ ...draft, crease: { s: crease.s || openers.s, n: crease.n || openers.n } });
                setOpeners({ s: '', n: '' });
              }}
            >
              Confirm batters
            </button>
          </div>
        ) : (
          !vs.ended && (
            <div className="card">
              <div className="muted small strike-help">Who is facing this ball? Tap to change.</div>
              <div className="crease">
                {[crease.s, crease.n].map((id, k) => {
                  const c = batCard.get(id);
                  return (
                    <button
                      key={id}
                      className={`batter ${k === 0 ? 'on-strike' : ''}`}
                      disabled={overDone}
                      onClick={() => k === 1 && setDraft({ ...draft, crease: { s: crease.n, n: crease.s } })}
                    >
                      <span className="bat-icon">{k === 0 ? '🏏' : ''}</span>
                      <b>{pName(t, id)}</b>
                      <span>{c?.runs ?? 0} ({c?.balls ?? 0})</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )
        )}

        <div className="card">
          <div className="row between">
            <span className="muted small">This over · {overLegal}/6 legal balls</span>
            {draft.balls.length > 0 && <button className="link-btn" onClick={undoBall}>↶ Undo ball</button>}
          </div>
          <div className="balls big">
            {draft.balls.map((b, k) => (
              <span key={k} className={`ball ${ballClass(b)}`} title={`${pName(t, b.striker)} on strike`}>{ballLabel(b)}</span>
            ))}
            {Array.from({ length: Math.max(0, 6 - overLegal) }).map((_, k) => !vs.ended && <span key={`e${k}`} className="ball empty" />)}
          </div>
        </div>

        {overDone ? (
          <div className="stack">
            <div className="notice">
              {vs.ended ? (vs.chased ? 'Target reached!' : vs.allOut ? 'All out!' : 'Innings complete.') : 'Over complete.'} Submit the over to save it.
            </div>
            <button className="btn block big" onClick={submitOver}>Submit over</button>
          </div>
        ) : (
          <div className={`score-pad ${canBowl ? '' : 'locked'}`}>
            {[0, 1, 2, 3, 4, 5, 6].map((r) => (
              <button key={r} className={`pad-btn ${r === 4 ? 'four' : r === 6 ? 'six' : ''}`} disabled={!canBowl} onClick={() => addBall({ runs: r })}>
                {r === 0 ? <>•<small>dot</small></> : r}
              </button>
            ))}
            <button className="pad-btn wkt" disabled={!canBowl} onClick={() => setSheet({ kind: 'wicket' })}>W<small>wicket</small></button>
            {[['wd', 'Wd', 'wide'], ['nb', 'Nb', 'no ball'], ['b', 'B', 'byes'], ['lb', 'LB', 'leg byes']].map(([type, label, sub]) => (
              <button key={type} className="pad-btn extra" disabled={!canBowl} onClick={() => setSheet({ kind: 'extra', type })}>
                {label}<small>{sub}</small>
              </button>
            ))}
          </div>
        )}

        {!overDone && <EndInningsButton onClick={endInnings} />}
      </div>

      {sheet?.kind === 'extra' && <ExtraSheet type={sheet.type} onClose={() => setSheet(null)} onPick={(runs) => addBall({ type: sheet.type, runs })} />}
      {sheet?.kind === 'wicket' && (
        <WicketSheet
          t={t}
          crease={crease}
          bowler={draft.bowler}
          bowlSquad={bowlSquad}
          available={available}
          vs={vs}
          onClose={() => setSheet(null)}
          onSave={addBall}
        />
      )}
    </>
  );
}

function Steps({ step }) {
  return (
    <div className="steps">
      {['Bowling team', 'Bowler', 'Balls'].map((s, k) => (
        <span key={s} className={k + 1 === step ? 'active' : k + 1 < step ? 'done' : ''}>{k + 1}. {s}</span>
      ))}
    </div>
  );
}

function LiveStrip({ t, vs, batTeam, m }) {
  const left = vs.maxBalls - vs.legal;
  return (
    <div className="live-strip">
      <div className="row gap-s">
        <TeamBadge team={batTeam} size={30} />
        <span className="live-score">{vs.runs}/{vs.wkts}</span>
        <span className="muted-light">({fmtOvers(vs.legal)}/{m.overs} ov)</span>
      </div>
      <div className="live-sub">
        CRR {runRate(vs.runs, vs.legal)}
        {vs.target != null && (
          <> · Need {Math.max(0, vs.target - vs.runs)} off {left} · RRR {left ? (((vs.target - vs.runs) * 6) / left).toFixed(2) : '-'}</>
        )}
      </div>
    </div>
  );
}

function EndInningsButton({ onClick }) {
  return <button className="link-btn danger center-block" onClick={onClick}>End innings early</button>;
}

const EXTRA_OPTIONS = {
  wd: { title: 'Wide', help: '1 run penalty + any runs taken / boundary. Not a legal ball.', runs: [0, 1, 2, 3, 4], label: (r) => (r ? `Wd+${r}` : 'Wd') },
  nb: { title: 'No ball', help: '1 run penalty + runs off the bat (credited to the batter). Not a legal ball.', runs: [0, 1, 2, 3, 4, 5, 6], label: (r) => (r ? `Nb+${r}` : 'Nb') },
  b: { title: 'Byes', help: 'Runs taken without the bat touching the ball. Counts as a legal ball.', runs: [1, 2, 3, 4], label: (r) => `${r}B` },
  lb: { title: 'Leg byes', help: 'Runs taken off the body. Counts as a legal ball.', runs: [1, 2, 3, 4], label: (r) => `${r}LB` },
};

function ExtraSheet({ type, onClose, onPick }) {
  const o = EXTRA_OPTIONS[type];
  return (
    <Sheet open onClose={onClose} title={o.title}>
      <p className="muted small">{o.help}</p>
      <div className="score-pad small-pad">
        {o.runs.map((r) => (
          <button key={r} className="pad-btn extra" onClick={() => onPick(r)}>{o.label(r)}</button>
        ))}
      </div>
    </Sheet>
  );
}

function WicketSheet({ t, crease, bowler, bowlSquad, available, vs, onClose, onSave }) {
  const [kind, setKind] = useState('bowled');
  const [who, setWho] = useState('s');
  const [fielder, setFielder] = useState('');
  const [type, setType] = useState('legal');
  const [runs, setRuns] = useState(0);
  const [newBatter, setNewBatter] = useState('');
  const [err, setErr] = useState('');
  const wk = wicketKind(kind);

  const r = kind === 'runout' ? runs : 0;
  const total = ballTotal({ type, runs: r });
  const lastWicket = vs.wkts + 1 >= vs.maxWkts;
  const lastBall = isLegal({ type }) && vs.legal + 1 >= vs.maxBalls;
  const chased = vs.target != null && vs.runs + total >= vs.target;
  const needNew = !lastWicket && !lastBall && !chased && available.length > 0;

  const pickKind = (k) => {
    setKind(k);
    setType('legal');
    setRuns(0);
    setFielder('');
    if (k !== 'runout') setWho('s');
  };

  const save = () => {
    if (needNew && !newBatter) return setErr('Choose the incoming batter');
    onSave({
      type,
      runs: r,
      wicket: {
        kind,
        outId: who === 'n' ? crease.n : crease.s,
        fielder: wk.fielder && fielder ? fielder : null,
        newBatter: needNew ? newBatter : null,
      },
    });
  };

  return (
    <Sheet open onClose={onClose} title="Wicket" footer={<button className="btn block danger-solid" onClick={save}>Confirm wicket</button>}>
      <div className="stack">
        <Field label="How out?">
          <div className="chips wrap">
            {WICKET_KINDS.map((w) => (
              <button key={w.k} type="button" className={`chip ${kind === w.k ? 'active' : ''}`} onClick={() => pickKind(w.k)}>{w.label}</button>
            ))}
          </div>
        </Field>
        {kind === 'runout' && (
          <Field label="Who is out?">
            <Segmented value={who} onChange={setWho} options={[{ value: 's', label: `${pName(t, crease.s)} (striker)` }, { value: 'n', label: `${pName(t, crease.n)}` }]} />
          </Field>
        )}
        {wk.types.length > 1 && (
          <Field label="Delivery">
            <Segmented
              value={type}
              onChange={setType}
              options={wk.types.map((v) => ({ value: v, label: v === 'legal' ? 'Legal ball' : v === 'wd' ? 'Wide' : 'No ball' }))}
            />
          </Field>
        )}
        {kind === 'runout' && (
          <Field label="Runs completed before the run out">
            <Segmented value={runs} onChange={setRuns} options={[0, 1, 2, 3].map((v) => ({ value: v, label: String(v) }))} />
          </Field>
        )}
        {wk.fielder && (
          <Field label={kind === 'stumped' ? 'Wicket-keeper' : 'Fielder (optional)'}>
            <select value={fielder} onChange={(e) => setFielder(e.target.value)}>
              <option value="">—</option>
              {bowlSquad.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === bowler ? ' (bowler)' : ''}{p.role === 'Wicket-keeper' ? ' (wk)' : ''}</option>)}
            </select>
          </Field>
        )}
        {needNew ? (
          <Field label="Incoming batter">
            <select value={newBatter} onChange={(e) => { setNewBatter(e.target.value); setErr(''); }}>
              <option value="">Choose…</option>
              {available.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        ) : (
          <div className="notice">{lastWicket ? 'This is the last wicket – the innings will end (all out).' : 'The innings ends on this ball.'}</div>
        )}
        {err && <div className="error">{err}</div>}
      </div>
    </Sheet>
  );
}
