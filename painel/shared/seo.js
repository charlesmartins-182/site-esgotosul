/* ============================================================
 * SEO Engine — Esgotosul
 * Parser HTML mínimo + análise de SEO on-page.
 * Funciona no navegador (ES module) e na Edge Function.
 * ============================================================ */

const VOID = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const RAW = new Set(['script', 'style', 'textarea', 'title']);

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  copy: '©', reg: '®', trade: '™', hellip: '…', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
  deg: '°', real: 'R$',
};

export function decodeEntities(s) {
  if (!s) return '';
  return String(s).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X'
        ? parseInt(e.slice(2), 16)
        : parseInt(e.slice(1), 10);
      try { return Number.isFinite(code) ? String.fromCodePoint(code) : m; }
      catch { return m; }
    }
    return Object.prototype.hasOwnProperty.call(NAMED, e) ? NAMED[e] : m;
  });
}

function encodeEntities(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function encodeAttr(s) {
  return encodeEntities(s).replace(/"/g, '&quot;');
}

/* ------------------------------------------------------------
 * Parser
 * ---------------------------------------------------------- */

function readTag(html, start) {
  const n = html.length;
  let i = start + 1;
  while (i < n && /[a-zA-Z0-9:_-]/.test(html[i])) i++;
  const name = html.slice(start + 1, i).toLowerCase();
  const attrs = {};
  let selfClosing = false;

  while (i < n) {
    while (i < n && /\s/.test(html[i])) i++;
    if (i >= n) break;
    const ch = html[i];
    if (ch === '>') { i++; break; }
    if (ch === '/') {
      if (html[i + 1] === '>') { selfClosing = true; i += 2; break; }
      i++; continue;
    }
    let j = i;
    while (j < n && !/[\s=/>]/.test(html[j])) j++;
    const aname = html.slice(i, j).toLowerCase();
    i = j;
    while (i < n && /\s/.test(html[i])) i++;
    let val = '';
    if (html[i] === '=') {
      i++;
      while (i < n && /\s/.test(html[i])) i++;
      if (html[i] === '"' || html[i] === "'") {
        const q = html[i]; i++;
        const end = html.indexOf(q, i);
        val = end === -1 ? html.slice(i) : html.slice(i, end);
        i = end === -1 ? n : end + 1;
      } else {
        let k = i;
        while (k < n && !/[\s>]/.test(html[k])) k++;
        val = html.slice(i, k);
        i = k;
      }
    }
    if (aname) attrs[aname] = decodeEntities(val);
  }
  return { name, attrs, selfClosing, end: i };
}

export function parseHTML(html) {
  const root = { type: 'root', children: [] };
  const stack = [root];
  const n = String(html || '').length;
  let i = 0;

  const addText = (t) => {
    if (t) stack[stack.length - 1].children.push({ type: 'text', text: t });
  };

  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) { addText(html.slice(i)); break; }
    if (lt > i) addText(html.slice(i, lt));

    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const end = html.indexOf('>', lt);
      i = end === -1 ? n : end + 1;
      continue;
    }
    if (html.startsWith('</', lt)) {
      const end = html.indexOf('>', lt);
      if (end === -1) { i = n; continue; }
      const name = html.slice(lt + 2, end).trim().toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name === name) { stack.length = k; break; }
      }
      i = end + 1;
      continue;
    }

    const tag = readTag(html, lt);
    i = tag.end;
    if (!tag.name) continue;
    const node = { type: 'element', name: tag.name, attrs: tag.attrs, children: [] };
    stack[stack.length - 1].children.push(node);

    if (VOID.has(tag.name) || tag.selfClosing) continue;

    if (RAW.has(tag.name)) {
      const re = new RegExp(`</${tag.name}\\s*>`, 'ig');
      re.lastIndex = i;
      const m = re.exec(html);
      const rawEnd = m ? m.index : n;
      node.content = html.slice(i, rawEnd);
      i = m ? m.index + m[0].length : n;
      continue;
    }
    stack.push(node);
  }
  return root;
}

/* ------------------------------------------------------------
 * Consultas
 * ---------------------------------------------------------- */

export function all(root, name) {
  const out = [];
  (function walk(node) {
    if (!node) return;
    if (node.type === 'element') {
      if (node.name === name) out.push(node);
      for (const c of node.children) walk(c);
    } else if (node.type === 'root') {
      for (const c of node.children) walk(c);
    }
  })(root);
  return out;
}

export function text(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text;
  if (node.content != null) return node.content;
  let out = '';
  for (const c of node.children) out += text(c);
  return out;
}

export function bodyText(root) {
  const body = all(root, 'body')[0] || root;
  let out = '';
  (function walk(node) {
    if (!node) return;
    if (node.type === 'text') { out += node.text + ' '; return; }
    if (node.type === 'element') {
      if (node.name === 'script' || node.name === 'style') return;
      for (const c of node.children) walk(c);
    } else if (node.type === 'root') {
      for (const c of node.children) walk(c);
    }
  })(body);
  return out;
}

export function getHead(root) {
  return all(root, 'head')[0] || null;
}

export function getMeta(root, key, attr = 'name') {
  const metas = all(root, 'meta');
  for (const m of metas) {
    if (String(m.attrs[attr] || '').toLowerCase() === String(key).toLowerCase()) return m;
  }
  return null;
}

export function getMetaContent(root, key, attr = 'name') {
  const m = getMeta(root, key, attr);
  return m ? String(m.attrs.content || '').trim() : '';
}

export function getLink(root, rel) {
  const links = all(root, 'link');
  for (const l of links) {
    const rels = String(l.attrs.rel || '').toLowerCase().split(/\s+/);
    if (rels.includes(String(rel).toLowerCase())) return l;
  }
  return null;
}

export function titleText(root) {
  const t = all(root, 'title')[0];
  return t ? text(t).trim() : '';
}

export function firstParagraph(root) {
  const body = all(root, 'body')[0] || root;
  let found = null;
  (function walk(node) {
    if (found || !node) return;
    if (node.type === 'element') {
      if (node.name === 'p') { found = node; return; }
      for (const c of node.children) walk(c);
    } else if (node.type === 'root') {
      for (const c of node.children) walk(c);
    }
  })(body);
  return found;
}

export function jsonLdBlocks(root) {
  const scripts = all(root, 'script');
  const out = [];
  for (const s of scripts) {
    const type = String(s.attrs.type || '').toLowerCase();
    if (type !== 'application/ld+json') continue;
    const raw = s.content != null ? s.content : text(s);
    let data = null;
    let error = null;
    try { data = JSON.parse(raw); } catch (e) { error = e.message; }
    out.push({ raw, data, error });
  }
  return out;
}

export function countWords(t) {
  const s = String(t || '').replace(/\s+/g, ' ').trim();
  if (!s) return 0;
  return s.split(' ').filter(Boolean).length;
}

export function internalLinks(root, siteUrl = '') {
  const anchors = all(root, 'a');
  const out = [];
  for (const a of anchors) {
    const href = String(a.attrs.href || '').trim();
    if (!href) continue;
    if (/^(mailto:|tel:|javascript:|#)/i.test(href)) continue;
    const isInternal = href.startsWith('/') || href.startsWith('./') || href.startsWith('../')
      || (siteUrl && href.startsWith(siteUrl))
      || !/^https?:\/\//i.test(href);
    if (isInternal) out.push({ href, texto: text(a).trim() });
  }
  return out;
}

export function pageUrl(path, siteUrl) {
  const base = String(siteUrl || '').replace(/\/+$/, '') || 'https://esgotosul.com.br';
  if (path === 'index.html' || path === 'index.htm') return base + '/';
  return base + '/' + String(path).replace(/\.html?$/i, '').replace(/^\/+/, '');
}

/* ------------------------------------------------------------
 * Análise
 * ---------------------------------------------------------- */

function kwPresent(keyword, str) {
  const kw = String(keyword || '').trim().toLowerCase();
  if (!kw) return null;
  const t = String(str || '').toLowerCase();
  if (t.includes(kw)) return true;
  const words = kw.split(/\s+/).filter(Boolean);
  return words.every((w) => t.includes(w));
}

export function analyze(doc, opts = {}) {
  const keyword = String(opts.keyword || '').trim();
  const siteUrl = opts.siteUrl || '';
  const url = opts.url || '';
  const canonical = getMetaContent(doc, 'canonical', 'rel') || url;
  const slug = String(canonical || url || '').toLowerCase();

  const title = titleText(doc);
  const desc = getMetaContent(doc, 'description');
  const h1s = all(doc, 'h1');
  const h1 = h1s.length ? text(h1s[0]).trim() : '';
  const firstP = firstParagraph(doc) ? text(firstParagraph(doc)).trim() : '';
  const imgs = all(doc, 'img');
  const imgNoAlt = imgs.filter((i) => !String(i.attrs.alt || '').trim());
  const words = countWords(bodyText(doc));
  const links = internalLinks(doc, siteUrl);
  const jsonld = jsonLdBlocks(doc);
  const jsonldInvalid = jsonld.filter((b) => b.error);
  const og = {
    title: getMetaContent(doc, 'og:title', 'property'),
    description: getMetaContent(doc, 'og:description', 'property'),
    image: getMetaContent(doc, 'og:image', 'property'),
  };
  const ogMissing = Object.entries(og).filter(([, v]) => !v).map(([k]) => k);

  const checks = [];
  const push = (c) => checks.push(c);

  const tl = title.length;
  push({
    id: 'title-length',
    label: 'Título entre 30 e 60 caracteres',
    type: 'critica',
    status: tl >= 30 && tl <= 60 ? 'ok' : (tl >= 20 && tl <= 70 ? 'warn' : 'fail'),
    detail: `${tl} caracteres`,
    value: title,
  });

  const dl = desc.length;
  push({
    id: 'desc-length',
    label: 'Meta description entre 120 e 160 caracteres',
    type: 'critica',
    status: dl >= 120 && dl <= 160 ? 'ok' : (dl >= 100 && dl <= 180 ? 'warn' : 'fail'),
    detail: `${dl} caracteres`,
    value: desc,
  });

  push({
    id: 'h1',
    label: 'Exatamente um H1',
    type: 'critica',
    status: h1s.length === 1 ? 'ok' : 'fail',
    detail: h1s.length === 1 ? '1 H1' : `${h1s.length} H1s`,
    value: h1,
  });

  const kwTitle = kwPresent(keyword, title);
  push({
    id: 'kw-title',
    label: 'Palavra-chave no título',
    type: 'critica',
    status: kwTitle == null ? 'neutral' : (kwTitle ? 'ok' : 'fail'),
    detail: kwTitle == null ? 'Sem palavra-chave definida' : (kwTitle ? 'Presente' : 'Ausente'),
  });

  const kwH1 = kwPresent(keyword, h1);
  push({
    id: 'kw-h1',
    label: 'Palavra-chave no H1',
    type: 'critica',
    status: kwH1 == null ? 'neutral' : (kwH1 ? 'ok' : 'fail'),
    detail: kwH1 == null ? 'Sem palavra-chave definida' : (kwH1 ? 'Presente' : 'Ausente'),
  });

  const kwDesc = kwPresent(keyword, desc);
  push({
    id: 'kw-desc',
    label: 'Palavra-chave na meta description',
    type: 'atencao',
    status: kwDesc == null ? 'neutral' : (kwDesc ? 'ok' : 'warn'),
    detail: kwDesc == null ? 'Sem palavra-chave definida' : (kwDesc ? 'Presente' : 'Ausente'),
  });

  const kwUrl = kwPresent(keyword, slug);
  push({
    id: 'kw-url',
    label: 'Palavra-chave na URL',
    type: 'atencao',
    status: kwUrl == null ? 'neutral' : (kwUrl ? 'ok' : 'warn'),
    detail: kwUrl == null ? 'Sem palavra-chave definida' : (kwUrl ? 'Presente' : 'Ausente'),
  });

  const kwP = kwPresent(keyword, firstP);
  push({
    id: 'kw-first-p',
    label: 'Palavra-chave no primeiro parágrafo',
    type: 'atencao',
    status: kwP == null ? 'neutral' : (kwP ? 'ok' : 'warn'),
    detail: kwP == null ? 'Sem palavra-chave definida' : (kwP ? 'Presente' : 'Ausente'),
    value: firstP,
  });

  push({
    id: 'img-alt',
    label: 'Imagens com texto alternativo (alt)',
    type: 'atencao',
    status: imgNoAlt.length === 0 ? 'ok' : 'warn',
    detail: imgs.length === 0
      ? 'Sem imagens'
      : (imgNoAlt.length === 0 ? `${imgs.length} imagens com alt` : `${imgNoAlt.length}/${imgs.length} sem alt`),
  });

  push({
    id: 'internal-links',
    label: 'Links internos',
    type: 'atencao',
    status: links.length > 0 ? 'ok' : 'warn',
    detail: links.length > 0 ? `${links.length} links internos` : 'Nenhum link interno',
  });

  push({
    id: 'jsonld',
    label: 'Dados estruturados (JSON-LD) válidos',
    type: 'critica',
    status: jsonldInvalid.length > 0 ? 'fail' : (jsonld.length > 0 ? 'ok' : 'warn'),
    detail: jsonldInvalid.length > 0
      ? `${jsonldInvalid.length} bloco(s) inválido(s)`
      : (jsonld.length > 0 ? `${jsonld.length} bloco(s) válido(s)` : 'Nenhum JSON-LD'),
  });

  push({
    id: 'og',
    label: 'Open Graph completo',
    type: 'atencao',
    status: ogMissing.length === 0 ? 'ok' : 'warn',
    detail: ogMissing.length === 0 ? 'og:title, og:description e og:image' : `Faltam: ${ogMissing.join(', ')}`,
  });

  push({
    id: 'words',
    label: 'Quantidade de palavras',
    type: 'atencao',
    status: words >= 300 ? 'ok' : 'warn',
    detail: words >= 300 ? `${words} palavras` : `${words} palavras (recomendado ≥ 300)`,
    value: words,
  });

  return {
    title,
    description: desc,
    canonical: canonical || url,
    h1,
    h1Count: h1s.length,
    firstParagraph: firstP,
    words,
    images: imgs.length,
    imagesWithoutAlt: imgNoAlt.length,
    internalLinks: links.length,
    jsonLd: jsonld.length,
    jsonLdInvalid: jsonldInvalid.length,
    og,
    checks,
  };
}

export function summarize(checks) {
  let fail = 0;
  let warn = 0;
  let ok = 0;
  let neutral = 0;
  for (const c of checks) {
    if (c.status === 'fail') fail++;
    else if (c.status === 'warn') warn++;
    else if (c.status === 'neutral') neutral++;
    else ok++;
  }
  const level = fail > 0 ? 'vermelho' : (warn > 0 ? 'amarelo' : 'verde');
  let score = 100 - fail * 10 - warn * 4;
  if (score < 0) score = 0;
  return { ok, warn, fail, neutral, score, level };
}

/* ------------------------------------------------------------
 * Helpers de escaping (uso no editor)
 * ---------------------------------------------------------- */

export { encodeEntities, encodeAttr };
