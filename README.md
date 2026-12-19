# Crick Tracker

A mobile-first React app for running a local cricket tournament: teams, players, matches,
ball-by-ball scoring, scorecards, points table and player stats.
Tournaments are stored per tournament in a small Vercel function + Upstash Redis, and cached in each browser.

## Run

```
npm install
npm run dev      # http://localhost:5173 (also reachable from a phone on the same Wi-Fi)
npm run build    # static files in dist/ — deploy on Vercel (the api/ folder is the shared-data function)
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

## Shared tournaments (Vercel function + storage)

All tournaments are stored on the server so every phone sees the same data. `api/data.js` is a small Vercel serverless
function; it keeps each tournament in a free Upstash Redis database that Vercel hosts for you. There is no token to renew.

**One-time setup on Vercel**
1. Deploy this repo on Vercel (Framework: Vite; build `npm run build`; output `dist`; these are detected automatically).
2. In the project: **Storage → Create Database → Upstash Redis** (free plan) → **Connect to project**. This adds the
   `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_*`) environment variables.
3. **Redeploy** so the function picks them up. Open the site: Home shows "Synced just now".

**How it behaves**
- **Everyone** (no sign-in): the app fetches the data on open, when you return to the app, and every 15 s. Pick **As Player** to watch live.
- **Organizers**: signing in with the passkey proves it to the server; changes are saved to the server ~1 s after each ball/edit.
  The server checks the passkey on every write, and never sends passkey hashes to other phones.
- **Offline**: changes are kept on the phone and sent automatically when the connection returns.
- **Conflicts**: each tournament is saved on its own. If two organizers edit the same tournament, the later save wins
  (use one scorer per match). A deleted tournament is removed from all phones.
- **Existing phones**: tournaments created before this version are uploaded the first time an organizer phone opens the new app.
  If two phones each created "the same" tournament, they are two separate tournaments: delete the one you don't want.
- **Local development**: `npm run dev` serves the same API and stores data in `.data/crick.json` (git-ignored).
- Passkeys are still short; the server adds a delay after wrong guesses but has no hard lockout. Use a longer passkey for public events.

## Sharing data between devices

Tournaments sync automatically through the server. For manual transfer, share the backup file (or a single tournament via ⋮ → **Export data**) and use
**Import file** on the home screen. The passkey is stored only as a hash, so importing does not grant organizer access.
## About
Mobile-first cricket score tracker for local tournaments, built with React. Organizers (passkey-protected) manage teams, players and matches, and score every ball. Players view scorecards, points table and stats read-only. Tournaments are shared through a Vercel function with Upstash Redis; each device also keeps a local copy with file and snapshot backups.
