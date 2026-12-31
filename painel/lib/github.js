/* Cliente GitHub — usado somente no servidor (Edge Function).
 * O token (GITHUB_TOKEN) nunca é enviado ao navegador. */

import { config } from './config.js';

const API = 'https://api.github.com';

export class GhError extends Error {
  constructor(status, message, body = '') {
    super(message);
    this.status = status;
    this.body = body;
  }
}

function encPath(p) {
  return String(p).split('/').map(encodeURIComponent).join('/');
}

function decodeBase64(b64) {
  const bin = atob(String(b64).replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

function encodeBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

async function gh(path, opts = {}) {
  if (!config.token) {
    throw new GhError(500, 'GITHUB_TOKEN não configurado no servidor.');
  }
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method: opts.method || 'GET',
      headers: {
        Authorization: `Bearer ${config.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'esgotosul-seo-painel',
        'Content-Type': 'application/json',
        ...(opts.headers || {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch (e) {
    throw new GhError(502, `Falha de rede ao falar com o GitHub: ${e.message}`);
  }
  const text = await res.text();
  if (!res.ok) {
    let msg = `GitHub respondeu ${res.status}`;
    try {
      const j = JSON.parse(text);
      if (j.message) msg = `GitHub: ${j.message}`;
      if (j.errors && Array.isArray(j.errors) && j.errors.length) {
        msg += ` (${j.errors.map((e) => e.message || e.field || '').filter(Boolean).join('; ')})`;
      }
    } catch { /* mantém mensagem padrão */ }
    throw new GhError(res.status, msg, text);
  }
  if (!text) return null;
  try { return JSON.parse(text); } catch { return text; }
}

/** Lista os .html da raiz (ignora arquivos de verificação do Google). */
export async function listRootHtml() {
  const data = await gh(`/repos/${config.owner}/${config.repo}/git/trees/${encodeURIComponent(config.branch)}?recursive=1`);
  const tree = (data.tree || [])
    .filter((t) => t.type === 'blob' && /^[^/]+\.html$/i.test(t.path))
    .filter((t) => !/^google[a-z0-9]+\.html$/i.test(t.path))
    .map((t) => ({ path: t.path, sha: t.sha }))
    .sort((a, b) => a.path.localeCompare(b.path));
  return tree;
}

export async function getFile(path) {
  const data = await gh(`/repos/${config.owner}/${config.repo}/contents/${encPath(path)}?ref=${encodeURIComponent(config.branch)}`);
  return {
    path,
    sha: data.sha,
    size: data.size,
    content: decodeBase64(data.content),
  };
}

export async function getJsonFile(path) {
  try {
    const f = await getFile(path);
    return { ...f, json: JSON.parse(f.content) };
  } catch (e) {
    if (e instanceof GhError && e.status === 404) return null;
    throw e;
  }
}

/** Busca todas as páginas em paralelo (respeita a ordem da lista). */
export async function fetchAllPages() {
  const list = await listRootHtml();
  const results = new Array(list.length);
  const conc = 12;
  let i = 0;
  async function worker() {
    while (i < list.length) {
      const idx = i++;
      try {
        results[idx] = await getFile(list[idx].path);
      } catch (e) {
        results[idx] = { path: list[idx].path, error: e.message };
      }
    }
  }
  await Promise.all(Array.from({ length: conc }, worker));
  return results.filter(Boolean);
}

/**
 * Cria UM commit com um ou mais arquivos (Git Data API).
 * `expected` mapeia path -> blob sha esperado; divergência = conflito (409).
 * Não sobrescreve alterações feitas no GitHub desde a abertura.
 */
export async function commitFiles(files, message, expected = {}) {
  const ref = await gh(`/repos/${config.owner}/${config.repo}/git/ref/heads/${encodeURIComponent(config.branch)}`);
  const headSha = ref.object.sha;
  const head = await gh(`/repos/${config.owner}/${config.repo}/git/commits/${headSha}`);
  const baseTree = head.tree.sha;

  const treeData = await gh(`/repos/${config.owner}/${config.repo}/git/trees/${baseTree}?recursive=1`);
  const byPath = new Map((treeData.tree || []).map((e) => [e.path, e.sha]));

  for (const [p, sha] of Object.entries(expected)) {
    const current = byPath.get(p);
    if (sha == null) {
      if (current != null) {
        throw new GhError(409, `O arquivo "${p}" já existe no GitHub. Recarregue antes de salvar.`);
      }
    } else if (current !== sha) {
      throw new GhError(409, `O arquivo "${p}" foi alterado no GitHub desde que você abriu. Recarregue antes de salvar.`);
    }
  }

  const entries = [];
  for (const f of files) {
    const blob = await gh(`/repos/${config.owner}/${config.repo}/git/blobs`, {
      method: 'POST',
      body: { content: encodeBase64(f.content), encoding: 'base64' },
    });
    entries.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
  }

  const newTree = await gh(`/repos/${config.owner}/${config.repo}/git/trees`, {
    method: 'POST',
    body: { base_tree: baseTree, tree: entries },
  });
  const newCommit = await gh(`/repos/${config.owner}/${config.repo}/git/commits`, {
    method: 'POST',
    body: { message, tree: newTree.sha, parents: [headSha] },
  });
  try {
    await gh(`/repos/${config.owner}/${config.repo}/git/refs/heads/${encodeURIComponent(config.branch)}`, {
      method: 'PATCH',
      body: { sha: newCommit.sha, force: false },
    });
  } catch (e) {
    if (e instanceof GhError && e.status === 409) {
      throw new GhError(409, 'O branch recebeu um novo commit enquanto você salvava. Recarregue e tente novamente.');
    }
    throw e;
  }
  return { sha: newCommit.sha, url: newCommit.html_url || '', message };
}
