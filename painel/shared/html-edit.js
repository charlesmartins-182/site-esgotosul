/* ============================================================
 * Edição cirúrgica de tags HTML.
 * Substitui apenas as tags informadas, preservando todo o resto
 * do arquivo byte a byte (indentação, quebras, atributos extras).
 * Funciona no navegador e na Edge Function.
 * ============================================================ */

import { parseHTML, getMetaContent, titleText, encodeEntities, encodeAttr } from './seo.js';

export function findTag(html, { tag, attr, value }) {
  const re = new RegExp(`<${tag}\\b[^>]*>`, 'gi');
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = parseAttrs(m[0]);
    if (String(attrs[attr] || '').toLowerCase() === String(value).toLowerCase()) {
      return { index: m.index, text: m[0], attrs };
    }
  }
  return null;
}

export function parseAttrs(tagText) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m;
  while ((m = re.exec(tagText)) !== null) {
    attrs[m[1].toLowerCase()] = m[3] != null ? m[3] : (m[4] != null ? m[4] : m[5]);
  }
  return attrs;
}

function replaceAttrValue(tagText, attr, value) {
  const esc = encodeAttr(value);
  const re = new RegExp(`(\\s${attr}\\s*=\\s*)(?:"[^"]*"|'[^']*'|[^\\s"'>]+)`, 'i');
  if (re.test(tagText)) {
    return tagText.replace(re, (m, prefix) => `${prefix}"${esc}"`);
  }
  return tagText.replace(/\s*(\/?)>$/, (m, slash) => ` ${attr}="${esc}"${slash}>`);
}

function insertBeforeHeadEnd(html, tag) {
  const re = /<\/head\s*>/i;
  const m = re.exec(html);
  if (m) return html.slice(0, m.index) + tag + '\n  ' + html.slice(m.index);
  const h = /<head\b[^>]*>/i.exec(html);
  if (h) return html.slice(0, h.index + h[0].length) + '\n  ' + tag + html.slice(h.index + h[0].length);
  return tag + '\n' + html;
}

export function setTitle(html, title) {
  const re = /<title\b[^>]*>[\s\S]*?<\/title\s*>/gi;
  const m = re.exec(html);
  const newTag = `<title>${encodeEntities(title)}</title>`;
  if (m) return html.slice(0, m.index) + newTag + html.slice(m.index + m[0].length);
  const h = /<head\b[^>]*>/i.exec(html);
  if (h) return html.slice(0, h.index + h[0].length) + '\n  ' + newTag + html.slice(h.index + h[0].length);
  return insertBeforeHeadEnd(html, newTag);
}

export function setMeta(html, key, value, by = 'name') {
  const found = findTag(html, { tag: 'meta', attr: by, value: key });
  if (found) {
    const newTag = replaceAttrValue(found.text, 'content', value);
    return html.slice(0, found.index) + newTag + html.slice(found.index + found.text.length);
  }
  return insertBeforeHeadEnd(html, `<meta ${by}="${encodeAttr(key)}" content="${encodeAttr(value)}">`);
}

export function setCanonical(html, href) {
  const found = findTag(html, { tag: 'link', attr: 'rel', value: 'canonical' });
  if (found) {
    const newTag = replaceAttrValue(found.text, 'href', href);
    return html.slice(0, found.index) + newTag + html.slice(found.index + found.text.length);
  }
  return insertBeforeHeadEnd(html, `<link rel="canonical" href="${encodeAttr(href)}">`);
}

export function setRobots(html, index) {
  const found = findTag(html, { tag: 'meta', attr: 'name', value: 'robots' });
  const content = index ? 'index' : 'noindex';
  if (found) {
    const parts = String(found.attrs.content || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !/^no?index$/i.test(s));
    parts.unshift(content);
    const newTag = replaceAttrValue(found.text, 'content', parts.join(', '));
    return html.slice(0, found.index) + newTag + html.slice(found.index + found.text.length);
  }
  return insertBeforeHeadEnd(html, `<meta name="robots" content="${content}, follow">`);
}

/**
 * Aplica somente os campos informados.
 * edits: { title?, description?, canonical?, index? }
 * index: true = index, false = noindex.
 * Quando title/description mudam, sincroniza og:* e twitter:*.
 */
export function applyEdits(html, edits = {}) {
  let out = html;
  if (Object.prototype.hasOwnProperty.call(edits, 'title') && edits.title != null) {
    out = setTitle(out, edits.title);
    out = setMeta(out, 'og:title', edits.title, 'property');
    out = setMeta(out, 'twitter:title', edits.title, 'name');
  }
  if (Object.prototype.hasOwnProperty.call(edits, 'description') && edits.description != null) {
    out = setMeta(out, 'description', edits.description);
    out = setMeta(out, 'og:description', edits.description, 'property');
    out = setMeta(out, 'twitter:description', edits.description, 'name');
  }
  if (Object.prototype.hasOwnProperty.call(edits, 'canonical') && edits.canonical != null) {
    out = setCanonical(out, edits.canonical);
  }
  if (Object.prototype.hasOwnProperty.call(edits, 'index') && edits.index != null) {
    out = setRobots(out, !!edits.index);
  }
  return out;
}

export function extractFields(html) {
  const doc = parseHTML(html);
  const robots = getMetaContent(doc, 'robots');
  return {
    title: titleText(doc),
    description: getMetaContent(doc, 'description'),
    canonical: getMetaContent(doc, 'canonical', 'rel'),
    robots,
    index: !/\bnoindex\b/i.test(robots),
    ogTitle: getMetaContent(doc, 'og:title', 'property'),
    ogDescription: getMetaContent(doc, 'og:description', 'property'),
    twitterTitle: getMetaContent(doc, 'twitter:title'),
    twitterDescription: getMetaContent(doc, 'twitter:description'),
  };
}

/** Diff de linhas (LCS). Retorna [{type:'same'|'add'|'del', text}]. */
export function diffLines(a, b) {
  const A = String(a).split('\n');
  const B = String(b).split('\n');
  const n = A.length;
  const m = B.length;
  if (n * m > 3000000) {
    return [{ type: 'same', text: '(arquivo grande: diff completo suprimido — veja o resumo das alterações)' }];
  }
  const W = m + 1;
  const dp = new Uint32Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * W + j] = A[i] === B[j]
        ? dp[(i + 1) * W + j + 1] + 1
        : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push({ type: 'same', text: A[i] }); i++; j++; }
    else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) { out.push({ type: 'del', text: A[i] }); i++; }
    else { out.push({ type: 'add', text: B[j] }); j++; }
  }
  while (i < n) out.push({ type: 'del', text: A[i++] });
  while (j < m) out.push({ type: 'add', text: B[j++] });
  return out;
}
