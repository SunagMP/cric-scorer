import { pointsTable } from '../cricket.js';
import { go } from '../router.js';
import { Empty, TeamBadge } from '../ui.jsx';

export default function PointsTable({ t, base }) {
  const rows = pointsTable(t);
  if (!rows.length) return <div className="page"><Empty icon="📋" title="No teams yet" text="The points table appears once teams are added." /></div>;
  return (
    <div className="page">
      <h2 className="section-title">Points table</h2>
      <div className="card table-card">
        <table className="pts-table">
          <thead>
            <tr>
              <th className="left">Team</th>
              <th>P</th>
              <th>W</th>
              <th>L</th>
              <th title="Tied / No result">T/NR</th>
              <th title="Run difference (runs scored − runs conceded)">RD</th>
              <th title="Net run rate">NRR</th>
              <th>Pts</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.team.id} onClick={() => go(`${base}/team/${r.team.id}`)}>
                <td className="left">
                  <div className="row gap-s">
                    <span className="rank">{i + 1}</span>
                    <TeamBadge team={r.team} size={26} />
                    <span className="team-cell">{r.team.tag}</span>
                  </div>
                </td>
                <td>{r.p}</td>
                <td>{r.w}</td>
                <td>{r.l}</td>
                <td>{r.tie + r.nr}</td>
                <td className={r.rd > 0 ? 'pos' : r.rd < 0 ? 'neg' : ''}>{r.rd > 0 ? `+${r.rd}` : r.rd}</td>
                <td className={r.nrr > 0 ? 'pos' : r.nrr < 0 ? 'neg' : ''}>{r.nrr >= 0 ? '+' : ''}{r.nrr.toFixed(3)}</td>
                <td><b>{r.pts}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="footnote">
        Win = 2 pts, Tie / No result = 1 pt. Ranked by points, then net run rate (NRR), then run difference (RD).
        A side bowled out counts as having faced its full overs for NRR. Only completed or abandoned matches count.
      </p>
    </div>
  );
}
