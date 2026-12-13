async function applyApproved(catalog) {
  const options = {signal:AbortSignal.timeout(4500), cache:'no-store'};
  const url = 'https://raw.githubusercontent.com/6b5nkgm2k2-byte/yutai-tdnet-feed/main/ir-approved.json';
  const response = await fetch(url, {...options, credentials:'omit', redirect:'error'});
  if (!response.ok) return;
  const {entries} = await response.json();
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return;
  const strings = ['benefit', 'shares', 'holding', 'recordMonths'];
  for (const company of catalog.companies) {
    const update = entries[company.code];
    if (!update || !['has_benefit','no_benefit'].includes(update.status) ||
        !strings.every(key => typeof update[key] === 'string' && update[key].length <= 1000) ||
        !update.benefit.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(update.checkedOn) ||
        update.checkedOn < (company.checkedOn || '') || typeof update.sourceUrl !== 'string') continue;
    let source;
    try { source = new URL(update.sourceUrl); } catch { continue; }
    if (source.protocol !== 'https:' || source.username || source.password) continue;
    for (const key of [...strings, 'checkedOn', 'status']) company[key] = update[key];
    company.sourceUrl = source.href;
  }
}

async function loadIrCatalog() {
  const response = await fetch('./ir-catalog.json', {signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw Error('Catalog unavailable');
  const catalog = await response.json();
  await applyApproved(catalog).catch(() => {});
  return catalog;
}
