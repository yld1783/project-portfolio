"""Send only usage metadata from an OpenAI-compatible final response."""

import csv
import json
import sys
import urllib.request
from datetime import UTC, datetime


def send(rows, url="http://127.0.0.1:8731"):
    req = urllib.request.Request(
        url + "/api/events",
        json.dumps(rows).encode(),
        {"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.load(resp)


def capture(response, project, latency_ms=None, url="http://127.0.0.1:8731"):
    u = response["usage"]
    return send(
        [
            dict(
                uid=response["id"],
                project=project,
                model=response["model"],
                ts=datetime.fromtimestamp(response["created"], UTC)
                .replace(tzinfo=None)
                .isoformat(),
                tin=u["prompt_tokens"],
                tout=u["completion_tokens"],
                cached=(u.get("prompt_tokens_details") or {}).get("cached_tokens"),
                ok=1,
                latency=latency_ms,
            )
        ],
        url,
    )


if __name__ == "__main__":
    with open(sys.argv[1], encoding="utf-8-sig") as f:
        print(send([{k: v for k, v in row.items() if v} for row in csv.DictReader(f)]))
