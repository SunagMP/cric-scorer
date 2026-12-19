// Lets the organizer passkey unlock GitHub write access on any phone.
// The GitHub token is encrypted with a key derived from the passkey (PBKDF2 + AES-GCM) and stored
// on the tournament, so it travels with the data. Only someone who knows the passkey can open it.
// Note: the data repo may be public, so anyone could try to guess a weak passkey offline.
// Use a long passkey, and a token that is limited to the single backup repo.

// crypto.subtle only exists on https:// pages and localhost.
export const canShare = () => !!globalThis.crypto?.subtle;

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const norm = (p) => `crick-tracker|${String(p).trim().toUpperCase()}`;

async function deriveKey(pass, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(norm(pass)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 200000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function sealToken(token, pass) {
  if (!canShare() || !token) return null;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(token));
  return { v: 1, salt: b64(salt), iv: b64(iv), ct: b64(ct) };
}

export async function openToken(secret, pass) {
  if (!canShare() || !secret?.ct) return null;
  try {
    const key = await deriveKey(pass, unb64(secret.salt));
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(secret.iv) }, key, unb64(secret.ct));
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}
