const $ = (id) => document.getElementById(id);
const labels = {has_benefit:'優待あり', no_benefit:'優待なしを確認', pending:'確認中'};
const number = new Intl.NumberFormat('ja-JP');
const pageSize = 40;
let companies = [];
let page = 0;

function cell(row, content) {
  const td = row.insertCell();
  td.textContent = content;
  return td;
}

function companyRow(company) {
  const row = document.createElement('tr');
  const identity = cell(row, company.name);
  const code = document.createElement('span');
  code.className = 'metric-note';
  code.textContent = `${company.code} · ${company.market}`;
  identity.append(code);
  cell(row, labels[company.status]);
  cell(row, company.checkedOn || '—');
  const source = cell(row, '');
  if (company.sourceUrl) {
    const summary = document.createElement('span');
    summary.textContent = company.benefit || '';
    source.append(summary);
    if (company.shares) {
      const conditions = document.createElement('span');
      conditions.className = 'metric-note';
      conditions.textContent = [company.shares + '株', company.recordMonths?.split('|').map(month => month + '月').join('・'), company.holding].filter(Boolean).join(' · ');
      source.append(conditions);
    }
    const link = document.createElement('a');
    link.className = 'ir-source';
    link.href = company.sourceUrl;
    link.textContent = new URL(company.sourceUrl).hostname === 'www.release.tdnet.info' ? '公式開示PDF' : '公式IR';
    source.append(link);
  } else {
    source.textContent = '—';
  }
  return row;
}

function render() {
  const query = $('ir-search').value.trim().normalize('NFKC').toLowerCase();
  const status = $('ir-status').value;
  const matches = companies.filter(company => (!status || company.status === status) &&
    `${company.code} ${company.name}`.normalize('NFKC').toLowerCase().includes(query));
  const first = page * pageSize;
  const last = Math.min(first + pageSize, matches.length);
  $('ir-count').textContent = matches.length
    ? `${number.format(matches.length)}件中 ${number.format(first + 1)}〜${number.format(last)}件`
    : '該当する銘柄はありません。';
  $('ir-rows').replaceChildren(...matches.slice(first, last).map(companyRow));
  $('ir-pages').hidden = matches.length <= pageSize;
  $('ir-previous').disabled = page === 0;
  $('ir-next').disabled = last === matches.length;
}

(async () => {
  try {
    const catalog = await loadIrCatalog();
    companies = catalog.companies.sort((a, b) => (a.status === 'pending') - (b.status === 'pending') || a.code.localeCompare(b.code, 'ja'));
    $('ir-total').textContent = number.format(companies.length);
    for (const [id, status] of [['has','has_benefit'],['none','no_benefit'],['pending','pending']]) {
      $('ir-' + id).textContent = number.format(companies.filter(company => company.status === status).length);
    }
    $('ir-stats').hidden = false;
    $('ir-as-of').textContent = `${catalog.asOf} の上場銘柄`;
    $('ir-search').oninput = $('ir-status').onchange = () => { page = 0; render(); };
    $('ir-previous').onclick = () => { page--; render(); };
    $('ir-next').onclick = () => { page++; render(); };
    render();
  } catch {
    $('ir-count').textContent = '確認台帳を取得できませんでした。';
  }
})();
