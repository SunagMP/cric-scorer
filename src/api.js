// Talks to the /api/data function that stores the shared tournaments in the deployment.
// Each call returns plain data; a network failure throws a TypeError (treated as "offline").

const URL_ = './api/data';

async function call(method, { query = '', key, body } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (key) headers['x-crick-key'] = key;
  const res = await fetch(URL_ + query, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* not JSON: e.g. the dev server has no API */
  }
  if (res.status === 404 && !json) throw new Error('The shared storage service was not found on this server.');
  return { status: res.status, ok: res.ok, json: json || {} };
}

const fail = (r) => new Error(r.json.error || `Server error ${r.status}`);

/** All tournaments, or {unchanged:true} when nothing differs from `since`/`count`. */
export async function fetchAll(since) {
  const q = since ? `?since=${since.max}&count=${since.count}` : '';
  const r = await call('GET', { query: q });
  if (!r.ok) throw fail(r);
  return r.json;
}

/** Saves a tournament. Returns {ok} | {stale, tournament} | {unauthorized}. */
export async function saveTournament(t, key, newPassHash) {
  const { passHash, ...tournament } = t; // the key travels in a header, never in the body
  const r = await call('PUT', { key, body: { tournament, newPassHash } });
  if (r.ok) return { ok: true };
  if (r.status === 409) return { stale: true, tournament: r.json.tournament };
  if (r.status === 401) return { unauthorized: true };
  throw fail(r);
}

export async function removeTournament(id, key) {
  const r = await call('DELETE', { query: `?id=${encodeURIComponent(id)}`, key });
  if (r.ok) return { ok: true };
  if (r.status === 401) return { unauthorized: true };
  throw fail(r);
}

/** Checks a passkey hash against the server. Returns 'ok' | 'wrong' | 'missing'. */
export async function verifyKey(id, key) {
  const r = await call('POST', { body: { action: 'verify', id, key } });
  if (r.ok) return 'ok';
  if (r.status === 401) return 'wrong';
  if (r.status === 404) return 'missing';
  throw fail(r);
}
