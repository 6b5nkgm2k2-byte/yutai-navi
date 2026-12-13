const tdnetStatus = document.getElementById('tdnet-status');
const tdnetRows = document.getElementById('tdnet-rows');
const tdnetMore = document.getElementById('tdnet-more');

const newStatus = document.getElementById('new-status');
const newRows = document.getElementById('new-disclosures');

// The opening paragraph ties this follow-up to the December 3 introduction.
const verifiedIntroductions = new Set([
  'https://www.release.tdnet.info/inbs/140120261210594806.pdf',
]);

function isNewDisclosure(entry) {
  if (verifiedIntroductions.has(entry.url)) return true;
  const title = entry.title.normalize('NFKC').replace(/\s+/g, '');
  return /株主優待(?:制度)?(?:の)?(?:新設|導入)/.test(title) &&
    !/変更|拡充|追加|記念|廃止|訂正|再開|中止|延期/.test(title);
}

function disclosureRow(entry, summary) {
  const row = document.createElement('li');
  const metadata = document.createElement('div');
  metadata.className = 'tdnet-meta';
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = summary ? '原文確認済み' : '内容確認前';
  metadata.append(`${entry.display_date} · ${entry.name} (${entry.code}) `, badge);
  const link = document.createElement('a');
  link.href = entry.url;
  link.textContent = entry.title;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  row.append(metadata,link);
  if (summary) {
    const description = document.createElement('p');
    description.className = 'data-note tdnet-summary';
    description.textContent = summary;
    row.append(description);
  }
  return row;
}

function newDisclosureCard(entry, summary) {
  const card = document.createElement('a');
  card.className = 'new-card';
  card.href = entry.url;
  card.target = '_blank';
  card.rel = 'noopener noreferrer';

  const span = (className, text) => {
    const element = document.createElement('span');
    element.className = className;
    element.textContent = text;
    return element;
  };
  const top = span('card-top', '');
  const company = span('stock-id', '');
  const identity = document.createElement('span');
  const name = document.createElement('strong');
  name.textContent = entry.name;
  identity.append(name, span('code', entry.code));
  company.append(identity);
  top.append(company, span('badge', '新設'));

  const footer = span('card-foot', '');
  footer.append(
    span('', `発表 ${entry.display_date}`),
    span('', summary ? '原文確認済み・公式PDF' : '条件確認中・公式PDF'),
  );
  card.append(top, span('card-benefit', summary || entry.title), footer);
  return card;
}

async function readGithubFeed() {
  const options = {signal:AbortSignal.timeout(5000),cache:'no-store'};
  const url = 'https://raw.githubusercontent.com/6b5nkgm2k2-byte/yutai-tdnet-feed/main/tdnet.json';
  const response = await fetch(url, {...options,credentials:'omit',redirect:'error'});
  if (!response.ok) return null;
  const data = await response.json();
  if (!Array.isArray(data?.dates) || !data.dates.length ||
      !Number.isFinite(Date.parse(data.updatedAt)) || !Array.isArray(data.entries) ||
      !data.entries.every(entry =>
        typeof entry?.title === 'string' && typeof entry.name === 'string' &&
        /^[A-Z0-9]{4}$/.test(entry.code) && data.dates.includes(entry.display_date) &&
        /^https:\/\/www\.release\.tdnet\.info\/inbs\/[0-9]+\.pdf$/.test(entry.url)
      )) return null;
  return {...data,scheduled:true};
}

(async () => {
  try {
    let data = await readGithubFeed().catch(() => null);
    if (!data) {
      const response = await fetch('./tdnet-snapshot.json',{signal:AbortSignal.timeout(20000),cache:'no-store'});
      if (!response.ok) throw Error('TDnet unavailable');
      data = {...await response.json(), stale:true};
    }
    const reviews = await fetch('./tdnet-reviews.json', {signal:AbortSignal.timeout(5000)}).then(result => result.ok ? result.json() : {}).catch(() => ({}));
    const dates = data.dates.length > 1 ? `${data.dates.at(-1)}〜${data.dates[0]}` : data.dates[0];
    const status = data.stale ? '保存済みの発表を表示中' : data.partial ? '取得できた発表を表示中（一部の開示は取得できませんでした）' : data.scheduled ? '定期取得データ' : 'TDnetから取得';
    const updated = data.updatedAt
      ? new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',dateStyle:'short',timeStyle:'short'}).format(new Date(data.updatedAt)) + ' JST'
      : '';
    tdnetStatus.textContent = `${status}${dates ? ' · ' + dates : ''} · ${data.entries.length}件${updated ? ' · データ更新 ' + updated : ''}`;
    const pageSize = 5;
    let shown = 0;
    function showMoreDisclosures() {
      const next = data.entries.slice(shown, shown + pageSize);
      tdnetRows.append(...next.map(entry => disclosureRow(entry, reviews[entry.url])));
      shown += next.length;
      tdnetMore.hidden = shown >= data.entries.length;
    }
    tdnetMore.onclick = showMoreDisclosures;
    showMoreDisclosures();
    const introductions = data.entries.filter(isNewDisclosure).sort((a,b) => {
      return b.display_date.localeCompare(a.display_date) ||
        Number(verifiedIntroductions.has(b.url)) - Number(verifiedIntroductions.has(a.url));
    });
    const latestByCode = [...new Map(introductions.slice().reverse().map(entry => [entry.code, entry])).values()].reverse();
    newRows.replaceChildren(...latestByCode.map(entry => newDisclosureCard(entry, reviews[entry.url])));
    newStatus.textContent = latestByCode.length
      ? `${status} · ${latestByCode.length}件`
      : `取得できた開示（${dates || '対象期間'}）に新設・導入の発表はありません。`;
  } catch {
    tdnetStatus.textContent = '発表を取得できませんでした。TDnetの開示一覧で確認できます。';
    newStatus.textContent = '新設の発表を取得できませんでした。';
  }
})();
