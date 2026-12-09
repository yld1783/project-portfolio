"""Export blinded candidates and score an independently annotated CSV."""

import argparse
import csv
import json
import random
from pathlib import Path

from evaluate import compare
from scent import Catalogue, normalize, candidates

ROOT = Path(__file__).parent
COLUMNS = ("case_id", "request", "candidate_id", "candidate", "notes", "forms", "intensity", "grade")


def sheets(catalogue: Catalogue, cases: list[dict], seed: int) -> list[dict]:
    randomizer = random.Random(seed)
    rows = []
    for case in cases:
        pool = candidates(catalogue, normalize(case["intent"], catalogue), "scene")
        randomizer.shuffle(pool)
        for item in pool:
            rows.append({
                "case_id": case["id"], "request": case["description"], "candidate_id": item["id"],
                "candidate": item["name"], "notes": " / ".join(note["name"] for note in item["notes"]),
                "forms": " / ".join(item["forms"]), "intensity": item["intensity"], "grade": "",
            })
    return rows


def score_file(catalogue: Catalogue, cases: list[dict], review: Path) -> dict:
    expected = {(row["case_id"], row["candidate_id"]) for row in sheets(catalogue, cases, 0)}
    labels = {}
    with review.open(encoding="utf-8-sig", newline="") as file:
        for row in csv.DictReader(file):
            key = (row["case_id"], row["candidate_id"])
            grade = row.get("grade", "").strip()
            if key not in expected or key in labels or grade not in {"0", "1", "2", "3"}:
                raise ValueError(f"Invalid or duplicate review row: {key}")
            labels[key] = int(grade)
    if labels.keys() != expected:
        raise ValueError(f"Missing grades for {len(expected - labels.keys())} rows")
    labelled = [
        {**case, "relevance": {candidate: grade for (case_id, candidate), grade in labels.items()
                               if case_id == case["id"]}}
        for case in cases
    ]
    report = compare(catalogue, labelled)
    report["note"] = "使用提交的盲评标注，按同一硬约束和候选集比较。"
    return report


def main() -> None:
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(required=True, dest="action")
    export = commands.add_parser("export")
    export.add_argument("file", type=Path)
    export.add_argument("--seed", type=int, default=1204)
    score = commands.add_parser("score")
    score.add_argument("file", type=Path)
    score.add_argument("--report", type=Path)
    args = parser.parse_args()
    catalogue = Catalogue()
    cases = json.loads((ROOT / "data" / "review_queries.json").read_text(encoding="utf-8-sig"))["cases"]
    if args.action == "export":
        rows = sheets(catalogue, cases, args.seed)
        with args.file.open("x", newline="", encoding="utf-8-sig") as output:
            writer = csv.DictWriter(output, fieldnames=COLUMNS)
            writer.writeheader()
            writer.writerows(rows)
        print(f"Wrote a blind review sheet with {len(rows)} case/candidate pairs.")
    else:
        report = json.dumps(score_file(catalogue, cases, args.file), ensure_ascii=False, indent=2)
        if args.report:
            with args.report.open("x", encoding="utf-8") as output:
                output.write(report + "\n")
        else:
            print(report)


if __name__ == "__main__":
    main()
