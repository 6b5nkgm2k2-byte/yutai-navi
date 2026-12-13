const icons = {
  trend: '<path d="M3 18l6-6 4 4 7-9m-6 0h6v6"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12M12 8H8a2.5 2.5 0 1 1 2.5-2.5L12 8Zm0 0h4a2.5 2.5 0 1 0-2.5-2.5L12 8Z"/>',
  bookmark: '<path d="M6 5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16l-6-4-6 4z"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  sparkles: '<path d="m12 3 2.1 5.9L20 11l-5.9 2.1L12 19l-2.1-5.9L4 11l5.9-2.1L12 3ZM5 2v6M2 5h6m12 10v6m-3-3h6"/>',
  list: '<rect x="4" y="4" width="16" height="17" rx="3"/><path d="M9 4V3h6v1M8 10h.01M11 10h5m-8 5h.01M11 15h5"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  bag: '<path d="M5 8h14l2 13H3L5 8Zm4 2V6a3 3 0 1 1 6 0v4"/>',
  utensils: '<path d="M4 3v5a3 3 0 0 0 6 0V3M7 3v18m13 0V3c-3 1-4 4-4 8h4"/>',
  ticket: '<path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4V7Zm11 1v1m0 2v2m0 2v1"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
let entries = [];
let catalogRows = [];
let catalogStatus = '確認台帳を読み込み中';
let metrics = {};
let pickMode = 'growth';
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const $ = (id) => document.getElementById(id);
const yen = (amount) => amount == null ? '—' : `${amount.toLocaleString('ja-JP')}円`;
const sharesLabel = (entry) => entry.shares == null ? '—' : `${entry.shares}株`;
const percent = (value) => value == null ? '—' : `${value.toFixed(2)}%`;
const yieldLabel = (entry) => percent(entry.totalYield);
const monthLabel = (entry) => entry.recordMonths?.length ? entry.recordMonths.map((month) => `${month}月`).join('・') : '未登録';
const changes = {new:'新設', changed:'変更', discontinued:'廃止'};
const dateNote = (label, date) => date ? `<span class="metric-note">${label} ${escapeHtml(date)}</span>` : '';
$('month').append(...Array.from({length:12}, (_, index) => new Option(`${index + 1}月`, index + 1)));
let saved = new Set();
try {
  const previous = JSON.parse(localStorage.getItem('yutai-saved') || '[]');
  if (Array.isArray(previous)) saved = new Set(previous.filter((code) => typeof code === 'string'));
} catch {}
let mode = 'all';
const listPageSize = 5;
let listPage = 0;
const stockId = (entry) => `<span class="stock-id"><span class="company-icon ${entry.tone || ''}">${icon(entry.icon)}</span><span><strong>${escapeHtml(entry.name)}</strong><span class="code">${escapeHtml(entry.code)}</span></span></span>`;
document.querySelectorAll('[data-icon]').forEach((element) => { element.innerHTML = icon(element.dataset.icon); });
function renderSections() {
  const category = $('category').value;
  $('category').replaceChildren(new Option('すべてのカテゴリ', ''), ...[...new Set(entries.map((entry) => entry.category))].map((name) => new Option(name, name)));
  $('category').value = [...$('category').options].some((option) => option.value === category) ? category : '';
  $('data-status').textContent = catalogStatus;
  renderPicks();
}
function renderPicks() {
  const growth = pickMode === 'growth';
  $('growth').setAttribute('aria-pressed', growth);
  $('value').setAttribute('aria-pressed', !growth);
  $('pick-rule').textContent = (growth
    ? '前年同期比で増収・営業増益の銘柄を、営業利益の伸び率が高い順に表示します。'
    : 'PERが0倍超15倍以下、PBRが0倍超1倍以下の銘柄を、PERが低い順に表示します。');
  const eligible = entries.filter(entry => growth ? entry.fiscalDate : entry.valuationDate);
  const candidates = growth
    ? eligible.filter((entry) => entry.revenueGrowth > 0 && entry.profitGrowth > 0).sort((a,b) => b.profitGrowth - a.profitGrowth)
    : eligible.filter((entry) => entry.per > 0 && entry.per <= 15 && entry.pbr > 0 && entry.pbr <= 1).sort((a,b) => a.per - b.per);
  $('pick-cards').innerHTML = candidates.length ? candidates.slice(0, 3).map((entry) => `
    <button type="button" class="new-card" data-detail="${escapeHtml(entry.code)}">
      <span class="card-top">${stockId(entry)}</span>
      <span class="card-benefit">${escapeHtml(entry.benefit)}</span>
      <span class="card-foot">${growth
        ? `<span>売上高 <strong>+${entry.revenueGrowth}%</strong></span><span>営業利益 <strong>+${entry.profitGrowth}%</strong></span>`
        : `<span>PER <strong>${entry.per}倍</strong></span><span>PBR <strong>${entry.pbr}倍</strong></span>`}</span>
      ${dateNote(growth ? '決算期末' : '株価指標の基準日', growth ? entry.fiscalDate : entry.valuationDate)}
    </button>`).join('') : `<p class="data-note">${eligible.length ? 'この条件に該当する銘柄はありません。' : 'この区分の株価・業績データは準備中です。'}</p>`;
}
$('growth').onclick = () => { pickMode = 'growth'; renderPicks(); };
$('value').onclick = () => { pickMode = 'value'; renderPicks(); };

function renderData() {
  entries = catalogRows.map(entry => ({...entry, ...metrics[entry.code]}));
  const hasValuation = entries.some(entry => entry.cost != null);
  $('budget').closest('label').style.display = hasValuation ? '' : 'none';
  for (const option of $('sort').options) {
    if (['yield', 'cost'].includes(option.value)) option.disabled = !hasValuation;
  }
  if ($('sort').selectedOptions[0]?.disabled) $('sort').value = 'default';
  if (!hasValuation) $('budget').value = '';
  renderSections();
  render();
}

async function refreshMetrics() {
  try {
    const response = await fetch('https://raw.githubusercontent.com/6b5nkgm2k2-byte/yutai-navi/HEAD/metrics.json',
      {cache:'no-store', credentials:'omit', signal:AbortSignal.timeout(5000)});
    if (!response.ok) return;
    const result = (await response.json()).entries;
    if (!result || typeof result !== 'object' || Array.isArray(result)) return;
    const cleaned = Object.create(null);
    for (const [code, row] of Object.entries(result)) {
      if (!/^[A-Z0-9]{4}$/.test(code) || !row || typeof row !== 'object') continue;
      cleaned[code] = {};
      if (typeof row.financialSource === 'string' && /^https:\/\//.test(row.financialSource)) {
        cleaned[code].financialSource = row.financialSource;
      }
      for (const [date, first, second] of [
        ['fiscalDate','revenueGrowth','profitGrowth'],
        ['valuationDate','per','pbr'],
      ]) {
        if (typeof row[date] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row[date]) ||
            !Number.isFinite(row[first]) || !Number.isFinite(row[second])) continue;
        cleaned[code][date] = row[date];
        cleaned[code][first] = row[first];
        cleaned[code][second] = row[second];
      }
    }
    metrics = cleaned;
    renderData();
  } catch {
    // Keep the last successfully loaded metrics for this visit.
  }
}

async function refreshCatalog() {
  try {
    const catalog = await loadIrCatalog();
    catalogRows = catalog.companies.filter(company => company.status === 'has_benefit').map(company => ({
      ...company,
      icon:'gift',
      category:'未分類',
      shares:Number(company.shares) > 0 ? Number(company.shares) : null,
      recordMonths:(company.recordMonths || '').split('|').map(Number).filter(month => month >= 1 && month <= 12),
    }));
    catalogStatus = '公式資料確認済み';
  } catch {
    if (!catalogRows.length) catalogStatus = '確認台帳を取得できませんでした';
  }
  renderData();
}

function render() {
  const query = $('search').value.trim().normalize('NFKC').toLowerCase();
  const category = $('category').value;
  const sort = $('sort').value;
  const month = Number($('month').value);
  const budget = Number($('budget').value);
  const results = entries.filter((entry) =>
    (mode !== 'new' || (entry.isNew && entry.change !== 'discontinued')) && (mode !== 'saved' || saved.has(entry.code)) &&
    (!category || entry.category === category) &&
    (!month || entry.recordMonths?.includes(month)) && (!budget || (entry.cost != null && entry.cost <= budget)) &&
    `${entry.name} ${entry.code}`.normalize('NFKC').toLowerCase().includes(query)
  );
  if (sort === 'yield') results.sort((a, b) => (b.totalYield ?? -1) - (a.totalYield ?? -1));
  if (sort === 'cost') results.sort((a, b) => (a.cost ?? Infinity) - (b.cost ?? Infinity));
  if (sort === 'shares') results.sort((a, b) => (a.shares ?? Infinity) - (b.shares ?? Infinity));
  $('list-title').textContent = { all:'株主優待一覧', new:'新設の株主優待一覧', saved:'お気に入りの株主優待' }[mode];
  $('saved-toggle').setAttribute('aria-pressed', mode === 'saved');
  $('saved-toggle').setAttribute('aria-label', `お気に入り（${saved.size}件）`);
  $('saved-count').hidden = !saved.size;
  $('saved-count').textContent = saved.size;
  const pages = Math.max(1, Math.ceil(results.length / listPageSize));
  listPage = Math.min(listPage, pages - 1);
  const start = listPage * listPageSize;
  const end = Math.min(start + listPageSize, results.length);
  $('count').textContent = results.length ? `${results.length}件中 ${start + 1}〜${end}件` : '0件';
  $('list-pages').hidden = pages === 1;
  $('list-page').textContent = `${listPage + 1} / ${pages}`;
  $('list-prev').disabled = listPage === 0;
  $('list-next').disabled = listPage + 1 === pages;
  $('reset').hidden = !(query || category || month || budget || sort !== 'default' || mode !== 'all');
  $('empty').hidden = !!results.length;
  $('empty').textContent = mode === 'saved' && !saved.size ? 'お気に入りに登録された銘柄はありません。' : !entries.length ? catalogStatus : '条件に一致する株主優待が見つかりませんでした。';
  $('rows').innerHTML = results.slice(start, end).map((entry) => `
    <tr>
      <td><button type="button" class="stock-button" data-detail="${escapeHtml(entry.code)}">${stockId(entry)}</button></td>
      <td>${escapeHtml(entry.benefit)}<span class="metric-note">権利確定 ${monthLabel(entry)}${entry.change && entry.change !== 'new' ? ` · ${changes[entry.change]}` : ''}</span></td>
      <td>${sharesLabel(entry)}${entry.cost == null ? '' : `<span class="metric-note">${yen(entry.cost)}</span>`}</td>
      <td class="yield">${entry.change === 'discontinued' ? '—' : yieldLabel(entry)}${entry.dividendYield == null ? '' : `<span class="metric-note">配当 ${percent(entry.dividendYield)}${entry.change === 'discontinued' ? '' : ` / 優待 ${percent(entry.benefitYield)}`}</span>`}</td>
      <td><button type="button" class="bookmark-button" data-save="${escapeHtml(entry.code)}" aria-pressed="${saved.has(entry.code)}" aria-label="${escapeHtml(entry.name)}のお気に入り">${icon('bookmark')}</button></td>
    </tr>`).join('');
}
function selectMode(nextMode, scroll = true) {
  mode = nextMode;
  listPage = 0;
  $('search').value = '';
  $('category').value = '';
  $('sort').value = 'default';
  $('month').value = '';
  $('budget').value = '';
  render();
  if (scroll) $('benefits').scrollIntoView();
}
$('saved-toggle').onclick = () => selectMode(mode === 'saved' ? 'all' : 'saved');
$('reset').onclick = () => { selectMode('all', false); $('search').focus(); };
function applyFilters() {
  listPage = 0;
  render();
}
function changeListPage(step) {
  listPage = Math.max(0, listPage + step);
  render();
  $('count').focus({preventScroll:true});
  $('count').scrollIntoView({block:'start'});
}
$('list-prev').onclick = () => changeListPage(-1);
$('list-next').onclick = () => changeListPage(1);
$('search').oninput = applyFilters;
for (const id of ['category','sort','month','budget']) $(id).onchange = applyFilters;
document.querySelectorAll('a[href="#benefits"]').forEach((link) => link.addEventListener('click', () => selectMode('all', false)));
function updateNavigation() {
  document.querySelectorAll('.nav-link').forEach((link) => link.classList.toggle('active', link.hash === (['#new','#picks'].includes(location.hash) ? location.hash : '#benefits')));
}
window.addEventListener('hashchange', updateNavigation);
updateNavigation();
const dialog = $('detail');
$('close-detail').onclick = () => dialog.close();
dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
document.addEventListener('click', (event) => {
  const saveButton = event.target.closest('[data-save]');
  if (saveButton) {
    const code = saveButton.dataset.save;
    if (saved.has(code)) saved.delete(code);
    else saved.add(code);
    try { localStorage.setItem('yutai-saved', JSON.stringify([...saved])); } catch {}
    render();
    (document.querySelector(`[data-save="${code}"]`) || $('saved-toggle')).focus();
    return;
  }
  const detailButton = event.target.closest('[data-detail]');
  if (!detailButton) return;
  const entry = entries.find(({code}) => code === detailButton.dataset.detail);
  const discontinued = entry.change === 'discontinued';
  const detailField = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  $('detail-body').innerHTML = `
    <div class="stock-id"><span class="company-icon ${entry.tone || ''}">${icon(entry.icon)}</span><div><h2 id="detail-title">${escapeHtml(entry.name)}</h2><span class="code">${escapeHtml(entry.code)} · ${escapeHtml(entry.category)}</span></div></div>
    <p>${escapeHtml(entry.benefit)}</p>
    <dl class="detail-grid">
      ${detailField('必要株数', sharesLabel(entry))}
      ${detailField('必要投資額', yen(entry.cost))}
      ${detailField('権利確定月', monthLabel(entry))}
      ${detailField('継続保有条件', escapeHtml(entry.holding || '未登録'))}
      ${detailField('総合利回り', discontinued ? '—' : yieldLabel(entry))}
      ${detailField('配当利回り', percent(entry.dividendYield))}
      ${detailField('優待利回り', discontinued || entry.benefitYield === null ? '—' : percent(entry.benefitYield))}
      ${detailField('年間配当額', yen(entry.dividend))}
      ${detailField('年間優待換算額', discontinued ? '—' : entry.value == null ? '換算なし' : yen(entry.value))}
    </dl>
    ${entry.change ? `<span class="badge">${changes[entry.change]}</span>` : ''}
    ${dateNote('発表日', entry.announcedOn)}
    ${dateNote(entry.isNew ? '初回の権利確定' : '適用時期', entry.startsOn)}
    ${dateNote('優待条件の確認日', entry.checkedOn)}
    ${entry.financialSource ? `<p><a href="${escapeHtml(entry.financialSource)}" target="_blank" rel="noopener noreferrer">決算短信を確認</a></p>` : ''}
    ${entry.sourceUrl ? `<p><a class="text-button" href="${escapeHtml(entry.sourceUrl)}" target="_blank" rel="noopener noreferrer">公式の優待情報を確認 ${icon('arrow')}</a></p>` : ''}`;
  dialog.setAttribute('aria-labelledby', 'detail-title');
  dialog.showModal();
});
renderData();
refreshCatalog();
refreshMetrics();
setInterval(() => { refreshCatalog(); refreshMetrics(); }, 60_000);
