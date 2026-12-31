/* Configuração do painel — lida das variáveis de ambiente (Secrets).
 * Nenhum segredo é exposto ao navegador. */

export const config = {
  owner: String(process.env.GITHUB_OWNER || 'charlesmartins-182'),
  repo: String(process.env.GITHUB_REPO || 'site-esgotosul'),
  branch: String(process.env.GITHUB_BRANCH || 'main'),
  token: String(process.env.GITHUB_TOKEN || ''),
  adminEmail: String(process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
  adminPassword: String(process.env.ADMIN_PASSWORD || ''),
  sessionSecret: String(process.env.SESSION_SECRET || ''),
  siteUrl: String(process.env.SITE_URL || 'https://esgotosul.com.br').replace(/\/+$/, ''),
  linksPath: 'painel/links.json',
  dadosPath: 'painel/dados.json',
  sessionCookie: 'seo_session',
  sessionTtlMs: 12 * 60 * 60 * 1000,
};

export function isConfigured() {
  return !!(config.token && config.adminEmail && config.adminPassword && config.sessionSecret);
}
