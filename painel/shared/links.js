/* ============================================================
 * Links de header/footer — normalização, CSV e validação.
 * Funciona no navegador e na Edge Function.
 * ============================================================ */

export const LOCAIS = [
  'header_menu',
  'header_servicos',
  'footer_menu',
  'footer_servicos',
  'footer_cidades',
];

export const LOCAIS_LABEL = {
  header_menu: 'Header — Menu',
  header_servicos: 'Header — Serviços',
  footer_menu: 'Footer — Menu',
  footer_servicos: 'Footer — Serviços',
  footer_cidades: 'Footer — Cidades',
};

export function uid() {
  return 'l' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export function emptyGroups() {
  const g = {};
  for (const l of LOCAIS) g[l] = [];
  return g;
}

export function normalizeLinks(data) {
  const grupos = emptyGroups();
  const src = (data && data.grupos) || data || {};
  for (const local of LOCAIS) {
    const arr = Array.isArray(src[local]) ? src[local] : [];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      const url = String(item.url || '').trim();
      if (!url) continue;
      let ordem = parseInt(item.ordem, 10);
      if (!Number.isFinite(ordem)) ordem = grupos[local].length + 1;
      const ativo = !(item.ativo === false || item.ativo === 'false'
        || item.ativo === '0' || item.ativo === 'inativo' || item.ativo === 'não');
      grupos[local].push({
        id: item.id || uid(),
        local,
        texto: String(item.texto || '').trim(),
        url,
        ordem,
        ativo,
      });
    }
  }
  for (const local of LOCAIS) grupos[local].sort((a, b) => a.ordem - b.ordem);
  return { versao: 1, grupos };
}

/* ------------------------------------------------------------
 * CSV
 * ---------------------------------------------------------- */

function detectDelimiter(sample) {
  const first = String(sample).split(/\r?\n/).slice(0, 5).join('\n');
  const candidates = [';', ',', '\t', '|'];
  let best = ';';
  let bestCount = -1;
  for (const d of candidates) {
    const count = first.split(d).length - 1;
    if (count > bestCount) { bestCount = count; best = d; }
  }
  return best;
}

export function parseCSV(text) {
  const s = String(text || '').replace(/\r\n?/g, '\n');
  if (!s.trim()) return [];
  const delim = detectDelimiter(s);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === delim) {
      row.push(field); field = '';
    } else if (c === '\n') {
      row.push(field); rows.push(row); row = []; field = '';
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => String(v).trim() !== ''));
}

function normalizeHeader(h) {
  const s = String(h || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const map = {
    local: 'local', localizacao: 'local', grupo: 'local', secao: 'local', area: 'local',
    texto: 'texto', text: 'texto', label: 'texto', nome: 'texto', titulo: 'texto',
    url: 'url', link: 'url', href: 'url', endereco: 'url',
    ordem: 'ordem', order: 'ordem', posicao: 'ordem', ordem_: 'ordem',
    ativo: 'ativo', active: 'ativo', status: 'ativo', situacao: 'ativo',
  };
  return map[s] || s;
}

function parseAtivo(v) {
  const s = String(v == null ? '' : v).trim().toLowerCase();
  if (['0', 'false', 'nao', 'não', 'no', 'n', 'inativo', 'off', 'desativado', ''].includes(s)) return false;
  return true;
}

export function csvToLinks(text) {
  const rows = parseCSV(text);
  if (!rows.length) return { erro: 'CSV vazio.' };
  const header = rows[0].map(normalizeHeader);
  const idx = {
    local: header.indexOf('local'),
    texto: header.indexOf('texto'),
    url: header.indexOf('url'),
    ordem: header.indexOf('ordem'),
    ativo: header.indexOf('ativo'),
  };
  if (idx.local === -1 || idx.texto === -1 || idx.url === -1) {
    return { erro: 'O CSV precisa ter as colunas local, texto e url (cabeçalho na primeira linha).' };
  }
  const grupos = emptyGroups();
  let ignoradas = 0;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const local = String(r[idx.local] || '').trim();
    const texto = String(r[idx.texto] || '').trim();
    const url = String(r[idx.url] || '').trim();
    if (!url) { ignoradas++; continue; }
    if (!LOCAIS.includes(local)) { ignoradas++; continue; }
    let ordem = idx.ordem >= 0 ? parseInt(String(r[idx.ordem]).trim(), 10) : grupos[local].length + 1;
    if (!Number.isFinite(ordem)) ordem = grupos[local].length + 1;
    grupos[local].push({
      id: uid(),
      local,
      texto,
      url,
      ordem,
      ativo: idx.ativo >= 0 ? parseAtivo(r[idx.ativo]) : true,
    });
  }
  for (const local of LOCAIS) grupos[local].sort((a, b) => a.ordem - b.ordem);
  return { grupos, ignoradas };
}

function csvEscape(v) {
  const s = String(v == null ? '' : v);
  if (/[;"\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export function linksToCSV(grupos) {
  const linhas = ['local;texto;url;ordem;ativo'];
  for (const local of LOCAIS) {
    for (const item of (grupos[local] || [])) {
      linhas.push([local, item.texto, item.url, item.ordem, item.ativo ? 'sim' : 'nao'].map(csvEscape).join(';'));
    }
  }
  return linhas.join('\n') + '\n';
}

export function linksSummary(grupos) {
  const porLocal = {};
  let total = 0;
  let inativos = 0;
  for (const local of LOCAIS) {
    const n = (grupos[local] || []).length;
    porLocal[local] = n;
    total += n;
    inativos += (grupos[local] || []).filter((l) => !l.ativo).length;
  }
  return { total, porLocal, inativos };
}

export function validateLinks(grupos) {
  const erros = [];
  for (const local of LOCAIS) {
    const vistos = new Set();
    for (const item of grupos[local] || []) {
      if (!item.texto) erros.push(`${local}: link sem texto (${item.url})`);
      if (!/^(https?:\/\/|\/)/i.test(item.url)) erros.push(`${local}: URL inválida (${item.url})`);
      const chave = item.url.replace(/\/+$/, '');
      if (vistos.has(chave)) erros.push(`${local}: URL duplicada (${item.url})`);
      vistos.add(chave);
    }
  }
  return erros;
}
