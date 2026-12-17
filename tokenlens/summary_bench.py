"""Read-only comparison of full and grouped public trace aggregation."""

from time import perf_counter
from statistics import median
from app import scope, plans, summary, engine, summarize


def original():
    with engine.connect() as c:
        ps = plans(c)
        return summarize(c.execute(scope()), ps)


def grouped():
    return summary(scope(), "azure")


if __name__ == "__main__":
    expected = original()
    assert expected["n"] == 28185 and expected == grouped()
    times = {"original": [], "grouped": []}
    for i in range(10):
        for f in [original, grouped] if i % 2 else [grouped, original]:
            t = perf_counter()
            result = f()
            times[f.__name__].append((perf_counter() - t) * 1000)
            assert result == expected
    print(engine.dialect.name, {k: round(median(v), 2) for k, v in times.items()})
