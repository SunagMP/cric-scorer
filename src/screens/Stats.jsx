import { useMemo, useState } from 'react';
import { fmtOvers, getTeam, playerStats } from '../cricket.js';
import { Empty, TeamBadge } from '../ui.jsx';

const FILTERS = [
  {
    k: 'runs', label: 'Most runs', unit: 'Runs',
    pick: (s) => s.inns > 0,
    sort: (a, b) => b.runs - a.runs || (b.sr ?? 0) - (a.sr ?? 0),
    value: (s) => s.runs,
    sub: (s) => `${s.inns} inn · ${s.balls} balls · SR ${s.sr?.toFixed(1) ?? '-'} · HS ${s.hs}${s.hsNotOut ? '*' : ''}`,
  },
  {
    k: 'wkts', label: 'Most wickets', unit: 'Wkts',
    pick: (s) => s.bBalls > 0,
    sort: (a, b) => b.wkts - a.wkts || (a.econ ?? 99) - (b.econ ?? 99),
    value: (s) => s.wkts,
    sub: (s) => `${s.played} mat · ${fmtOvers(s.bBalls)} ov · ${s.bRuns} runs · Econ ${s.econ?.toFixed(2) ?? '-'}`,
  },
  {
    k: 'sixes', label: "Most 6's", unit: '6s',
    pick: (s) => s.sixes > 0,
    sort: (a, b) => b.sixes - a.sixes || b.runs - a.runs,
    value: (s) => s.sixes,
    sub: (s) => `${s.runs} runs · ${s.fours} fours`,
  },
  {
    k: 'fours', label: "Most 4's", unit: '4s',
    pick: (s) => s.fours > 0,
    sort: (a, b) => b.fours - a.fours || b.runs - a.runs,
    value: (s) => s.fours,
    sub: (s) => `${s.runs} runs · ${s.sixes} sixes`,
  },
  {
    k: 'dots', label: 'Most dots', unit: 'Dots',
    pick: (s) => s.bBalls > 0,
    sort: (a, b) => b.dots - a.dots || (a.econ ?? 99) - (b.econ ?? 99),
    value: (s) => s.dots,
    sub: (s) => `${s.played} mat · ${fmtOvers(s.bBalls)} ov · ${s.bBalls ? Math.round((s.dots * 100) / s.bBalls) : 0}% dot balls`,
  },
  {
    k: 'avg', label: 'Best batting avg', unit: 'Avg',
    pick: (s) => s.outs > 0,
    sort: (a, b) => b.avg - a.avg || b.runs - a.runs,
    value: (s) => s.avg.toFixed(2),
    sub: (s) => `${s.runs} runs · ${s.inns} inn · ${s.outs} out`,
    note: 'Batting average = runs ÷ times out. Players who have not been dismissed yet are not ranked.',
  },
];

export default function Stats({ t }) {
  const [k, setK] = useState('runs');
  const all = useMemo(() => playerStats(t), [t]);
  const f = FILTERS.find((x) => x.k === k);
  const rows = all.filter(f.pick).sort(f.sort);

  return (
    <div className="page">
      <h2 className="section-title">Player stats</h2>
      <div className="chips" role="tablist">
        {FILTERS.map((x) => (
          <button key={x.k} role="tab" aria-selected={k === x.k} className={`chip ${k === x.k ? 'active' : ''}`} onClick={() => setK(x.k)}>
            {x.label}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <Empty icon="📊" title="No stats yet" text="Stats fill in as overs are scored." />
      ) : (
        <div className="card list-card">
          {rows.map((s, i) => {
            const tm = getTeam(t, s.player.teamId);
            return (
              <div key={s.player.id} className={`list-row stat-row ${i === 0 ? 'top' : ''}`}>
                <span className="rank">{i + 1}</span>
                <TeamBadge team={tm} size={32} />
                <div className="grow">
                  <b>{s.player.name}</b>
                  <div className="muted small">{tm?.tag} · {f.sub(s)}</div>
                </div>
                <div className="stat-value">
                  <b>{f.value(s)}</b>
                  <span>{f.unit}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {f.note && <p className="footnote">{f.note}</p>}
    </div>
  );
}
