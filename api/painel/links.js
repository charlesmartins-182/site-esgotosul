import { config as appConfig } from '../../painel/lib/config.js';
import { getJsonFile, commitFiles } from '../../painel/lib/github.js';
import { requireAuth, json, readBody, errorResponse, methodNotAllowed } from '../../painel/lib/http.js';
import { normalizeLinks, validateLinks, linksSummary } from '../../painel/shared/links.js';

export const config = { runtime: 'edge' };

export default async function handler(req) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  if (req.method === 'GET') {
    try {
      const file = await getJsonFile(appConfig.linksPath);
      const data = normalizeLinks(file ? file.json : {});
      return json({
        sha: file ? file.sha : null,
        ...data,
        resumo: linksSummary(data.grupos),
      });
    } catch (err) {
      return errorResponse(err);
    }
  }

  if (req.method === 'PUT') {
    const body = await readBody(req);
    if (!body) return json({ erro: 'Corpo JSON inválido.' }, 400);
    const { sha = null, grupos, confirmar = false } = body;

    const normalized = normalizeLinks({ grupos });
    const erros = validateLinks(normalized.grupos);
    if (erros.length) {
      return json({ erro: 'Corrija os erros antes de salvar.', detalhes: erros }, 400);
    }

    try {
      const currentFile = await getJsonFile(appConfig.linksPath);
      const currentSha = currentFile ? currentFile.sha : null;
      if (sha !== currentSha) {
        return json({
          erro: 'O arquivo de links foi alterado no GitHub desde que você abriu. Recarregue antes de salvar.',
          conflito: true,
        }, 409);
      }

      const nextText = JSON.stringify(normalized, null, 2) + '\n';
      const prevText = currentFile ? JSON.stringify(normalizeLinks(currentFile.json), null, 2) + '\n' : '';

      if (nextText === prevText) {
        return json({ semAlteracoes: true, mensagem: 'Nenhuma alteração detectada.' });
      }

      if (!confirmar) {
        const antes = currentFile ? linksSummary(normalizeLinks(currentFile.json).grupos) : { total: 0, inativos: 0 };
        const depois = linksSummary(normalized.grupos);
        return json({
          previa: true,
          arquivo: appConfig.linksPath,
          antes,
          depois,
        });
      }

      const commit = await commitFiles(
        [{ path: appConfig.linksPath, content: nextText }],
        `SEO(links): atualizar links de header e footer`,
        { [appConfig.linksPath]: currentSha },
      );

      return json({ salvo: true, commit });
    } catch (err) {
      return errorResponse(err);
    }
  }

  return methodNotAllowed();
}
