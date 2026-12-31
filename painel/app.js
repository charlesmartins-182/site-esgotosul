import { parseHTML, analyze, summarize, pageUrl } from '/painel/shared/seo.js';
import { applyEdits } from '/painel/shared/html-edit.js';
import { LOCAIS, LOCAIS_LABEL, uid, csvToLinks, linksToCSV, normalizeLinks } from '/painel/shared/links.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

const state = {
  user: null,
  siteUrl: 'https://esgotosul.com.br',
  route: 'paginas',
  paginas: [],
  editor: null,
  links: null,
  linksLocal: LOCAIS[0],
  serpMode: 'mobile',
};

async function api(path, opts = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts,
  });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (res.status === 401 && path !== '/api/painel/auth') {
    showLogin();
    throw new Error((data && data.erro) || 'Sessão expirada.');
  }
  if (!res.ok) {
    const err = new Error((data && data.erro) || `Erro ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 3500);
}

function escHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ------------------------------------------------------------
 * Autenticação
 * ---------------------------------------------------------- */
function showLogin() {
  $('#login-screen').hidden = false;
  $('#app-shell').hidden = true;
}

function showApp(email) {
  state.user = email;
  $('#user-email').textContent = email;
  $('#login-screen').hidden = true;
  $('#app-shell').hidden = false;
}

async function initAuth() {
  try {
    const res = await api('/painel/api/auth');
    if (res.autenticado) {
      showApp(res.email);
      navigate('paginas');
    } else {
      showLogin();
    }
  } catch {
    showLogin();
  }
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#login-btn');
  const errEl = $('#login-erro');
  errEl.hidden = true;
  btn.disabled = true;
  btn.textContent = 'Entrando...';
  try {
    const res = await api('/painel/api/auth', {
      method: 'POST',
      body: JSON.stringify({
        email: $('#login-email').value.trim(),
        senha: $('#login-senha').value,
      }),
    });
    $('#login-senha').value = '';
    showApp(res.email);
    navigate('paginas');
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Entrar';
  }
});

$('#logout-btn').addEventListener('click', async () => {
  await api('/painel/api/auth', { method: 'DELETE' }).catch(() => {});
  showLogin();
});

/* ------------------------------------------------------------
 * Navegação
 * ---------------------------------------------------------- */
function navigate(route, param) {
  state.route = route;
  $$('.nav-tab').forEach((b) => b.classList.toggle('active', b.dataset.route === route));
  $('#view-paginas').hidden = route !== 'paginas';
  $('#view-editor').hidden = route !== 'editor';
  $('#view-links').hidden = route !== 'links';

  if (route === 'paginas') {
    if (!state.paginas.length) loadPaginas();
  } else if (route === 'editor' && param) {
    loadEditor(param);
  } else if (route === 'links') {
    if (!state.links) loadLinks();
  }
}

$$('.nav-tab').forEach((b) => b.addEventListener('click', () => navigate(b.dataset.route)));
$('#nav-home').addEventListener('click', () => navigate('paginas'));
$('#voltar-paginas').addEventListener('click', () => navigate('paginas'));

/* ------------------------------------------------------------
 * Tela 1: Páginas
 * ---------------------------------------------------------- */
async function loadPaginas() {
  $('#paginas-loading').hidden = false;
  $('#paginas-erro').hidden = true;
  try {
    const res = await api('/painel/api/paginas');
    state.siteUrl = res.siteUrl || state.siteUrl;
    state.paginas = res.paginas || [];
    renderPaginas();
  } catch (err) {
    $('#paginas-erro').textContent = err.message;
    $('#paginas-erro').hidden = false;
  } finally {
    $('#paginas-loading').hidden = true;
  }
}

function renderPaginas() {
  const q = $('#busca-paginas').value.trim().toLowerCase();
  const filtro = $('#filtro-semaforo').value;

  const counts = { total: state.paginas.length, verde: 0, amarelo: 0, vermelho: 0 };
  for (const p of state.paginas) {
    if (counts[p.level] != null) counts[p.level]++;
  }
  $('#st-total').textContent = counts.total;
  $('#st-verde').textContent = counts.verde;
  $('#st-amarelo').textContent = counts.amarelo;
  $('#st-vermelho').textContent = counts.vermelho;

  const filtered = state.paginas.filter((p) => {
    if (filtro === 'noindex' && p.index !== false) return false;
    if (['verde', 'amarelo', 'vermelho'].includes(filtro) && p.level !== filtro) return false;
    if (q) {
      const hay = `${p.arquivo} ${p.titulo || ''} ${p.keyword || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const labelMap = { verde: 'Bom', amarelo: 'Atenção', vermelho: 'Crítico' };
  const tbody = $('#paginas-tbody');
  tbody.innerHTML = filtered.map((p) => `
    <tr>
      <td>
        <span class="badge badge-${p.level}">${labelMap[p.level] || p.level} (${p.score})</span>
        ${p.index === false ? '<span class="badge badge-noindex">noindex</span>' : ''}
      </td>
      <td>
        <div class="page-title-cell">${escHtml(p.titulo || p.arquivo)}</div>
        <div class="page-file-cell">${escHtml(p.arquivo)}</div>
      </td>
      <td>${p.keyword ? escHtml(p.keyword) : '<span class="muted">—</span>'}</td>
      <td>${p.palavras != null ? p.palavras : '—'}</td>
      <td style="text-align:right">
        <button type="button" class="btn btn-outline btn-sm btn-editar" data-arquivo="${escHtml(p.arquivo)}">Editar</button>
      </td>
    </tr>
  `).join('');

  $$('.btn-editar').forEach((b) => {
    b.addEventListener('click', () => navigate('editor', b.dataset.arquivo));
  });
}

$('#busca-paginas').addEventListener('input', renderPaginas);
$('#filtro-semaforo').addEventListener('change', renderPaginas);
$('#refresh-paginas').addEventListener('click', loadPaginas);

/* ------------------------------------------------------------
 * Tela 2: Editor da Página
 * ---------------------------------------------------------- */
async function loadEditor(arquivo) {
  $('#ed-arquivo').textContent = arquivo;
  $('#ed-loading').hidden = false;
  $('#ed-erro').hidden = true;
  $('#ed-conteudo').hidden = true;
  try {
    const res = await api(`/painel/api/pagina?arquivo=${encodeURIComponent(arquivo)}`);
    state.editor = res;
    $('#ed-url-link').textContent = res.url;
    $('#ed-url-link').href = res.url;
    $('#f-keyword').value = res.keyword || '';
    $('#f-title').value = res.campos.title || '';
    $('#f-desc').value = res.campos.description || '';
    $('#f-canonical').value = res.campos.canonical || res.url;
    $('#f-index').checked = res.campos.index !== false;
    $('#f-index-label').textContent = $('#f-index').checked ? 'index' : 'noindex';
    $('#ed-conteudo').hidden = false;
    updateEditorLive();
  } catch (err) {
    $('#ed-erro').textContent = err.message;
    $('#ed-erro').hidden = false;
  } finally {
    $('#ed-loading').hidden = true;
  }
}

function updateCounter(el, meterEl, len, min, max) {
  el.textContent = `${len} / ${max}`;
  el.classList.remove('ok', 'warn', 'fail');
  const pct = Math.min(100, Math.round((len / max) * 100));
  meterEl.style.width = `${pct}%`;
  if (len === 0) {
    el.classList.add('fail');
    meterEl.style.background = 'var(--vermelho)';
  } else if (len >= min && len <= max) {
    el.classList.add('ok');
    meterEl.style.background = 'var(--verde)';
  } else if (len < min) {
    el.classList.add('warn');
    meterEl.style.background = 'var(--amarelo)';
  } else {
    el.classList.add('fail');
    meterEl.style.background = 'var(--vermelho)';
  }
}

function updateEditorLive() {
  if (!state.editor) return;
  const title = $('#f-title').value;
  const desc = $('#f-desc').value;
  const canonical = $('#f-canonical').value;
  const index = $('#f-index').checked;
  const keyword = $('#f-keyword').value.trim();

  $('#f-index-label').textContent = index ? 'index' : 'noindex';
  updateCounter($('#c-title'), $('#m-title'), title.length, 30, 60);
  updateCounter($('#c-desc'), $('#m-desc'), desc.length, 120, 160);

  // Prévia Google
  const maxTitle = state.serpMode === 'mobile' ? 58 : 65;
  const maxDesc = state.serpMode === 'mobile' ? 120 : 158;
  const trunc = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  $('#serp-url').textContent = canonical || state.editor.url;
  $('#serp-title').textContent = trunc(title || '(sem título)', maxTitle);
  $('#serp-desc').textContent = trunc(desc || '(sem meta description)', maxDesc);

  // Análise ao vivo sobre o HTML com as edições aplicadas
  const editedHtml = applyEdits(state.editor.html, { title, description: desc, canonical, index });
  const doc = parseHTML(editedHtml);
  const a = analyze(doc, {
    keyword,
    siteUrl: state.siteUrl,
    url: pageUrl(state.editor.arquivo, state.siteUrl),
  });
  const sum = summarize(a.checks);

  const badge = $('#ed-score-badge');
  badge.textContent = `${sum.score}/100`;
  badge.className = `score-badge badge-${sum.level}`;

  $('#ed-checks').innerHTML = a.checks.map((c) => `
    <div class="check-item">
      <span class="check-dot dot-${c.status}"></span>
      <div>
        <strong>${escHtml(c.label)}</strong>
        <div class="muted small">${escHtml(c.msg)}</div>
      </div>
    </div>
  `).join('');
}

['#f-keyword', '#f-title', '#f-desc', '#f-canonical'].forEach((sel) => {
  $(sel).addEventListener('input', updateEditorLive);
});
$('#f-index').addEventListener('change', updateEditorLive);
$('#ed-recarregar').addEventListener('click', () => {
  if (state.editor) loadEditor(state.editor.arquivo);
});

$$('.seg-btn').forEach((b) => {
  b.addEventListener('click', () => {
    state.serpMode = b.dataset.serp;
    $$('.seg-btn').forEach((x) => x.classList.toggle('active', x === b));
    $('#serp-box').className = `serp-box serp-${state.serpMode}`;
    updateEditorLive();
  });
});

$('#ed-salvar').addEventListener('click', async () => {
  if (!state.editor) return;
  const payload = {
    sha: state.editor.sha,
    dadosSha: state.editor.dadosSha,
    title: $('#f-title').value,
    description: $('#f-desc').value,
    canonical: $('#f-canonical').value.trim(),
    index: $('#f-index').checked,
    keyword: $('#f-keyword').value.trim(),
  };
  const endpoint = `/api/painel/pagina?arquivo=${encodeURIComponent(state.editor.arquivo)}`;

  try {
    const prev = await api(endpoint, { method: 'PUT', body: JSON.stringify({ ...payload, confirmar: false }) });
    if (prev.semAlteracoes) {
      toast('Nenhuma alteração detectada.');
      return;
    }
    const diffHtml = (prev.diff || []).slice(0, 60).map((d) => {
      const cls = d.type === 'del' ? 'diff-del' : 'diff-add';
      const prefix = d.type === 'del' ? '- ' : '+ ';
      return `<div class="${cls}">${escHtml(prefix + d.text)}</div>`;
    }).join('');

    const bodyHtml = `
      <p>Arquivo: <strong>${escHtml(prev.arquivo)}</strong></p>
      <p>Alterações: <strong>${escHtml((prev.resumo || []).join(', '))}</strong></p>
      ${diffHtml ? `<div class="diff-box">${diffHtml}</div>` : ''}
    `;

    openConfirmModal('Confirmar publicação da página', bodyHtml, async () => {
      const res = await api(endpoint, { method: 'PUT', body: JSON.stringify({ ...payload, confirmar: true }) });
      toast(`Publicado! Commit ${String(res.commit.sha).slice(0, 7)}`);
      await loadEditor(state.editor.arquivo);
      state.paginas = []; // força atualizar lista ao voltar
    });
  } catch (err) {
    toast(err.message);
  }
});

/* ------------------------------------------------------------
 * Tela 3: Links
 * ---------------------------------------------------------- */
async function loadLinks() {
  $('#links-loading').hidden = false;
  $('#links-erro').hidden = true;
  try {
    const res = await api('/api/painel/links');
    state.links = res;
    renderLinksTabs();
    renderLinksTable();
  } catch (err) {
    $('#links-erro').textContent = err.message;
    $('#links-erro').hidden = false;
  } finally {
    $('#links-loading').hidden = true;
  }
}

function renderLinksTabs() {
  $('#links-tabs').innerHTML = LOCAIS.map((l) => {
    const count = (state.links.grupos[l] || []).length;
    return `<button type="button" class="tab-btn ${l === state.linksLocal ? 'active' : ''}" data-local="${l}">
      ${escHtml(LOCAIS_LABEL[l])} (${count})
    </button>`;
  }).join('');
  $$('.tab-btn').forEach((b) => {
    b.addEventListener('click', () => {
      state.linksLocal = b.dataset.local;
      renderLinksTabs();
      renderLinksTable();
    });
  });
}

function renderLinksTable() {
  const local = state.linksLocal;
  $('#links-grupo-titulo').textContent = LOCAIS_LABEL[local] || local;
  const items = state.links.grupos[local] || [];
  const tbody = $('#links-tbody');
  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="muted">Nenhum link neste grupo.</td></tr>';
    return;
  }
  tbody.innerHTML = items.map((item, idx) => `
    <tr data-idx="${idx}">
      <td><input type="number" class="lk-ordem" value="${item.ordem}" min="1"></td>
      <td><input type="text" class="lk-texto" value="${escHtml(item.texto)}" placeholder="Texto do link"></td>
      <td><input type="text" class="lk-url" value="${escHtml(item.url)}" placeholder="/pagina ou https://..."></td>
      <td><input type="checkbox" class="lk-ativo" ${item.ativo ? 'checked' : ''}></td>
      <td style="text-align:right">
        <button type="button" class="btn btn-danger btn-sm lk-del">Remover</button>
      </td>
    </tr>
  `).join('');

  $$('#links-tbody tr').forEach((tr) => {
    const idx = Number(tr.dataset.idx);
    const item = items[idx];
    tr.querySelector('.lk-ordem').addEventListener('change', (e) => { item.ordem = Number(e.target.value) || 1; });
    tr.querySelector('.lk-texto').addEventListener('input', (e) => { item.texto = e.target.value; });
    tr.querySelector('.lk-url').addEventListener('input', (e) => { item.url = e.target.value; });
    tr.querySelector('.lk-ativo').addEventListener('change', (e) => { item.ativo = e.target.checked; });
    tr.querySelector('.lk-del').addEventListener('click', () => {
      items.splice(idx, 1);
      renderLinksTabs();
      renderLinksTable();
    });
  });
}

$('#links-add').addEventListener('click', () => {
  if (!state.links) return;
  const arr = state.links.grupos[state.linksLocal];
  arr.push({
    id: uid(),
    local: state.linksLocal,
    texto: '',
    url: '/',
    ordem: arr.length + 1,
    ativo: true,
  });
  renderLinksTabs();
  renderLinksTable();
});

$('#csv-import').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const text = await file.text();
  const parsed = csvToLinks(text);
  if (parsed.erro) {
    toast(parsed.erro);
    return;
  }
  state.links.grupos = parsed.grupos;
  renderLinksTabs();
  renderLinksTable();
  toast(`CSV importado!${parsed.ignoradas ? ` (${parsed.ignoradas} linhas ignoradas)` : ''}`);
});

$('#csv-export').addEventListener('click', () => {
  if (!state.links) return;
  const csv = linksToCSV(normalizeLinks({ grupos: state.links.grupos }).grupos);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'esgotosul-links.csv';
  a.click();
  URL.revokeObjectURL(a.href);
});

$('#links-salvar').addEventListener('click', async () => {
  if (!state.links) return;
  const payload = { sha: state.links.sha, grupos: state.links.grupos };
  try {
    const prev = await api('/api/painel/links', { method: 'PUT', body: JSON.stringify({ ...payload, confirmar: false }) });
    if (prev.semAlteracoes) {
      toast('Nenhuma alteração detectada.');
      return;
    }
    const bodyHtml = `
      <p>Arquivo: <strong>${escHtml(prev.arquivo)}</strong></p>
      <p>Antes: <strong>${prev.antes.total}</strong> links (${prev.antes.inativos} inativos)</p>
      <p>Depois: <strong>${prev.depois.total}</strong> links (${prev.depois.inativos} inativos)</p>
    `;
    openConfirmModal('Confirmar publicação de links', bodyHtml, async () => {
      const res = await api('/api/painel/links', { method: 'PUT', body: JSON.stringify({ ...payload, confirmar: true }) });
      toast(`Links publicados! Commit ${String(res.commit.sha).slice(0, 7)}`);
      await loadLinks();
    });
  } catch (err) {
    const extra = err.data && err.data.detalhes ? ` (${err.data.detalhes[0]})` : '';
    toast(err.message + extra);
  }
});

/* ------------------------------------------------------------
 * Modal de Confirmação
 * ---------------------------------------------------------- */
let modalAction = null;
function openConfirmModal(title, bodyHtml, onConfirm) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = bodyHtml;
  modalAction = onConfirm;
  $('#modal-backdrop').hidden = false;
}
function closeModal() {
  $('#modal-backdrop').hidden = true;
  modalAction = null;
}
$('#modal-close').addEventListener('click', closeModal);
$('#modal-cancel').addEventListener('click', closeModal);
$('#modal-confirm').addEventListener('click', async () => {
  if (!modalAction) return;
  const btn = $('#modal-confirm');
  btn.disabled = true;
  btn.textContent = 'Publicando...';
  try {
    await modalAction();
    closeModal();
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Confirmar e publicar no GitHub';
  }
});

initAuth();
