"""Reproduce the three ranking variants on the fixed local development cases."""

import json
import math
from pathlib import Path
from statistics import mean

from scent import Catalogue, MODES, normalize, recommend

ROOT = Path(__file__).parent


def discounted(grades: list[int]) -> float:
    return sum((2**grade - 1) / math.log2(position + 2)
               for position, grade in enumerate(grades[:3]))


def compare(catalogue: Catalogue, cases: list[dict]) -> dict:
    reports = []
    metrics = {}
    for mode in MODES:
        scores, returned, conflicts, diverse = [], 0, 0, []
        empty_matches = 0
        for case in cases:
            intent = normalize(case["intent"], catalogue)
            ratings = case["relevance"]
            invalid = [item for item in ratings
                       if item not in catalogue.blend_by_id or type(ratings[item]) is not int
                       or not 0 <= ratings[item] <= 3]
            if invalid:
                raise ValueError(f"{case['id']}: invalid labelled candidates {invalid}")
            ranked = recommend(catalogue, intent, mode)
            eligible = recommend(catalogue, intent, mode, limit=len(catalogue.blends))
            gold = {item["id"]: ratings.get(item["id"], 0) for item in eligible}
            ideal = discounted(sorted(gold.values(), reverse=True))
            grades = [gold[item["id"]] for item in ranked]
            score = discounted(grades) / ideal if ideal else None
            if score is not None:
                scores.append(score)
            if not eligible:
                empty_matches += not ranked
            returned += len(ranked)
            diverse.append(len({item["families"][0] for item in ranked}))
            for item in ranked:
                conflicting = (
                    any(note["id"] in intent["avoid_notes"] for note in item["notes"])
                    or bool(set(item["families"]).intersection(intent["avoid_families"]))
                    or any(form in intent["avoid_forms"] for form in item["forms"])
                    or (intent["forms"] and any(form not in intent["forms"] for form in item["forms"]))
                    or (not intent["allow_combustion"] and
                        any(catalogue.taxonomy["forms"][form]["combustion"] for form in item["forms"]))
                )
                conflicts += bool(conflicting)
            reports.append({"case": case["id"], "mode": mode, "top3": [item["id"] for item in ranked],
                            "grades": grades, "ndcg_at_3": None if score is None else round(score, 4)})
        metrics[mode] = {"ndcg_at_3": round(mean(scores), 4) if scores else 0.0,
                         "scored_cases": len(scores), "empty_matches": empty_matches,
                         "returned": returned, "conflicts": conflicts,
                         "mean_top3_families": round(mean(diverse), 3)}
    return {"cases": len(cases), "metrics": metrics, "details": reports,
            "case_notes": {case["id"]: case["description"] for case in cases},
            "blend_names": {item["id"]: item["name"] for item in catalogue.blends},
            "note": "同一目录、同一硬约束、自建离线开发试评。当前无独立闻香盲测数据。"}


def main() -> None:
    case_path = ROOT / "data" / "pilot_cases.json"
    set_data = json.loads(case_path.read_text(encoding="utf-8-sig"))
    report = compare(Catalogue(), set_data["cases"])
    result_path = ROOT / "data" / "benchmark.json"
    result_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report["metrics"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
