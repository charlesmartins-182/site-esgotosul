/* Sessão autenticada com HMAC-SHA256 em cookie HttpOnly.
 * O segredo fica no servidor (SESSION_SECRET); o navegador só recebe
 * um token opaco. Sem cadastro público: o e-mail é comparado com
 * ADMIN_EMAIL configurado na plataforma. */

import { config } from './config.js';

const te = new TextEncoder();
const td = new TextDecoder();

function bytesToB64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64UrlToBytes(s) {
  const b = atob(String(s).replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) bytes[i] = b.charCodeAt(i);
  return bytes;
}

async function hmac(text, secret) {
  const key = await crypto.subtle.importKey(
    'raw', te.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, te.encode(text));
  return bytesToB64Url(new Uint8Array(sig));
}

async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', te.encode(text));
  return bytesToB64Url(new Uint8Array(d));
}

function safeEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

export async function hashPassword(password) {
  return sha256(`esgotosul:${password}`);
}

/** Comparação em tempo constante (hashes para igualar o tamanho). */
export async function passwordMatches(password, expected) {
  const [a, b] = await Promise.all([hashPassword(password), hashPassword(expected)]);
  return safeEqual(a, b);
}

export async function createToken(email, secret) {
  const payload = {
    email,
    iat: Date.now(),
    exp: Date.now() + config.sessionTtlMs,
  };
  const body = bytesToB64Url(te.encode(JSON.stringify(payload)));
  const sig = await hmac(body, secret);
  return `${body}.${sig}`;
}

export async function verifyToken(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const idx = token.lastIndexOf('.');
  if (idx <= 0) return null;
  const body = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = await hmac(body, secret);
  if (!safeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(td.decode(b64UrlToBytes(body)));
    if (!payload || !payload.exp || payload.exp < Date.now()) return null;
    if (!payload.email) return null;
    return payload;
  } catch {
    return null;
  }
}

export function getCookie(req, name) {
  const header = req.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}

export function serializeCookie(name, value, { maxAge, secure, sameSite = 'Lax', path = '/' } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`];
  parts.push(`Max-Age=${Math.floor(maxAge / 1000)}`);
  parts.push(`SameSite=${sameSite}`);
  if (secure) parts.push('Secure');
  parts.push('HttpOnly');
  return parts.join('; ');
}

export function isSecureRequest(req) {
  const proto = String(req.headers.get('x-forwarded-proto') || '').toLowerCase();
  if (proto) return proto === 'https';
  const url = new URL(req.url);
  return url.protocol === 'https:';
}

/* Limite simples de tentativas de login por IP (proteção contra força bruta). */
const attempts = new Map();

export function loginAllowed(key) {
  const now = Date.now();
  const rec = attempts.get(key) || { count: 0, reset: now + 60000 };
  if (now > rec.reset) { rec.count = 0; rec.reset = now + 60000; }
  attempts.set(key, rec);
  return rec.count < 8;
}

export function registerAttempt(key) {
  const rec = attempts.get(key) || { count: 0, reset: Date.now() + 60000 };
  rec.count++;
  attempts.set(key, rec);
}

export function clearAttempts(key) {
  attempts.delete(key);
}
