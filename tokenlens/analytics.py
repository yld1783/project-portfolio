from collections import defaultdict
from math import ceil
from statistics import median


def quote(row, plans, plan):
    p = next(x for x in plans if x.plan == plan and x.since <= row.ts[:10])
    cached = row.cached or 0
    return (
        (int(row.tin) - cached) * p.uncached + cached * p.hit + int(row.tout) * p.output
    )


def flags(values):
    """Trailing 12 buckets, one-sided robust z score, require a 50% jump."""
    result = []
    for i in range(12, len(values)):
        history = values[i - 12 : i]
        m = median(history)
        mad = median(abs(x - m) for x in history)
        if values[i] > max(1.5 * m, m + 4 * 1.4826 * mad):
            result.append(i)
    return result


def summarize(rows, plans):
    total = alt = 0
    series = defaultdict(lambda: [0, 0, 0, 0, 0])
    projects = defaultdict(lambda: [0, 0, 0, 0])
    lat = []
    status = []
    cached = 0
    known = 0
    for r in rows:
        charge = quote(r, plans, "standard")
        total += charge
        alt += quote(r, plans, "economy")
        bucket = series[r.ts[:16]]
        group = projects[r.project]
        for x in [bucket, group]:
            x[0] += int(r.tin)
            x[1] += int(r.tout)
            x[2] += charge
            x[3] += getattr(r, "requests", 1)
        if r.latency is not None:
            lat.append(r.latency)
        if r.ok is not None:
            status.append(r.ok)
            bucket[4] += 1 - r.ok
        if r.cached is not None:
            known += 1
            cached += r.cached
    lat.sort()
    points = [[t, *series[t]] for t in sorted(series)]
    return dict(
        n=sum(x[3] for x in projects.values()),
        total=total,
        alt=alt,
        cached=cached,
        known=known,
        tin=sum(x[0] for x in projects.values()),
        tout=sum(x[1] for x in projects.values()),
        lat=[lat[ceil(len(lat) * q) - 1] for q in (0.5, 0.95, 0.99)] if lat else [],
        success=round(100 * sum(status) / len(status), 2) if status else None,
        series=points,
        groups=projects,
        alerts={
            k: flags([p[i] for p in points])
            for k, i in [("费用", 3), ("请求量", 4), ("失败次数", 5), ("输入量", 1)]
        },
    )
