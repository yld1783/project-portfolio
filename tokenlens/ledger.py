"""Local trace store. Monetary results are scenarios in micro-USD, never invoices."""

import csv
import hashlib
import os
import random
import sys
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import (
    CheckConstraint,
    Column,
    Index,
    Integer,
    MetaData,
    String,
    Table,
    create_engine,
    func,
    insert,
    select,
)

engine = create_engine(
    os.getenv("DATABASE_URL", "sqlite:///lens.db"), pool_pre_ping=True
)
meta = MetaData()
events = Table(
    "events",
    meta,
    Column("uid", String(80), primary_key=True),
    Column("source", String(16), nullable=False),
    Column("project", String(64), nullable=False),
    Column("model", String(96), nullable=False),
    Column("ts", String(30), nullable=False),
    Column("tin", Integer, nullable=False),
    Column("tout", Integer, nullable=False),
    Column("cached", Integer),
    Column("latency", Integer),
    Column("ok", Integer),
    CheckConstraint("tin>=0 AND tout>=0 AND cached BETWEEN 0 AND tin"),
)
idx = Index("ix_scope_time", events.c.source, events.c.project, events.c.ts)
rates = Table(
    "rates",
    meta,
    Column("plan", String(24), primary_key=True),
    Column("since", String(10), primary_key=True),
    Column("uncached", Integer),
    Column("hit", Integer),
    Column("output", Integer),
)
# USD per million tokens. Two illustrative schedules, unrelated to Azure prices.
prices = [
    ("standard", "0001-01-01", 3, 1, 12),
    ("standard", "2024-01-01", 2, 1, 10),
    ("economy", "0001-01-01", 1, 0, 4),
]


revisions = Table(
    "schema_revisions", meta, Column("version", Integer, primary_key=True)
)


def migrate():
    # Only additive steps. Mark each step after its DDL succeeds.
    revisions.create(engine, checkfirst=True)
    with engine.begin() as c:
        versions = set(c.scalars(select(revisions.c.version)))
        if 1 not in versions:
            rates.create(c, checkfirst=True)
            events.create(c, checkfirst=True)
            c.execute(revisions.insert().values(version=1))
        if 2 not in versions:
            idx.create(c, checkfirst=True)
            c.execute(revisions.insert().values(version=2))
    with engine.begin() as c:
        for p in prices:
            if not c.scalar(
                select(rates.c.plan).where(rates.c.plan == p[0], rates.c.since == p[1])
            ):
                c.execute(rates.insert().values(dict(zip(rates.c.keys(), p))))


class Event(BaseModel):
    model_config = ConfigDict(extra="forbid")
    uid: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,63}$")
    project: str = Field(pattern=r"^[\w][\w.-]{0,63}$")
    model: str = Field(pattern=r"^[\w][\w./:-]{0,95}$")
    ts: datetime
    tin: int = Field(ge=0, le=100000000)
    tout: int = Field(ge=0, le=100000000)
    cached: int | None = Field(None, ge=0)
    latency: int | None = Field(None, ge=0, le=2147483647)
    ok: int | None = Field(None, ge=0, le=1)

    @model_validator(mode="after")
    def valid(self):
        if (self.cached or 0) > self.tin or self.ts.tzinfo:
            raise ValueError("缓存不能超过输入，时间请使用无时区的统一时间轴")
        return self

    def row(self):
        return dict(
            self.model_dump(),
            uid="local:" + self.uid,
            ts=self.ts.isoformat(" "),
            source="local",
        )


def write(rows):
    # Unique IDs are immutable. A conflicting import aborts the entire transaction.
    with engine.begin() as c:
        for i in range(0, len(rows), 1000):
            c.execute(insert(events), rows[i : i + 1000])


def seed(source, rows):
    with engine.connect() as c:
        n = c.scalar(
            select(func.count()).select_from(events).where(events.c.source == source)
        )
    if not n:
        write(rows)
    elif n != len(rows):
        raise RuntimeError("Unexpected existing row count")
    print(source, len(rows))


rev = "77ed9f007086c68a9780a2091a1259523fef508d"
hashes = {
    "code": "54e9a6d2a4bd06ba1e060304b900abbc74cbea53de96506e60fe5bb4f2277fb6",
    "conv": "2f1e5b666d4e3055fdbba98598ce2ec307767b9064e03e2fa46676dbcc7d0bf8",
}


def azure():
    rows = []
    for name, digest in hashes.items():
        path = Path(".cache", name + ".csv")
        path.parent.mkdir(exist_ok=True)
        if not path.exists():
            url = f"https://raw.githubusercontent.com/Azure/AzurePublicDataset/{rev}/data/AzureLLMInferenceTrace_{name}.csv"
            with urllib.request.urlopen(url, timeout=60) as r:
                data = r.read()
            if hashlib.sha256(data).hexdigest() != digest:
                raise ValueError("Download checksum")
            path.write_bytes(data)
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError("Cache checksum")
        with path.open(encoding="utf8") as f:
            for i, r in enumerate(csv.DictReader(f), 1):
                rows.append(
                    dict(
                        uid=f"azure:{name}:{i}",
                        source="azure",
                        project=name,
                        model="unknown",
                        ts=r["TIMESTAMP"],
                        tin=int(r["ContextTokens"]),
                        tout=int(r["GeneratedTokens"]),
                    )
                )
    return rows


def simulate():
    rng = random.Random(2026)
    for i in range(100000):
        tin = rng.randint(100, 5000)
        yield dict(
            uid=f"sim:{i}",
            source="sim",
            project=["Search", "Studio", "Notes"][i % 3],
            model=["M1", "M2"][i % 2],
            ts=str(datetime(2025, 1, 1) + timedelta(seconds=i)),
            tin=tin,
            tout=rng.randint(20, 650),
            cached=rng.randrange(tin),
            ok=int(rng.random() > 0.02),
            latency=rng.randint(80, 1250),
        )


if __name__ == "__main__":
    migrate()
    if "azure" in sys.argv:
        seed("azure", azure())
    if "sim" in sys.argv:
        seed("sim", list(simulate()))
