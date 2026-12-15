"""MySQL only. Compare two read plans on the same immutable synthetic slice."""

import json
import random
from statistics import median
from time import perf_counter

from analytics import flags
from ledger import engine


def measure():
    assert engine.dialect.name == "mysql"
    with engine.connect() as c:
        assert (
            c.exec_driver_sql("SELECT count(*) FROM events WHERE source='sim'").scalar()
            == 100000
        )
        q = """SELECT SUM(tin),SUM(tout),COUNT(*) FROM events {}
  WHERE source='sim' AND project='Studio' AND ts>='2025-01-01 16:00' AND ts<'2025-01-01 16:05'"""
        results = {}
        for key, hint in [("scan", "IGNORE INDEX (ix_scope_time)"), ("indexed", "")]:
            stmt = q.format(hint)
            plan = c.exec_driver_sql("EXPLAIN ANALYZE " + stmt).scalar()
            times = []
            for _ in range(21):
                t = perf_counter()
                r = c.exec_driver_sql(stmt).one()
                times.append(1000 * (perf_counter() - t))
            results[key] = dict(
                median_ms=round(median(times[1:]), 3),
                rows=r[2],
                checksum=list(map(int, r[:2])),
                plan=plan,
            )
        assert results["scan"]["checksum"] == results["indexed"]["checksum"]
    rng = random.Random(42)
    values = [max(1, round(rng.gauss(100, 14))) for _ in range(1440)]
    truth = set(rng.sample(range(12, len(values)), 48))
    for i in truth:
        values[i] += rng.randint(45, 200)
    found = set(flags(values))
    results["synthetic_spikes"] = dict(
        injected=len(truth),
        tp=len(found & truth),
        fp=len(found - truth),
        fn=len(truth - found),
        precision=round(len(found & truth) / len(found), 4),
        recall=round(len(found & truth) / len(truth), 4),
    )
    return results


if __name__ == "__main__":
    print(json.dumps(measure(), indent=2))
