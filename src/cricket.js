// Cricket rules engine. Everything (scores, scorecards, results, points table,
// player stats) is derived from the ball-by-ball record stored on each match.
//
// Ball shape:
//   { type: 'legal' | 'wd' | 'nb' | 'b' | 'lb',
//     runs: number,           // legal/nb: runs off the bat; wd: extra runs beyond the 1-run penalty; b/lb: byes
//     striker, nonStriker,    // player ids at the crease when the ball was bowled
//     wicket: null | { kind, outId, fielder, newBatter } }
// Over shape:    { bowler, balls: Ball[] }
// Innings shape: { overs: Over[], closed: boolean }

export const uid = () =>
  Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);

/* ---------- passkey ---------- */

// Not real security (there's no server); it just keeps the passkey out of plain sight
// in storage and in exported files. Passkeys are not case-sensitive.
export function hashPass(raw) {
  const s = 'crick-tracker|' + String(raw).trim().toUpperCase();
  let h1 = 0x811c9dc5;
  let h2 = 0x9747b28c;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519);
    h2 ^= h2 >>> 15;
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export function genPasskey(len = 6) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = crypto.getRandomValues(new Uint32Array(len));
  return Array.from(arr, (x) => chars[x % chars.length]).join('');
}

export const TEAM_COLORS = [
  '#0b7a43', '#1d4ed8', '#b91c1c', '#7c3aed', '#c2410c',
  '#0e7490', '#be185d', '#4d7c0f', '#a16207', '#334155',
];

export const PLAYER_ROLES = ['Batter', 'Bowler', 'All-rounder', 'Wicket-keeper'];

/* ---------- wickets ---------- */

export const WICKET_KINDS = [
  { k: 'bowled', label: 'Bowled', bowler: true, fielder: false, types: ['legal'] },
  { k: 'caught', label: 'Caught', bowler: true, fielder: true, types: ['legal'] },
  { k: 'lbw', label: 'LBW', bowler: true, fielder: false, types: ['legal'] },
  { k: 'stumped', label: 'Stumped', bowler: true, fielder: true, types: ['legal', 'wd'] },
  { k: 'runout', label: 'Run out', bowler: false, fielder: true, types: ['legal', 'wd', 'nb'] },
  { k: 'hitwicket', label: 'Hit wicket', bowler: true, fielder: false, types: ['legal'] },
];
export const wicketKind = (k) => WICKET_KINDS.find((w) => w.k === k);
export const creditsBowler = (w) => !!w && w.kind !== 'runout';

/* ---------- per-ball accounting ---------- */

export const isLegal = (b) => b.type === 'legal' || b.type === 'b' || b.type === 'lb';
export const ballTotal = (b) => (b.type === 'wd' || b.type === 'nb' ? 1 + b.runs : b.runs);
export const bowlerRuns = (b) =>
  b.type === 'legal' ? b.runs : b.type === 'wd' || b.type === 'nb' ? 1 + b.runs : 0;
export const batRuns = (b) => (b.type === 'legal' || b.type === 'nb' ? b.runs : 0);
export const isBowlerDot = (b) => isLegal(b) && bowlerRuns(b) === 0;

export function ballLabel(b) {
  let s;
  switch (b.type) {
    case 'wd': s = b.runs ? `Wd+${b.runs}` : 'Wd'; break;
    case 'nb': s = b.runs ? `Nb+${b.runs}` : 'Nb'; break;
    case 'b': s = `${b.runs}B`; break;
    case 'lb': s = `${b.runs}LB`; break;
    default: s = b.runs === 0 ? '•' : String(b.runs);
  }
  if (b.wicket) s = b.type === 'legal' && b.runs === 0 ? 'W' : `${s} W`;
  return s;
}

export function ballClass(b) {
  if (b.wicket) return 'ball-w';
  if (b.type === 'wd' || b.type === 'nb') return 'ball-x';
  if (b.type === 'legal' && b.runs === 6) return 'ball-6';
  if (b.type === 'legal' && b.runs === 4) return 'ball-4';
  if (isLegal(b) && ballTotal(b) === 0) return 'ball-0';
  return '';
}

/* ---------- formatting ---------- */

export const fmtOvers = (balls) => (balls % 6 ? `${Math.floor(balls / 6)}.${balls % 6}` : `${balls / 6}`);
export const strikeRate = (r, b) => (b ? ((r * 100) / b).toFixed(1) : '-');
export const economy = (r, balls) => (balls ? ((r * 6) / balls).toFixed(2) : '-');
export const runRate = (r, balls) => (balls ? ((r * 6) / balls).toFixed(2) : '0.00');

/* ---------- lookups ---------- */

export const getTeam = (t, id) => t.teams.find((x) => x.id === id);
export const getPlayer = (t, id) => t.players.find((p) => p.id === id);
export const pName = (t, id) => getPlayer(t, id)?.name ?? 'Unknown';
export const teamPlayers = (t, teamId) => t.players.filter((p) => p.teamId === teamId);
export const otherTeam = (m, id) => (id === m.teamA ? m.teamB : m.teamA);

export function battingOrder(m) {
  const first = m.tossDecision === 'bat' ? m.tossWinner : otherTeam(m, m.tossWinner);
  return [first, otherTeam(m, first)];
}

export function inningsTeams(m, i) {
  const [a, b] = battingOrder(m);
  return i === 0 ? { batting: a, bowling: b } : { batting: b, bowling: a };
}

export const flatBalls = (inn) =>
  inn ? inn.overs.flatMap((o, oi) => o.balls.map((b) => ({ ...b, bowler: o.bowler, over: oi }))) : [];

/** Returns a copy of the match with the unsubmitted over appended to innings i. */
export function withDraft(m, i, draft) {
  if (!draft) return m;
  return {
    ...m,
    innings: m.innings.map((inn, k) =>
      k === i ? { ...inn, overs: [...inn.overs, { bowler: draft.bowler, balls: draft.balls }] } : inn,
    ),
  };
}

/* ---------- innings & match ---------- */

export function inningsSummary(t, m, i) {
  const { batting, bowling } = inningsTeams(m, i);
  const inn = m.innings?.[i];
  const balls = flatBalls(inn);
  let runs = 0, wkts = 0, legal = 0;
  const extras = { wd: 0, nb: 0, b: 0, lb: 0 };
  for (const b of balls) {
    runs += ballTotal(b);
    if (isLegal(b)) legal++;
    if (b.wicket) wkts++;
    if (b.type === 'wd') extras.wd += 1 + b.runs;
    else if (b.type === 'nb') extras.nb += 1;
    else if (b.type === 'b') extras.b += b.runs;
    else if (b.type === 'lb') extras.lb += b.runs;
  }
  const squad = teamPlayers(t, batting).length;
  const maxWkts = Math.max(1, squad - 1); // all out when only one batter is left
  const maxBalls = m.overs * 6;
  const target = i === 1 ? inningsSummary(t, m, 0).runs + 1 : null;
  const allOut = wkts >= maxWkts;
  const chased = target != null && runs >= target;
  const ended = !!inn && (!!inn.closed || allOut || legal >= maxBalls || chased);
  return {
    i, batting, bowling, runs, wkts, legal, extras,
    extrasTotal: extras.wd + extras.nb + extras.b + extras.lb,
    maxWkts, maxBalls, target, allOut, chased, ended,
    started: balls.length > 0, balls,
  };
}

export function matchInfo(t, m) {
  const s0 = inningsSummary(t, m, 0);
  const s1 = inningsSummary(t, m, 1);
  const out = { state: 'upcoming', current: 0, s: [s0, s1], result: '', winner: null, tie: false };
  if (m.abandoned) {
    out.state = 'abandoned';
    out.current = null;
    out.result = 'Match abandoned – no result';
    return out;
  }
  if (!s0.started && !m.draft?.balls?.length && !m.innings?.[0]?.closed) return out;
  if (!s0.ended) { out.state = 'live'; out.current = 0; return out; }
  if (!s1.ended) { out.state = 'live'; out.current = 1; return out; }
  out.state = 'completed';
  out.current = null;
  const name = (id) => getTeam(t, id)?.name ?? 'Team';
  if (s1.runs >= s1.target) {
    const w = s1.maxWkts - s1.wkts;
    out.winner = s1.batting;
    out.result = `${name(s1.batting)} won by ${w} wicket${w === 1 ? '' : 's'}`;
  } else if (s0.runs > s1.runs) {
    const r = s0.runs - s1.runs;
    out.winner = s0.batting;
    out.result = `${name(s0.batting)} won by ${r} run${r === 1 ? '' : 's'}`;
  } else {
    out.tie = true;
    out.result = 'Match tied';
  }
  return out;
}

/** One-line status text for a match (used in lists and headers). */
export function statusText(t, m, info = matchInfo(t, m)) {
  const name = (id) => getTeam(t, id)?.name ?? 'Team';
  if (info.state === 'completed' || info.state === 'abandoned') return info.result;
  if (info.state === 'upcoming') {
    return `${name(m.tossWinner)} won the toss and chose to ${m.tossDecision === 'bat' ? 'bat' : 'bowl'}`;
  }
  const s = info.s[info.current];
  if (info.current === 1) {
    const need = s.target - s.runs;
    const left = s.maxBalls - s.legal;
    if (!s.started) return `Innings break · ${name(s.batting)} need ${s.target} to win`;
    return `${name(s.batting)} need ${need} run${need === 1 ? '' : 's'} from ${left} ball${left === 1 ? '' : 's'}`;
  }
  return `${name(m.tossWinner)} won the toss and chose to ${m.tossDecision === 'bat' ? 'bat' : 'bowl'}`;
}

/* ---------- crease tracking ---------- */

export function applyBallToCrease(b) {
  let s = b.striker;
  let n = b.nonStriker;
  if (b.runs % 2 === 1) [s, n] = [n, s]; // batters crossed an odd number of times
  if (b.wicket) {
    const nb = b.wicket.newBatter || null;
    if (b.wicket.outId === s) s = nb;
    else if (b.wicket.outId === n) n = nb;
  }
  return { s, n };
}

/** Who is at the crease (and on strike) at the start of the next over. */
export function creaseAfterInnings(inn) {
  let c = { s: null, n: null };
  for (const o of inn?.overs ?? []) {
    for (const b of o.balls) c = applyBallToCrease(b);
    if (o.balls.filter(isLegal).length >= 6) c = { s: c.n, n: c.s }; // change ends after the over
  }
  return c;
}

/* ---------- scorecards ---------- */

export function battingCard(t, m, i) {
  const balls = flatBalls(m.innings?.[i]);
  const map = new Map();
  const order = [];
  const ensure = (id) => {
    if (!id) return null;
    if (!map.has(id)) {
      map.set(id, { id, runs: 0, balls: 0, fours: 0, sixes: 0, out: null });
      order.push(id);
    }
    return map.get(id);
  };
  for (const b of balls) {
    const st = ensure(b.striker);
    ensure(b.nonStriker);
    if (st) {
      if (b.type !== 'wd') st.balls++;
      const r = batRuns(b);
      st.runs += r;
      if (r === 4) st.fours++;
      if (r === 6) st.sixes++;
    }
    if (b.wicket) {
      const o = ensure(b.wicket.outId);
      if (o) o.out = { ...b.wicket, bowler: b.bowler };
      ensure(b.wicket.newBatter);
    }
  }
  return order.map((id) => map.get(id));
}

export function bowlingCard(t, m, i) {
  const inn = m.innings?.[i];
  const map = new Map();
  const order = [];
  for (const o of inn?.overs ?? []) {
    if (!map.has(o.bowler)) {
      map.set(o.bowler, { id: o.bowler, balls: 0, runs: 0, wkts: 0, dots: 0, maidens: 0, wd: 0, nb: 0 });
      order.push(o.bowler);
    }
    const r = map.get(o.bowler);
    let overRuns = 0, overLegal = 0;
    for (const b of o.balls) {
      const br = bowlerRuns(b);
      overRuns += br;
      r.runs += br;
      if (isLegal(b)) { r.balls++; overLegal++; }
      if (isBowlerDot(b)) r.dots++;
      if (b.type === 'wd') r.wd++;
      if (b.type === 'nb') r.nb++;
      if (creditsBowler(b.wicket)) r.wkts++;
    }
    if (overLegal >= 6 && overRuns === 0) r.maidens++;
  }
  return order.map((id) => map.get(id));
}

export function dismissalText(t, out) {
  if (!out) return 'not out';
  const bw = pName(t, out.bowler);
  const f = out.fielder ? pName(t, out.fielder) : null;
  switch (out.kind) {
    case 'bowled': return `b ${bw}`;
    case 'caught':
      if (out.fielder && out.fielder === out.bowler) return `c & b ${bw}`;
      return f ? `c ${f} b ${bw}` : `c ? b ${bw}`;
    case 'lbw': return `lbw b ${bw}`;
    case 'stumped': return f ? `st ${f} b ${bw}` : `st b ${bw}`;
    case 'runout': return f ? `run out (${f})` : 'run out';
    case 'hitwicket': return `hit wicket b ${bw}`;
    default: return 'out';
  }
}

/* ---------- tournament aggregates ---------- */

export function pointsTable(t) {
  const rows = new Map(
    t.teams.map((tm) => [tm.id, { team: tm, p: 0, w: 0, l: 0, tie: 0, nr: 0, pts: 0, rf: 0, bf: 0, ra: 0, bb: 0 }]),
  );
  for (const m of t.matches) {
    const info = matchInfo(t, m);
    const A = rows.get(m.teamA);
    const B = rows.get(m.teamB);
    if (!A || !B) continue;
    if (info.state === 'abandoned') {
      for (const r of [A, B]) { r.p++; r.nr++; r.pts += 1; }
      continue;
    }
    if (info.state !== 'completed') continue;
    for (const s of info.s) {
      // Net run rate: a side bowled out is counted as having faced its full quota of overs.
      const ballsUsed = s.allOut ? s.maxBalls : s.legal;
      const bat = rows.get(s.batting);
      const bowl = rows.get(s.bowling);
      bat.rf += s.runs; bat.bf += ballsUsed;
      bowl.ra += s.runs; bowl.bb += ballsUsed;
    }
    A.p++; B.p++;
    if (info.tie) { A.tie++; B.tie++; A.pts += 1; B.pts += 1; }
    else {
      const win = rows.get(info.winner);
      const lose = info.winner === m.teamA ? B : A;
      win.w++; win.pts += 2; lose.l++;
    }
  }
  return [...rows.values()]
    .map((r) => ({
      ...r,
      rd: r.rf - r.ra,
      nrr: r.bf && r.bb ? (r.rf * 6) / r.bf - (r.ra * 6) / r.bb : 0,
    }))
    .sort((a, b) => b.pts - a.pts || b.nrr - a.nrr || b.rd - a.rd || a.team.name.localeCompare(b.team.name));
}

export function playerStats(t) {
  const stats = new Map(
    t.players.map((p) => [p.id, {
      player: p, matches: new Set(),
      inns: 0, runs: 0, balls: 0, fours: 0, sixes: 0, outs: 0, hs: 0, hsNotOut: false,
      bBalls: 0, bRuns: 0, wkts: 0, dots: 0,
    }]),
  );
  for (const m of t.matches) {
    if (m.abandoned) continue;
    for (const i of [0, 1]) {
      for (const e of battingCard(t, m, i)) {
        const s = stats.get(e.id);
        if (!s) continue;
        s.matches.add(m.id);
        s.inns++;
        s.runs += e.runs; s.balls += e.balls; s.fours += e.fours; s.sixes += e.sixes;
        if (e.out) s.outs++;
        if (e.runs > s.hs || (e.runs === s.hs && !e.out)) { s.hs = e.runs; s.hsNotOut = !e.out; }
      }
      for (const e of bowlingCard(t, m, i)) {
        const s = stats.get(e.id);
        if (!s) continue;
        s.matches.add(m.id);
        s.bBalls += e.balls; s.bRuns += e.runs; s.wkts += e.wkts; s.dots += e.dots;
      }
    }
  }
  return [...stats.values()].map((s) => ({
    ...s,
    played: s.matches.size,
    avg: s.outs ? s.runs / s.outs : null,
    sr: s.balls ? (s.runs * 100) / s.balls : null,
    econ: s.bBalls ? (s.bRuns * 6) / s.bBalls : null,
  }));
}

/** True when a player appears anywhere in the ball-by-ball record. */
export function playerInvolved(t, playerId) {
  return t.matches.some((m) =>
    [...(m.innings ?? []), m.draft ? { overs: [{ bowler: m.draft.bowler, balls: m.draft.balls }] } : null]
      .filter(Boolean)
      .some((inn) =>
        inn.overs.some(
          (o) =>
            o.bowler === playerId ||
            o.balls.some(
              (b) =>
                b.striker === playerId || b.nonStriker === playerId ||
                b.wicket?.outId === playerId || b.wicket?.fielder === playerId || b.wicket?.newBatter === playerId,
            ),
        ),
      ),
  );
}
