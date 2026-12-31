import { config as appConfig } from '../../painel/lib/config.js';
import { fetchAllPages, getJsonFile } from '../../painel/lib/github.js';
import { requireAuth, json, errorResponse, methodNotAllowed } from '../../painel/lib/http.js';
import { parseHTML, analyze, summarize, pageUrl } from '../../painel/shared/seo.js';

export const config = { runtime: 'edge' };

export default async function handler(req) {
  if (req.method !== 'GET') return methodNotAllowed();
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const [pages, dadosFile] = await Promise.all([
      fetchAllPages(),
      getJsonFile(appConfig.dadosPath),
    ]);
    const dados = (dadosFile && dadosFile.json && dadosFile.json.paginas) || {};
    const paginas = pages.map((p) => {
      if (p.error) {
        return {
          arquivo: p.path,
          url: pageUrl(p.path, appConfig.siteUrl),
          titulo: p.path,
          score: 0,
          level: 'vermelho',
          erro: p.error,
        };
      }
      const doc = parseHTML(p.content);
      const kw = (dados[p.path] && dados[p.path].keyword) || '';
      const a = analyze(doc, { keyword: kw, siteUrl: appConfig.siteUrl, url: pageUrl(p.path, appConfig.siteUrl) });
      const sum = summarize(a.checks);
      return {
        arquivo: p.path,
        sha: p.sha,
        url: pageUrl(p.path, appConfig.siteUrl),
        titulo: a.title || p.path,
        description: a.description,
        index: a.index,
        keyword: kw,
        score: sum.score,
        level: sum.level,
        criticas: sum.fail,
        atencao: sum.warn,
        palavras: a.words,
      };
    });
    return json({
      siteUrl: appConfig.siteUrl,
      total: paginas.length,
      paginas,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
