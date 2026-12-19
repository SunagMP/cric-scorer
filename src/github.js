// GitHub backup: commits the full backup JSON to a repo using the GitHub REST API,
// straight from the browser (no backend). The personal access token is kept only in this
// browser's localStorage under its own key, never inside tournament data or backup files.

import { backupPayload, parseBackup } from './persist.js';

const CFG_KEY = 'crick-tracker:github';
// Repo used by default for backups and for "Get latest from GitHub". Change it here if needed.
export const DEFAULT_REPO = 'https://github.com/SunagMP/crick-data-backup';
const API = 'https://api.github.com';

const DEFAULTS = {
  owner: '', repo: '', branch: '', path: 'crick-tracker-backup.json', token: '',
  autoPush: true, live: true, defaultBranch: '', isPrivate: null, seenIds: [],
  lastPush: null, lastCommitUrl: '', lastError: '', pending: false,
};

let cfg = load();
let busy = false;
let queued = null; // latest push requested while another was running
const subs = new Set();

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(CFG_KEY)) };
  } catch {
    return { ...DEFAULTS };
  }
}
function save(patch) {
  cfg = { ...cfg, ...patch };
  localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
  subs.forEach((f) => f(getGithub()));
}

export const getGithub = () => ({ ...cfg, busy, configured: !!(cfg.owner && cfg.repo && cfg.token) });
export function subscribeGithub(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

/** Accepts https://github.com/owner/repo(.git), git@github.com:owner/repo.git or owner/repo. */
export function parseRepo(input) {
  const s = String(input).trim().replace(/\.git$/, '').replace(/\/+$/, '');
  const m = s.match(/github\.com[/:]([^/\s]+)\/([^/\s]+)$/) || s.match(/^([\w.-]+)\/([\w.-]+)$/);
  return m ? { owner: m[1], repo: m[2] } : null;
}

const enc = encodeURIComponent;
const contentsUrl = (c) => `${API}/repos/${enc(c.owner)}/${enc(c.repo)}/contents/${c.path.split('/').map(enc).join('/')}`;

async function gh(url, { token, ...opts } = {}) {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...opts.headers };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { ...opts, headers });
  return res;
}

async function errorText(res) {
  let msg = '';
  try {
    msg = (await res.json()).message || '';
  } catch {
    /* ignore */
  }
  if (res.status === 401) return 'The token is invalid or expired.';
  if (res.status === 403) return `GitHub refused access (${msg || 'check the token has Contents: Read and write for this repo'}).`;
  if (res.status === 404) return 'Repository or file not found – check the repo name and that the token can access it.';
  return `GitHub error ${res.status}${msg ? `: ${msg}` : ''}`;
}

function toBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Saves settings and checks the repo + token. Returns a human-readable result. */
export async function connect({ repoUrl, token, path, branch }) {
  const r = parseRepo(repoUrl);
  if (!r) throw new Error('Enter the repo as https://github.com/owner/repo');
  const t = (token ?? '').trim() || cfg.token;
  if (!t) throw new Error('Paste a GitHub access token');
  const res = await gh(`${API}/repos/${enc(r.owner)}/${enc(r.repo)}`, { token: t });
  if (!res.ok) throw new Error(await errorText(res));
  const info = await res.json();
  if (info.permissions && !info.permissions.push) throw new Error('This token can read the repo but not write to it.');
  save({
    owner: r.owner, repo: r.repo, token: t,
    path: (path || DEFAULTS.path).replace(/^\/+/, ''),
    branch: (branch || '').trim() || info.default_branch,
    defaultBranch: info.default_branch,
    isPrivate: !!info.private,
    lastError: '',
  });
  return info;
}

export function setAutoPush(on) {
  save({ autoPush: !!on });
}
export function markSynced() {
  save({ pending: false, lastError: '' });
}
export function setLive(on) {
  save({ live: !!on });
}
export function setSeenIds(ids) {
  save({ seenIds: [...new Set(ids)] });
}

/** Saves a token for the default repo (used when an organizer signs in with the passkey on a new phone). */
export async function adoptToken(token) {
  return connect({ repoUrl: cfg.owner ? `${cfg.owner}/${cfg.repo}` : DEFAULT_REPO, token, path: cfg.path, branch: cfg.branch });
}

export function disconnect() {
  save({ token: '', pending: false, lastError: '' });
}

async function currentSha(c) {
  const url = `${contentsUrl(c)}?ref=${enc(c.branch)}`;
  const res = await gh(url, { token: c.token });
  if (res.status === 404 || res.status === 409) return null; // no file yet / empty repo
  if (!res.ok) throw new Error(await errorText(res));
  return (await res.json()).sha;
}

/** Commits the full backup. Never pushes an empty dataset. */
export async function pushBackup(data, message) {
  if (!getGithub().configured) return { skipped: 'not configured' };
  if (!data?.tournaments?.length) return { skipped: 'no data' };
  if (busy) {
    queued = { data, message };
    save({ pending: true });
    return { skipped: 'queued' };
  }
  busy = true;
  save({ pending: true });
  try {
    const c = cfg;
    const body = {
      message: message || 'Update Crick Tracker backup',
      content: toBase64(JSON.stringify(backupPayload(data), null, 1)),
    };
    // Leave the branch out on the default branch so the first commit to an empty repo works.
    if (c.branch && c.branch !== c.defaultBranch) body.branch = c.branch;
    let res;
    for (let attempt = 0; attempt < 2; attempt++) {
      const sha = await currentSha(c);
      res = await gh(contentsUrl(c), {
        token: c.token,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sha ? { ...body, sha } : body),
      });
      if (res.status !== 409 && res.status !== 422) break; // retry once if the file changed meanwhile
    }
    if (!res.ok) throw new Error(await errorText(res));
    const out = await res.json();
    save({ lastPush: Date.now(), lastCommitUrl: out.commit?.html_url || '', lastError: '', pending: false });
    return { ok: true, url: out.commit?.html_url };
  } catch (e) {
    const msg = e instanceof TypeError ? 'No internet connection – will retry automatically.' : e.message;
    save({ lastError: msg, pending: true });
    return { error: msg };
  } finally {
    busy = false;
    subs.forEach((f) => f(getGithub()));
    if (queued) {
      const next = queued;
      queued = null;
      pushBackup(next.data, next.message);
    }
  }
}

/**
 * Latest data from the repo for automatic syncing. Public repos need no token: the raw file is read
 * with a cache-busting query so changes show up within seconds. Returns null if no backup exists yet.
 */
export async function pullRemote() {
  const r = parseRepo(cfg.owner ? `${cfg.owner}/${cfg.repo}` : DEFAULT_REPO);
  const path = (cfg.path || DEFAULTS.path).replace(/^\/+/, '');
  let res;
  if (cfg.token) {
    res = await gh(`${contentsUrl({ ...r, path })}${cfg.branch ? `?ref=${enc(cfg.branch)}` : ''}`, {
      token: cfg.token,
      headers: { Accept: 'application/vnd.github.raw+json' },
      cache: 'no-store',
    });
  } else {
    const ref = cfg.branch || 'HEAD';
    res = await fetch(`https://raw.githubusercontent.com/${enc(r.owner)}/${enc(r.repo)}/${ref}/${path.split('/').map(enc).join('/')}?t=${Date.now()}`, { cache: 'no-store' });
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(await errorText(res));
  const parsed = parseBackup(await res.text());
  if (!parsed) throw new Error('The file in the repo is not a Crick Tracker backup.');
  return parsed;
}

/**
 * Merges remote tournaments into local ones: new ones are added, and for tournaments on both sides the
 * more recently updated version wins. A tournament this device has already seen on GitHub but no longer
 * has locally was deleted here on purpose, so it is not brought back.
 */
export function mergeRemote(local, remote) {
  const seen = new Set(cfg.seenIds);
  const byId = new Map(local.tournaments.map((t) => [t.id, t]));
  let changed = false;
  for (const rt of remote.tournaments) {
    const lt = byId.get(rt.id);
    if (!lt) {
      if (seen.has(rt.id)) continue;
      byId.set(rt.id, rt);
      changed = true;
    } else if ((rt.updatedAt || 0) > (lt.updatedAt || 0)) {
      byId.set(rt.id, rt);
      changed = true;
    }
  }
  return { data: { tournaments: [...byId.values()] }, changed };
}

export const tournamentsSig = (tournaments) =>
  JSON.stringify([...tournaments].sort((a, b) => (a.id < b.id ? -1 : 1)));

/** Reads the backup from the repo. Works without a token for public repos. */
export async function fetchBackup(repoUrl, path) {
  const r = parseRepo(repoUrl || (cfg.owner ? `${cfg.owner}/${cfg.repo}` : DEFAULT_REPO));
  if (!r) throw new Error('Enter the repo as https://github.com/owner/repo');
  const c = { ...r, path: (path || cfg.path || DEFAULTS.path).replace(/^\/+/, '') };
  const sameRepo = r.owner === cfg.owner && r.repo === cfg.repo;
  const ref = sameRepo && cfg.branch ? `?ref=${enc(cfg.branch)}` : '';
  const res = await gh(contentsUrl(c) + ref, {
    token: sameRepo ? cfg.token : '',
    headers: { Accept: 'application/vnd.github.raw+json' },
  });
  if (res.status === 404) throw new Error(`No backup found in ${r.owner}/${r.repo} yet – it appears after the first push from the organizer's device.`);
  if (!res.ok) throw new Error(await errorText(res));
  const parsed = parseBackup(await res.text());
  if (!parsed) throw new Error('The file in the repo is not a Crick Tracker backup.');
  return parsed;
}
