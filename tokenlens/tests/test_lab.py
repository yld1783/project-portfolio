import os
import tempfile
from pathlib import Path

tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ["DATABASE_URL"] = "sqlite:///" + Path(tmp.name, "test.db").as_posix()
from fastapi.testclient import TestClient

from analytics import flags
from app import app
from ledger import azure, migrate, write
from sdk import capture

client = TestClient(app)


def summary(q):
    return client.get("/api/summary?" + q).json()


sample = dict(
    project="Lab", model="M1", tin=100, tout=20, ts="2023-11-12 00:00:00", cached=10
)


def post(*rows):
    return client.post("/api/events", json=list(rows))


def test_empty():
    assert summary("q=missing")["n"] == 0


def test_price():
    migrate()
    assert (
        post(
            dict(sample, uid="a"), dict(sample, uid="b", ts="2024-01-01 00:00:00")
        ).status_code
        == 200
    )
    assert summary("source=local&q=local:a")["total"] == 520
    assert summary("source=local&q=local:b")["total"] == 390
    assert summary("source=local&end=2024-01-01&project=Lab")["n"] == 1


def test_atomic():
    assert post(dict(sample, uid="z"), dict(sample, uid="z")).status_code == 409
    assert summary("source=local&q=local:z")["n"] == 0


def test_validation():
    for k, v in [
        ("tin", -1),
        ("cached", 101),
        ("prompt", "never store"),
        ("project", "=1"),
    ]:
        assert post(dict(sample, uid="bad", **{k: v})).status_code == 422


def test_flags():
    assert flags([10] * 12 + [99]) == [12]


def test_sdk(monkeypatch):
    monkeypatch.setattr("sdk.send", lambda rows, url: rows)
    row = capture(
        dict(
            id="id",
            created=0,
            model="m",
            usage=dict(prompt_tokens=5, completion_tokens=6),
            choices=["private"],
        ),
        "test",
    )[0]
    assert row["tin"] == 5 and row["tout"] == 6 and "choices" not in row


def test_export():
    assert "estimated_micro_usd" in client.get("/api/logs?export=true").text


def test_public():
    if not summary("")["n"]:
        write(azure())
    s = summary("")
    assert (s["n"], s["tin"], s["tout"], s["total"]) == (
        28185,
        40421844,
        4334561,
        173280264,
    )
    assert s["success"] is None and not s["lat"] and s["known"] == 0
    assert summary("project=code")["n"] == 8819
    assert summary("model=unknown&project=conv")["n"] == 19366


def test_latency_cache():
    assert (
        post(
            dict(sample, uid="metrics1", latency=20, ok=0),
            dict(sample, uid="metrics2", latency=80, ok=1),
        ).status_code
        == 200
    )
    s = summary("source=local&q=metrics")
    assert s["lat"] == [20, 80, 80] and s["success"] == 50 and s["cached"] == 20
