import { useMemo, useState } from 'react';
import { PLAYER_ROLES, playerInvolved, playerStats, teamPlayers, uid } from '../cricket.js';
import { go } from '../router.js';
import { Empty, Field, Header, Sheet, TeamBadge, toast } from '../ui.jsx';
import { TeamForm } from './Teams.jsx';

export default function TeamDetail({ t, update, isOrg, base, team }) {
  const [editTeam, setEditTeam] = useState(false);
  const [player, setPlayer] = useState(null); // null | {} (new) | player
  const players = teamPlayers(t, team.id);
  const stats = useMemo(() => new Map(playerStats(t).map((s) => [s.player.id, s])), [t]);
  const inMatches = t.matches.some((m) => m.teamA === team.id || m.teamB === team.id);

  const deleteTeam = () => {
    if (inMatches) return toast('This team has matches. Delete those matches first.');
    if (!window.confirm(`Delete ${team.name} and its ${players.length} player(s)?`)) return;
    update((tt) => {
      tt.teams = tt.teams.filter((x) => x.id !== team.id);
      tt.players = tt.players.filter((p) => p.teamId !== team.id);
    });
    go(`${base}/teams`);
  };

  const sorted = [...players].sort((a, b) => (b.id === team.captainId) - (a.id === team.captainId));

  return (
    <>
      <Header title={team.name} subtitle={`${team.tag} · ${players.length} players`} onBack={() => go(`${base}/teams`)} />
      <div className="page">
        <div className="card team-hero">
          <TeamBadge team={team} size={56} />
          <div className="grow">
            <div className="card-title big">{team.name}</div>
            <div className="muted small">Tag {team.tag}</div>
          </div>
          {isOrg && (
            <div className="col gap-s">
              <button className="btn small outline" onClick={() => setEditTeam(true)}>Edit</button>
              <button className="btn small outline danger" onClick={deleteTeam}>Delete</button>
            </div>
          )}
        </div>

        <div className="page-head">
          <h2 className="section-title">Squad</h2>
          {isOrg && <button className="btn small" onClick={() => setPlayer({})}>+ Add player</button>}
        </div>

        {players.length === 0 ? (
          <Empty icon="🧍" title="No players yet" text={isOrg ? 'Add players to this team. A team needs at least 2 to play.' : 'No players added yet.'} />
        ) : (
          <div className="card list-card">
            {sorted.map((p) => {
              const s = stats.get(p.id);
              return (
                <button
                  key={p.id}
                  className="list-row"
                  onClick={() => isOrg && setPlayer(p)}
                  style={{ cursor: isOrg ? 'pointer' : 'default' }}
                >
                  <span className="avatar">{p.name.slice(0, 1).toUpperCase()}</span>
                  <div className="grow">
                    <div className="row gap-s">
                      <b>{p.name}</b>
                      {team.captainId === p.id && <span className="pill cap">C</span>}
                    </div>
                    <div className="muted small">{p.role || 'Player'}</div>
                  </div>
                  <div className="mini-stats">
                    <span><b>{s?.runs ?? 0}</b> R</span>
                    <span><b>{s?.wkts ?? 0}</b> W</span>
                  </div>
                  {isOrg && <span className="chev">›</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {editTeam && (
        <TeamForm
          t={t}
          team={team}
          onClose={() => setEditTeam(false)}
          onSave={(patch) => {
            update((tt) => Object.assign(tt.teams.find((x) => x.id === team.id), patch));
            setEditTeam(false);
            toast('Team updated');
          }}
        />
      )}
      {player && (
        <PlayerForm
          t={t}
          team={team}
          player={player.id ? player : null}
          onClose={() => setPlayer(null)}
          update={update}
        />
      )}
    </>
  );
}

function PlayerForm({ t, team, player, onClose, update }) {
  const [name, setName] = useState(player?.name ?? '');
  const [role, setRole] = useState(player?.role ?? 'Batter');
  const [captain, setCaptain] = useState(player ? team.captainId === player.id : !team.captainId);
  const [err, setErr] = useState('');

  const submit = (e) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return setErr('Enter a name');
    const clash = teamPlayers(t, team.id).find((p) => p.id !== player?.id && p.name.toLowerCase() === n.toLowerCase());
    if (clash) return setErr('This team already has a player with that name');
    const id = player?.id ?? uid();
    update((tt) => {
      if (player) Object.assign(tt.players.find((p) => p.id === id), { name: n, role });
      else tt.players.push({ id, teamId: team.id, name: n, role });
      const tm = tt.teams.find((x) => x.id === team.id);
      if (captain) tm.captainId = id;
      else if (tm.captainId === id) tm.captainId = null;
    });
    toast(player ? 'Player updated' : `${n} added`);
    if (player) onClose();
    else {
      // keep the sheet open for quick entry of the next player
      setName('');
      setCaptain(false);
      setErr('');
    }
  };

  const remove = () => {
    if (playerInvolved(t, player.id)) return setErr('This player has match records and cannot be deleted.');
    if (!window.confirm(`Remove ${player.name} from ${team.name}?`)) return;
    update((tt) => {
      tt.players = tt.players.filter((p) => p.id !== player.id);
      const tm = tt.teams.find((x) => x.id === team.id);
      if (tm.captainId === player.id) tm.captainId = null;
    });
    onClose();
  };

  return (
    <Sheet open onClose={onClose} title={player ? 'Edit player' : `Add player to ${team.tag}`}>
      <form className="stack" onSubmit={submit}>
        <Field label="Player name">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rahul" autoFocus maxLength={40} />
        </Field>
        <Field label="Role">
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            {PLAYER_ROLES.map((r) => <option key={r}>{r}</option>)}
          </select>
        </Field>
        <label className="check-row">
          <input type="checkbox" checked={captain} onChange={(e) => setCaptain(e.target.checked)} />
          <span>Make captain of {team.name}</span>
        </label>
        {err && <div className="error">{err}</div>}
        <button className="btn block" type="submit">{player ? 'Save' : 'Add player'}</button>
        {player && <button type="button" className="btn block outline danger" onClick={remove}>Remove player</button>}
        {!player && <p className="muted small center">The sheet stays open so you can add the next player.</p>}
      </form>
    </Sheet>
  );
}
