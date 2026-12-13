"""Validate a licensed public-use metrics feed before recording it for the website."""
import json
import math
import os
import re
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen

source = os.environ["METRICS_SOURCE_URL"]
url = urlsplit(source)
if url.scheme != "https" or not url.hostname or url.username is not None:
    raise SystemExit("Set an HTTPS metrics source URL.")
with urlopen(source, timeout=25) as response:
    if urlsplit(response.url).scheme != "https":
        raise SystemExit("Invalid metrics source redirect.")
    raw = response.read(2_000_001)
if len(raw) > 2_000_000:
    raise SystemExit("Metrics response exceeds 2 MB.")
payload = json.loads(raw)
entries = payload["entries"]
if not isinstance(entries, list) or not entries:
    raise SystemExit("Expected a non-empty entries list.")

groups = (
    ("fiscalDate", ("revenueGrowth", "profitGrowth")),
    ("valuationDate", ("per", "pbr")),
)
verified = {}
for entry in entries:
    code = entry["code"]
    if not re.fullmatch(r"[A-Z0-9]{4}", code) or code in verified:
        raise SystemExit(f"Invalid or duplicate code: {code}")
    row = {}
    for date_key, keys in groups:
        values = [entry.get(key) for key in keys]
        if any(value is not None for value in values):
            if not all(type(value) in (int, float) and math.isfinite(value) for value in values):
                raise SystemExit(f"Invalid {date_key} metrics for {code}")
            row[date_key] = date.fromisoformat(entry[date_key]).isoformat()
            row.update(zip(keys, values))
    verified[code] = row
if not any(verified.values()):
    raise SystemExit("No usable metrics.")
output = Path("metrics.json")
temporary = output.with_suffix(".tmp")
temporary.write_text(json.dumps({"entries": verified}, sort_keys=True, ensure_ascii=False) + "\n", encoding="utf-8")
temporary.replace(output)
print(f"Validated {len(verified)} security codes.")
