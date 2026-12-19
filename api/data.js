// Shared tournament storage, run as a Vercel serverless function (and by `npm run dev` locally).
//
//   GET    /api/data[?since=<ms>&count=<n>]  all tournaments (passkey hashes are never sent)
//   PUT    /api/data                          save one tournament   header x-crick-key = passkey hash
//   DELETE /api/data?id=<id>                  delete one tournament header x-crick-key
//   POST   /api/data {action:'verify',id,key} check a passkey
//
// Storage: Upstash Redis (add it from the Vercel dashboard: Storage → Create → Upstash Redis) which provides
// UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL / KV_REST_API_TOKEN).
// Without those variables, local development falls back to a file at .data/crick.json.

import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const HASH = 'crick:tournaments';
const MAX_BYTES = 900 * 1024;
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

async function redis(cmd) {
  const r = await fetch(REDIS_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || `Storage error ${r.status}`);
  return j.result;
}

const redisStore = {
  async all() {
    const flat = (await redis(['HGETALL', HASH])) || [];
    const out = [];
    for (let i = 0; i < flat.length; i += 2) out.push(JSON.parse(flat[i + 1]));
    return out;
  },
  async get(id) {
    const v = await redis(['HGET', HASH, id]);
    return v ? JSON.parse(v) : null;
  },
  async set(id, t) {
    await redis(['HSET', HASH, id, JSON.stringify(t)]);
  },
  async del(id) {
    await redis(['HDEL', HASH, id]);
  },
};

const FILE = path.join(process.cwd(), '.data', 'crick.json');
const readFile = () => {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
};
const writeFile = (o) => {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(o));
};
const fileStore = {
  async all() {
    return Object.values(readFile());
  },
  async get(id) {
    return readFile()[id] ?? null;
  },
  async set(id, t) {
    const o = readFile();
    o[id] = t;
    writeFile(o);
  },
  async del(id) {
    const o = readFile();
    delete o[id];
    writeFile(o);
  },
};

// On Vercel the file system is read-only, so a missing database is a setup error, not a fallback.
const store = REDIS_URL && REDIS_TOKEN ? redisStore : process.env.VERCEL ? null : fileStore;

const strip = (t) => {
  const { passHash, ...rest } = t; // the passkey hash stays on the server
  return rest;
};
const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};
const isHash = (s) => typeof s === 'string' && /^[0-9a-f]{16}$/.test(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) return typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BYTES + 4096) throw Object.assign(new Error('Too large'), { status: 413 });
    chunks.push(c);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

export default async function handler(req, res) {
  const send = (code, obj) => {
    res.statusCode = code;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(obj));
  };
  if (!store) {
    return send(503, { error: 'Storage is not set up. In Vercel: Storage → Create → Upstash Redis → connect it to this project, then redeploy.' });
  }
  try {
    const q = new URL(req.url, 'http://x').searchParams;
    const key = String(req.headers['x-crick-key'] || '');

    if (req.method === 'GET') {
      const all = await store.all();
      const max = all.reduce((m, t) => Math.max(m, t.updatedAt || 0), 0);
      if (q.get('since') !== null && Number(q.get('since')) >= max && Number(q.get('count')) === all.length) {
        return send(200, { unchanged: true });
      }
      return send(200, { tournaments: all.map(strip), max, count: all.length });
    }

    if (req.method === 'PUT') {
      const body = await readBody(req);
      const t = body.tournament;
      if (!t || typeof t.id !== 'string' || t.id.length > 64 || typeof t.name !== 'string' ||
          !Array.isArray(t.teams) || !Array.isArray(t.players) || !Array.isArray(t.matches)) {
        return send(400, { error: 'Invalid tournament' });
      }
      if (JSON.stringify(t).length > MAX_BYTES) return send(413, { error: 'Tournament is too large' });
      const existing = await store.get(t.id);
      let passHash;
      if (existing) {
        if (!same(key, existing.passHash)) {
          await sleep(400);
          return send(401, { error: 'Wrong passkey' });
        }
        if ((t.updatedAt || 0) < (existing.updatedAt || 0)) return send(409, { tournament: strip(existing) });
        passHash = isHash(body.newPassHash) ? body.newPassHash : existing.passHash;
      } else {
        if (!isHash(key)) return send(400, { error: 'Missing passkey' });
        passHash = key;
      }
      await store.set(t.id, { ...t, passHash });
      return send(200, { ok: true });
    }

    if (req.method === 'DELETE') {
      const id = q.get('id') || '';
      const existing = await store.get(id);
      if (!existing) return send(200, { ok: true });
      if (!same(key, existing.passHash)) {
        await sleep(400);
        return send(401, { error: 'Wrong passkey' });
      }
      await store.del(id);
      return send(200, { ok: true });
    }

    if (req.method === 'POST') {
      const body = await readBody(req);
      if (body.action !== 'verify') return send(400, { error: 'Unknown action' });
      const existing = await store.get(String(body.id || ''));
      if (!existing) return send(404, { error: 'Tournament not found on the server' });
      if (!same(body.key || '', existing.passHash)) {
        await sleep(400);
        return send(401, { error: 'Wrong passkey' });
      }
      return send(200, { ok: true });
    }

    res.setHeader('Allow', 'GET, PUT, DELETE, POST');
    return send(405, { error: 'Method not allowed' });
  } catch (e) {
    return send(e.status || 500, { error: e.message || 'Server error' });
  }
}
