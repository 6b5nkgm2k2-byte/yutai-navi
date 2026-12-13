"""Publish year-over-year growth from comparable EDINET XBRL facts."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from io import BytesIO
import json
import os
from pathlib import Path
import re
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, build_opener
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZipFile
from zoneinfo import ZoneInfo

API = "https://api.edinet-fsa.go.jp/api/v2/"
REVENUE = ("NetSales", "RevenueIFRS", "Revenue", "OperatingRevenue1", "OperatingRevenue")
PROFIT = ("OperatingIncome", "OperatingProfitLossIFRS", "OperatingProfitLoss")
REPORTS = {"120", "130", "140", "150", "160", "170"}
XBRL = "{http://www.xbrl.org/2003/instance}"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def fetch(path, limit, **query):
    if path.startswith("documents"):
        query["Subscription-Key"] = os.environ["EDINET_API_KEY"]
    url = (API if path.startswith("documents") else "") + path
    try:
        with build_opener(NoRedirect).open(url + ("?" + urlencode(query) if query else ""), timeout=18) as response:
            body = response.read(limit + 1)
    except (URLError, OSError) as error:
        raise ValueError(f"Fetch failed ({getattr(error, 'code', type(error).__name__)})") from None
    if len(body) > limit:
        raise ValueError("Response too large")
    return body


def period_facts(xbrl):
    contexts = {}
    yen_units = set()
    for unit in xbrl.findall(XBRL + "unit"):
        if any((m.text or "").split(":")[-1] == "JPY" for m in unit.findall(XBRL + "measure")):
            yen_units.add(unit.get("id"))
    for context in xbrl.findall(XBRL + "context"):
        key = context.get("id", "")
        if not re.fullmatch(r"(?:Current|Prior[0-9]*)[A-Za-z]+Duration(?:_NonConsolidatedMember)?", key):
            continue
        members = [node for node in context.iter() if node.tag.rsplit("}", 1)[-1] in {"explicitMember", "typedMember"}]
        if members and (len(members) != 1 or (members[0].text or "").split(":")[-1] != "NonConsolidatedMember"):
            continue
        start = context.findtext(f"{XBRL}period/{XBRL}startDate")
        end = context.findtext(f"{XBRL}period/{XBRL}endDate")
        if start and end:
            contexts[key] = (date.fromisoformat(start), date.fromisoformat(end), {})
    for fact in xbrl:
        name = fact.tag.rsplit("}", 1)[-1]
        context = contexts.get(fact.get("contextRef"))
        if context is None or fact.get("unitRef") not in yen_units or name not in REVENUE + PROFIT:
            continue
        try:
            value = Decimal(fact.text or "")
        except InvalidOperation:
            continue
        if value.is_finite():
            context[2].setdefault(name, set()).add(value)
    return contexts


def comparable(xbrl, end):
    contexts = period_facts(xbrl)
    possibilities = []
    for key, (start, finish, now) in contexts.items():
        days = (finish - start).days + 1
        if not key.startswith("Current") or finish != end or not 75 <= days <= 370:
            continue
        for old_key, (old_start, old_end, prior) in contexts.items():
            if not old_key.startswith("Prior") or key.endswith("_NonConsolidatedMember") != old_key.endswith("_NonConsolidatedMember"):
                continue
            if any(not 362 <= (new - old).days <= 368 for new, old in ((start, old_start), (finish, old_end))):
                continue
            result = []
            for names in (REVENUE, PROFIT):
                for name in names:
                    if len(now.get(name, ())) == len(prior.get(name, ())) == 1:
                        current, previous = next(iter(now[name])), next(iter(prior[name]))
                        result.append(round(float((current / previous - 1) * 100), 1) if previous > 0 else None)
                        break
            if len(result) == 2 and None not in result:
                possibilities.append((not key.endswith("_NonConsolidatedMember"), days, result))
    if possibilities:
        return max(possibilities)[2]
    return None


def document_metrics(doc):
    identifier = doc["docID"]
    try:
        raw = fetch(f"documents/{identifier}", 45_000_000, type=1)
        with ZipFile(BytesIO(raw)) as archive:
            files = [item for item in archive.infolist()
                     if "/PublicDoc/" in item.filename and item.filename.endswith(".xbrl") and item.file_size <= 35_000_000]
            for item in files:
                values = comparable(ET.fromstring(archive.read(item)), date.fromisoformat(doc["periodEnd"]))
                if values is not None:
                    return {
                        "fiscalDate": doc["periodEnd"],
                        "revenueGrowth": values[0],
                        "profitGrowth": values[1],
                        "financialSource": f"https://disclosure2dl.edinet-fsa.go.jp/searchdocument/pdf/{identifier}.pdf",
                        "edinetDocument": identifier,
                        "edinetSubmittedAt": doc["submitDateTime"],
                    }
    except (BadZipFile, ET.ParseError, OSError, ValueError, ArithmeticError) as error:
        print(f"{identifier}: {type(error).__name__}")
    return None


def main():
    if not os.environ.get("EDINET_API_KEY"):
        raise SystemExit("Set the EDINET_API_KEY repository secret.")
    target = Path("metrics.json")
    data = json.loads(target.read_text()) if target.exists() else {"entries": {}}
    entries = data["entries"]
    catalog = json.loads(Path("docs/ir-catalog.json").read_text())
    codes = {row["code"] for row in catalog["companies"] if row["status"] == "has_benefit"}
    try:
        approved = fetch("https://raw.githubusercontent.com/6b5nkgm2k2-byte/yutai-tdnet-feed/main/ir-approved.json", 2_000_000)
        for code, row in json.loads(approved)["entries"].items():
            if row.get("status") == "has_benefit":
                codes.add(code)
            elif row.get("status") == "no_benefit":
                codes.discard(code)
    except (ValueError, KeyError):
        print("Using the bundled catalog for eligible securities.")
    today = datetime.now(ZoneInfo("Asia/Tokyo")).date()
    days = int(os.environ.get("EDINET_LOOKBACK", "0") or 0)
    if not 0 <= days <= 190:
        raise SystemExit("Lookback must be between 0 (automatic) and 190.")
    if not days:
        last = data.get("edinetScannedThrough")
        days = max(7, (today - date.fromisoformat(last)).days + 2) if last else 190
        days = min(days, 190)
    found = {}
    def filings(day):
        payload = json.loads(fetch("documents.json", 8_000_000, date=day.isoformat(), type=2))
        return payload["results"]
    with ThreadPoolExecutor(max_workers=4) as pool:
        for docs in pool.map(filings, (today-timedelta(days=i) for i in range(1, days+1))):
            for doc in docs:
                code = (doc.get("secCode") or "")[:4]
                identifier = doc.get("docID") or ""
                if (code not in codes or doc.get("docTypeCode") not in REPORTS or doc.get("xbrlFlag") != "1"
                    or doc.get("withdrawalStatus") != "0" or doc.get("disclosureStatus") != "0"
                    or not re.fullmatch(r"S[0-9A-Z]{7}", identifier)
                    or not doc.get("periodEnd") or not doc.get("submitDateTime")):
                    continue
                previous = entries.get(code, {})
                current = (doc["periodEnd"], doc["submitDateTime"])
                if current < (previous.get("fiscalDate", ""), previous.get("edinetSubmittedAt", "")):
                    continue
                if identifier == previous.get("edinetDocument"):
                    continue
                found.setdefault(code, []).append(doc)
    def newest(item):
        code, docs = item
        for doc in sorted(docs, key=lambda r: (r["periodEnd"], r["submitDateTime"]), reverse=True)[:3]:
            result = document_metrics(doc)
            if result is not None:
                return code, result
        return code, None
    updated = 0
    with ThreadPoolExecutor(max_workers=3) as pool:
        for code, result in pool.map(newest, found.items()):
            if result is not None:
                entries.setdefault(code, {}).update(result)
                updated += 1
    if found and not updated:
        raise SystemExit("No comparable results could be updated. Previous metrics were kept.")
    data["edinetScannedThrough"] = (today - timedelta(days=1)).isoformat()
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    temporary.replace(target)
    print(f"EDINET: {len(found)} issuers with candidate filings, {updated} updated.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError) as error:
        raise SystemExit(f"EDINET update failed ({type(error).__name__}). Existing metrics were kept.") from None
