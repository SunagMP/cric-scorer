# Crick Tracker

A mobile-first React app for running a local cricket tournament: teams, players, matches,
ball-by-ball scoring, scorecards, points table and player stats.
No backend and no database: everything is saved in the browser's localStorage.

## Run

```
npm install
npm run dev      # http://localhost:5173 (also reachable from a phone on the same Wi-Fi)
npm run build    # static files in dist/ — host anywhere (GitHub Pages, Netlify, a USB stick)
```

## Flow

Home → select or create a tournament → **As Organizer** (needs the passkey shown once when the
tournament is created) or **As Player** (read-only) → bottom tabs: Matches, Teams, Table, Stats.

Scoring: Match → *Score this match* → bowling team → bowler → (opening batters) → tap each ball
(dot, 1–6, Wd+x, Nb+x, byes, leg byes, wicket) → *Submit over*.

## Cricket rules applied

- 6 legal balls an over; wides and no-balls are re-bowled and cost 1 run + any runs scored.
- Byes / leg byes count against the team, not the bowler; they are legal balls.
- Strike changes on odd runs and at the end of each over; the batter facing can still be changed per ball.
- Bowled, caught, LBW, stumped and hit wicket are credited to the bowler; run outs are not.
  Stumping is allowed off a wide; run out off a wide or no-ball.
- A bowler cannot bowl consecutive overs and has a per-match over quota (default overs ÷ 5, rounded up).
- Innings ends when all out (squad size − 1 wickets), overs are used up, the target is passed, or the organizer ends it early.
- Points: win 2, tie / no result 1. Ranked by points, then net run rate (all-out sides count their full overs), then run difference.

## How data is kept safe (no backend, no database)

Home → **Data & backup** shows the status of each layer:

1. **Two browser stores** – every change is saved at once to localStorage *and* IndexedDB. The newest copy wins on startup,
   so losing one still leaves the other. Data stays when the browser is closed or the computer restarts.
2. **Protection from clearing** – the app asks the browser (`navigator.storage.persist`) not to evict its data under storage
   pressure or after inactivity (Safari). Installing / bookmarking the app makes browsers more likely to agree.
3. **Auto-save to a file** (Chrome / Edge on a computer) – pick a file once, e.g. in OneDrive; every change is written to it.
   This survives "clear browsing data". After a browser restart, tap the banner on Home to reconnect it. If browser storage is
   ever empty, the app restores from this file. An empty dataset is never written over the file.
4. **Snapshots** – a copy every 30 minutes of editing and before every delete, import or restore (last 20) to undo mistakes.
5. **Download backup / Restore from file** – one `.json` with all tournaments; works on any browser or phone.
   Home reminds you when there has been no backup for 3 days.

## Sharing tournaments across phones (via the GitHub repo)

The GitHub repo is the shared store, so every phone sees the same tournaments without a server.

- **Everyone (no setup, no token):** the app reads the repo on open, when it returns to the foreground, and every 20 s.
  Tournaments, scorecards and live scores appear on all phones. Pick **As Player** to watch.
- **Organizers:** an organizer device with a GitHub token pushes changes: right when a match concludes (commit message = the result)
  and, while scoring, at most every ~20 s so others can follow live. Before each push it pulls first and merges
  (the more recently updated version of each tournament wins), so tournaments are not overwritten.
- **Passkey on any phone:** the token is stored inside the tournament, encrypted with the passkey (PBKDF2 + AES-GCM). Signing in as organizer
  with the passkey on another phone unlocks it, so that phone can push too. Set-up, once: Data & backup → GitHub backup → paste a fine-grained
  token (only this repo, **Contents: Read and write**) → sign out and back in as organizer with the passkey for each tournament.
  Changing the passkey re-locks the token. The encryption needs `https://` (or localhost); on plain `http://` LAN addresses the browser disables it.
- **Limits:** use one scorer per match at a time (last write wins). A deleted tournament can reappear from a phone that still has it.
  The repo is public, so a weak passkey could be guessed offline: use a long one, and a token limited to the backup repo.
- The token itself stays in that browser's localStorage and in the tournament only in encrypted form.

## Sharing data between devices

Each device keeps its own copy. Share the backup file (or a single tournament via ⋮ → **Export data**) and use
**Import file** on the home screen. The passkey is stored only as a hash, so importing does not grant organizer access.
=======
# cric-scorer
Mobile-first cricket score tracker for local tournaments, built with React. Organizers (passkey-protected) manage teams, players and matches, and score every ball. Players view scorecards, points table and stats read-only. No backend or database: data stays in the browser, with file, snapshot and GitHub JSON backups.
