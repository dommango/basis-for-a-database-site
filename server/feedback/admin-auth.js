// The site's one admin secret: FEEDBACK_ADMIN_TOKEN, read from server config and never sent
// to a browser. It opens the triage page here and the game's nights page (server/game/admin.js),
// each with its own cookie. An admin types it once into a login form; the browser then holds
// a session cookie derived from it (an HMAC, so the cookie is not the token itself, and
// changing the token signs every browser out). Every comparison is constant-time.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'feedback_admin';
export const ADMIN_PATH = '/admin/feedback';
const SESSION_LABEL = 'reader-feedback-admin-session-v1';
export const SESSION_MAX_AGE_MS = 30 * 24 * 3600 * 1000;

const digest = (value) => createHash('sha256').update(String(value)).digest();
const sameBytes = (a, b) => a.length === b.length && timingSafeEqual(a, b);

export function sessionValue(token, label = SESSION_LABEL) {
  return createHmac('sha256', token).update(label).digest('hex');
}

// Hashing both sides first gives equal lengths, so the compare itself leaks nothing.
export function tokenMatches(token, candidate) {
  return typeof candidate === 'string' && candidate.length > 0 && sameBytes(digest(token), digest(candidate));
}

export function cookieValue(header, name) {
  for (const part of (header || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

export function hasSession(req, token, cookie = SESSION_COOKIE, label = SESSION_LABEL) {
  const got = cookieValue(req.headers.cookie, cookie);
  return typeof got === 'string' && sameBytes(Buffer.from(got), Buffer.from(sessionValue(token, label)));
}

export const SESSION_COOKIE_OPTS = Object.freeze({
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: ADMIN_PATH,
  maxAge: SESSION_MAX_AGE_MS,
});
