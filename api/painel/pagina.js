import { config as appConfig } from '../../painel/lib/config.js';
import { getFile, getJsonFile, commitFiles } from '../../painel/lib/github.js';
import { requireAuth, json, readBody, errorResponse, methodNotAllowed } from '../../painel/lib/http.js';
import { parseHTML, analyze, summarize, pageUrl } from '../../painel/shared/seo.js';
import { applyEdits, extractFields, diffLines } from '../../painel/shared/html-edit.js';

export const config = { runtime: 'edge' };

function validPagePath(p) {
  return typeof p === 'string' && /^[^/\\]+\.html$/i.test(p) && !p.includes('..');
}

export default async function handler(req) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const url = new URL(req.url);
  const arquivo = url.searchParams.get('arquivo') || '';
  if (!validPagePath(arquivo)) {
    return json({ erro: 'Arquivo inválido.' }, 400);
  }

  if (req.method === 'GET') {
    try {
      const [file, dadosFile] = await Promise.all([
        getFile(arquivo),
        getJsonFile(config.dadosPath),
      ]);
      const dados = (dadosFile && dadosFile.json && dadosFile.json.paginas) || {};
      const keyword = (dados[arquivo] && dados[arquivo].keyword) || '';
      const fields = extractFields(file.content);
      const pUrl = pageUrl(arquivo, appConfig.siteUrl);
      const a = analyze(parseHTML(file.content), { keyword, siteUrl: appConfig.siteUrl, url: pUrl });
      const sum = summarize(a.checks);
      return json({
        arquivo,
        sha: file.sha,
        dadosSha: dadosFile ? dadosFile.sha : null,
        url: pUrl,
        keyword,
        campos: fields,
        analise: { ...a, ...sum },
        html: file.content,
      });
    } catch (err) {
      return errorResponse(err);
    }
  }

  if (req.method === 'PUT') {
    const body = await readBody(req);
    if (!body) return json({ erro: 'Corpo JSON inválido.' }, 400);
    const {
      sha,
      dadosSha = null,
      title,
      description,
      canonical,
      index,
      keyword = '',
      confirmar = false,
    } = body;

    if (!sha) return json({ erro: 'SHA do arquivo é obrigatório.' }, 400);

    try {
      const [currentFile, dadosFile] = await Promise.all([
        getFile(arquivo),
        getJsonFile(config.dadosPath),
      ]);

      if (currentFile.sha !== sha) {
        return json({
          erro: 'Este arquivo foi alterado no GitHub desde que você abriu. Recarregue antes de salvar.',
          conflito: true,
        }, 409);
      }
      const currentDadosSha = dadosFile ? dadosFile.sha : null;
      if (dadosSha !== currentDadosSha) {
        return json({
          erro: 'As palavras-chave foram alteradas em outro lugar. Recarregue antes de salvar.',
          conflito: true,
        }, 409);
      }

      const edits = {};
      const curFields = extractFields(currentFile.content);
      if (typeof title === 'string' && title !== curFields.title) edits.title = title;
      if (typeof description === 'string' && description !== curFields.description) edits.description = description;
      if (typeof canonical === 'string' && canonical !== curFields.canonical) edits.canonical = canonical;
      if (typeof index === 'boolean' && index !== curFields.index) edits.index = index;

      const updatedHtml = Object.keys(edits).length ? applyEdits(currentFile.content, edits) : currentFile.content;
      const htmlChanged = updatedHtml !== currentFile.content;

      const dadosJson = (dadosFile && dadosFile.json) || { versao: 1, paginas: {} };
      dadosJson.paginas = dadosJson.paginas || {};
      const oldKw = (dadosJson.paginas[arquivo] && dadosJson.paginas[arquivo].keyword) || '';
      const newKw = String(keyword || '').trim();
      const kwChanged = oldKw !== newKw;

      if (!htmlChanged && !kwChanged) {
        return json({ semAlteracoes: true, mensagem: 'Nenhuma alteração detectada.' });
      }

      const resumo = [];
      if (edits.title !== undefined) resumo.push('title (+ og:title / twitter:title)');
      if (edits.description !== undefined) resumo.push('meta description (+ og:description / twitter:description)');
      if (edits.canonical !== undefined) resumo.push('canonical');
      if (edits.index !== undefined) resumo.push(edits.index ? 'robots: index' : 'robots: noindex');
      if (kwChanged) resumo.push('palavra-chave foco');

      if (!confirmar) {
        const diff = htmlChanged ? diffLines(currentFile.content, updatedHtml).filter((d) => d.type !== 'same') : [];
        return json({
          previa: true,
          arquivo,
          resumo,
          diff,
          kwAntes: oldKw,
          kwDepois: newKw,
        });
      }

      const filesToCommit = [];
      const expected = {};
      if (htmlChanged) {
        filesToCommit.push({ path: arquivo, content: updatedHtml });
        expected[arquivo] = sha;
      }
      if (kwChanged) {
        if (newKw) dadosJson.paginas[arquivo] = { keyword: newKw };
        else delete dadosJson.paginas[arquivo];
        filesToCommit.push({ path: appConfig.dadosPath, content: JSON.stringify(dadosJson, null, 2) + '\n' });
        expected[appConfig.dadosPath] = currentDadosSha;
      }

      const commitMsg = `SEO(${arquivo}): ${resumo.join(', ')}`;
      const commit = await commitFiles(filesToCommit, commitMsg, expected);

      return json({
        salvo: true,
        arquivo,
        commit,
      });
    } catch (err) {
      return errorResponse(err);
    }
  }

  return methodNotAllowed();
}
