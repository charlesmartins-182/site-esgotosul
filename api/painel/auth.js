import { config as appConfig, isConfigured } from '../../painel/lib/config.js';
import {
  createToken, getCookie, verifyToken, passwordMatches,
  serializeCookie, isSecureRequest, loginAllowed, registerAttempt, clearAttempts,
} from '../../painel/lib/session.js';
import { json, readBody, methodNotAllowed } from '../../painel/lib/http.js';

export const config = { runtime: 'edge' };

function clientKey(req) {
  const fwd = req.headers.get('x-forwarded-for') || '';
  return fwd.split(',')[0].trim() || 'anon';
}

export default async function handler(req) {
  if (req.method === 'GET') {
    if (!isConfigured()) {
      return json({ autenticado: false, configurado: false });
    }
    const token = getCookie(req, appConfig.sessionCookie);
    const payload = await verifyToken(token, appConfig.sessionSecret);
    if (!payload || payload.email !== appConfig.adminEmail) {
      return json({ autenticado: false, configurado: true });
    }
    return json({ autenticado: true, configurado: true, email: payload.email });
  }

  if (req.method === 'POST') {
    if (!isConfigured()) {
      return json({ erro: 'Variáveis de ambiente ausentes no servidor.' }, 500);
    }
    const key = clientKey(req);
    if (!loginAllowed(key)) {
      return json({ erro: 'Muitas tentativas. Aguarde 1 minuto e tente novamente.' }, 429);
    }
    const body = await readBody(req);
    const email = String(body && body.email ? body.email : '').trim().toLowerCase();
    const senha = String(body && body.senha ? body.senha : '');
    if (!email || !senha) {
      return json({ erro: 'Informe e-mail e senha.' }, 400);
    }
    const okEmail = email === config.adminEmail;
    const okPass = okEmail && await passwordMatches(senha, config.adminPassword);
    if (!okEmail || !okPass) {
      registerAttempt(key);
      return json({ erro: 'E-mail ou senha inválidos.' }, 401);
    }
    clearAttempts(key);
    const token = await createToken(config.adminEmail, config.sessionSecret);
    const cookie = serializeCookie(config.sessionCookie, token, {
      maxAge: config.sessionTtlMs,
      secure: isSecureRequest(req),
    });
    return json({ autenticado: true, email: config.adminEmail }, 200, { 'Set-Cookie': cookie });
  }

  if (req.method === 'DELETE') {
    const cookie = serializeCookie(config.sessionCookie, '', {
      maxAge: 0,
      secure: isSecureRequest(req),
    });
    return json({ autenticado: false }, 200, { 'Set-Cookie': cookie });
  }

  return methodNotAllowed();
}
