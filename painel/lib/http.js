/* Utilitários HTTP para as Edge Functions. */

import { config, isConfigured } from './config.js';
import { getCookie, verifyToken } from './session.js';
import { GhError } from './github.js';

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

export function errorResponse(err) {
  if (err instanceof GhError) {
    return json({ erro: err.message }, err.status || 500);
  }
  return json({ erro: err && err.message ? err.message : 'Erro interno.' }, 500);
}

export async function readBody(req) {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

export async function requireAuth(req) {
  if (!isConfigured()) {
    return { error: json({ erro: 'Painel não configurado: defina as variáveis de ambiente (GITHUB_TOKEN, ADMIN_EMAIL, ADMIN_PASSWORD, SESSION_SECRET).' }, 500) };
  }
  const token = getCookie(req, config.sessionCookie);
  const payload = await verifyToken(token, config.sessionSecret);
  if (!payload || payload.email !== config.adminEmail) {
    return { error: json({ erro: 'Sessão inválida ou expirada.' }, 401) };
  }
  return { user: payload.email };
}

export function methodNotAllowed() {
  return json({ erro: 'Método não permitido.' }, 405);
}
