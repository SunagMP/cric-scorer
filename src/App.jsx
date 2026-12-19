import { useState } from 'react';
import { go, useRoute } from './router.js';
import { getRole, setRole, useStore, useTournament } from './store.jsx';
import { BottomNav, Empty, Header, MenuButton, Toaster } from './ui.jsx';
import Home from './screens/Home.jsx';
import RoleSelect from './screens/RoleSelect.jsx';
import TournamentMenu from './screens/TournamentMenu.jsx';
import Matches from './screens/Matches.jsx';
import MatchDetail from './screens/MatchDetail.jsx';
import ScoreMatch from './screens/ScoreMatch.jsx';
import Teams from './screens/Teams.jsx';
import TeamDetail from './screens/TeamDetail.jsx';
import PointsTable from './screens/PointsTable.jsx';
import Stats from './screens/Stats.jsx';
import DataBackup from './screens/DataBackup.jsx';
import { useGithub } from './screens/GithubCard.jsx';

export default function App() {
  const route = useRoute();
  return (
    <div className="app">
      {route[0] === 't' && route[1] ? (
        <TournamentShell key={route[1]} id={route[1]} rest={route.slice(2)} />
      ) : route[0] === 'data' ? (
        <DataBackup />
      ) : (
        <Home />
      )}
      <Toaster />
    </div>
  );
}

const TABS = ['matches', 'teams', 'table', 'stats'];

function TournamentShell({ id, rest }) {
  const [t, update] = useTournament(id);
  const { deleteTournament, ready } = useStore();
  const [, force] = useState(0);
  const [menu, setMenu] = useState(false);
  const gh = useGithub();

  if (!t && !ready) return null; // still loading saved data
  if (!t) {
    return (
      <>
        <Header title="Not found" onBack={() => go('/')} />
        <Empty
          title="Tournament not found"
          text="It may have been deleted, or it was created on another device. Ask the organizer for the data file and import it on the home screen."
          action={<button className="btn" onClick={() => go('/')}>Go home</button>}
        />
      </>
    );
  }

  const role = getRole(t);
  const changeRole = (r) => {
    setRole(t, r);
    force((x) => x + 1);
  };

  if (!role) return <RoleSelect t={t} onRole={changeRole} update={update} />;

  const isOrg = role === 'organizer';
  const base = `/t/${t.id}`;
  const [section, a, b] = rest;
  const props = { t, update, isOrg, base };
  let content;
  let tab = section;
  let showNav = true;

  if (section === 'match' && a) {
    tab = 'matches';
    const m = t.matches.find((x) => x.id === a);
    if (!m) content = <Missing what="Match" back={`${base}/matches`} />;
    else if (b === 'score') {
      showNav = false;
      content = isOrg ? <ScoreMatch {...props} m={m} /> : <Missing what="Page" back={`${base}/match/${m.id}`} />;
    } else content = <MatchDetail {...props} m={m} />;
  } else if (section === 'team' && a) {
    tab = 'teams';
    const team = t.teams.find((x) => x.id === a);
    content = team ? <TeamDetail {...props} team={team} /> : <Missing what="Team" back={`${base}/teams`} />;
  } else {
    if (!TABS.includes(tab)) tab = 'matches';
    const Screen = { matches: Matches, teams: Teams, table: PointsTable, stats: Stats }[tab];
    content = (
      <>
        <Header
          title={t.name}
          subtitle={
            <>
              <span className={`role-chip ${isOrg ? 'org' : ''}`}>{isOrg ? 'Organizer' : 'Viewer'}</span>
              {t.location && <span className="muted-light">{t.location}</span>}
            </>
          }
          onBack={() => go('/')}
          right={<MenuButton onClick={() => setMenu(true)} />}
        />
        {isOrg && !gh.configured && (
          <button className="banner sync-banner" onClick={() => go('/data')}>
            <b>Your changes are only on this phone</b>
            <span>GitHub access isn't set up here, so other phones won't see updates. Tap to set it up.</span>
          </button>
        )}
        <Screen {...props} />
        <TournamentMenu
          open={menu}
          onClose={() => setMenu(false)}
          {...props}
          onSwitchRole={() => {
            setMenu(false);
            changeRole(null);
          }}
          onDelete={() => {
            setMenu(false);
            setRole(t, null);
            deleteTournament(t.id);
            go('/');
          }}
        />
      </>
    );
  }

  return (
    <>
      <main className={showNav ? 'with-nav' : ''}>{content}</main>
      {showNav && <BottomNav base={base} active={tab} />}
    </>
  );
}

function Missing({ what, back }) {
  return (
    <>
      <Header title={`${what} not found`} onBack={() => go(back)} />
      <Empty title={`${what} not found`} text="It may have been deleted." action={<button className="btn" onClick={() => go(back)}>Go back</button>} />
    </>
  );
}
