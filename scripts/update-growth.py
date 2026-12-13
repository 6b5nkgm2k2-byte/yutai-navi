"""Read recent earnings reports from a small allowlist of issuer IR libraries."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
import sys
import unicodedata
from urllib.parse import urljoin, urlsplit
from urllib.request import urlopen

LIBRARIES = {
    "1605": ("https://www.inpex.com/ir/library/result.html", r"/ir/library/upload/result\d{8}\.pdf$"),
    "2425": ("https://www.care.co.jp/ir/library/tanshin", r"/(?:tanshin_[1-4]q_fy\d{4}|ir_[0-9]+_[1-4]Qtanshin)\.pdf$"),
    "4661": ("https://www.olc.co.jp/ja/ir/reports/financial.html", r"/file/olc-corp/dam/[^/]+/\d+\.pdf$"),
}


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.hrefs = []

    def handle_starttag(self, tag, attrs):
        if tag == "a" and (href := dict(attrs).get("href")):
            self.hrefs.append(href)


def download(url, max_size):
    with urlopen(url, timeout=12) as response:
        if urlsplit(url).hostname != urlsplit(response.url).hostname:
            raise ValueError("Unexpected redirect")
        raw = response.read(max_size + 1)
    if len(raw) > max_size:
        raise ValueError("Report size exceeded")
    return raw


def read_report(code, source, raw):
    output = subprocess.run(
        ["pdftotext", "-f", "1", "-l", "1", "-layout", "-", "-"],
        input=raw, capture_output=True, check=True, timeout=10,
    )
    text = unicodedata.normalize("NFKC", output.stdout.decode())
    text = re.sub(r"[ \t]+", " ", text)
    if not re.search(r"コ\s*ー\s*ド[^\n]*\b" + code + r"\b", text) or not re.search(r"売上(?:高|収益).{0,50}営業利益", text):
        raise ValueError("Unexpected issuer or earnings columns")
    periods = re.search(r"(20\d\d)年\s*\d{1,2}月\s*\d{1,2}日\s*[～〜~]\s*(20\d\d)年\s*(\d{1,2})月\s*(\d{1,2})日", text)
    number = r"[△▲−-]?\s*\d[\d,]*(?:\.\d+)?"
    row = re.search(rf"(?m)^\s*20\d\d年\s*\d{{1,2}}月期[^\d\n]*(?:第[1-4]四半期)?[^\d\n]*\s+(\d[\d,]*)\s+({number})\s+({number})\s+({number})(?=\s)", text)
    if not periods or not row:
        raise ValueError("Unable to verify comparative results")
    _, year, month, day = (int(value) for value in periods.groups())

    def decimal(value):
        return float(value.replace(",", "").replace(" ", "").translate(str.maketrans("△▲−", "---")))

    if decimal(row[1]) <= 0 or decimal(row[3]) <= 0:
        raise ValueError("Nonpositive current revenue or operating profit")
    return {
        "fiscalDate": date(year, month, day).isoformat(),
        "revenueGrowth": decimal(row[2]),
        "profitGrowth": decimal(row[4]),
        "financialSource": source,
    }


def check_issuer(item):
    code, (library, pattern) = item
    try:
        links = Links()
        links.feed(download(library, 2_000_000).decode("utf-8", errors="replace"))
        host = "data.swcms.net" if code == "4661" else urlsplit(library).hostname
        urls = dict.fromkeys(urljoin(library, href) for href in links.hrefs)
        recent = [
            url for url in urls
            if urlsplit(url).scheme == "https" and urlsplit(url).hostname == host
            and re.search(pattern, urlsplit(url).path, re.I)
        ][:4]
        if not recent:
            raise ValueError("No decision report links")
        results = []
        for url in recent:
            try:
                results.append(read_report(code, url, download(url, 10_000_000)))
            except (OSError, ValueError, subprocess.SubprocessError):
                continue
        return code, max(results, key=lambda row: row["fiscalDate"])
    except (OSError, ValueError) as error:
        print(f"{code}: {error}", file=sys.stderr)
        return code, None


def main():
    output = Path("metrics.json")
    existing = json.loads(output.read_text()) if output.exists() else {"entries": {}}
    entries = existing["entries"]
    with ThreadPoolExecutor(3) as pool:
        results = list(pool.map(check_issuer, LIBRARIES.items()))
    if not any(row for _, row in results):
        raise SystemExit("No issuer reports verified. The existing feed was kept.")
    for code, row in results:
        if row and row["fiscalDate"] >= entries.get(code, {}).get("fiscalDate", ""):
            entries.setdefault(code, {}).update(row)
    temporary = output.with_suffix(".tmp")
    temporary.write_text(json.dumps(existing, ensure_ascii=False, sort_keys=True, indent=2) + "\n")
    temporary.replace(output)


if __name__ == "__main__":
    main()
