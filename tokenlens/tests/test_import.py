from test_lab import client, summary

head = "uid,project,model,ts,tin,tout\n"
line = "csv001,Trial,M2,2025-03-01 08:34:12,100,20\n"


def send(content, confirm=False):
    return client.post("/api/csv", json={"content": content, "confirm": confirm})


def test_preview_then_confirm():
    q = "source=local&project=Trial"
    assert send("\ufeff" + head + line).json()["tin"] == 100
    assert summary(q)["n"] == 0
    assert send(head + line, True).json() == {"inserted": 1}
    assert send(head + line).status_code == 409
    assert send(head + line.replace("csv001", "new") + line, True).status_code == 409
    assert summary(q)["n"] == 1


def test_bad_input():
    assert send(head + line + line).status_code == 409
    for data in [
        head,
        head + line.replace("100", "-1"),
        head + line.strip() + ",extra",
        head.replace("uid", "secret") + line,
        head + line.replace("100", '"'),
    ]:
        assert send(data).status_code == 422


def test_filtered_aggregate():
    from app import scope, plans, engine, summarize
    from ledger import azure, write

    if not summary("")["n"]:
        write(azure())
    with engine.connect() as c:
        for kwargs in [
            dict(project="conv"),
            dict(start="2023-11-16T18:31", end="2023-11-16T18:32"),
            dict(q="azure:code:880"),
        ]:
            assert client.get("/api/summary", params=kwargs).json() == summarize(
                c.execute(scope(**kwargs)), plans(c)
            )
