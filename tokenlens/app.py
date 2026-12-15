import csv
import io
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import IntegrityError

from analytics import quote, summarize
from ledger import Event, engine, events, migrate, rates, select, write

migrate()
app = FastAPI(title="TokenLens")


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return JSONResponse(
        {"detail": "字段格式错误，请检查导入模板和 Token 数"}, status_code=422
    )


@app.middleware("http")
async def local(request: Request, call_next):
    if request.method == "POST" and (
        request.headers.get("origin", str(request.base_url).rstrip("/"))
        != str(request.base_url).rstrip("/")
        or not request.headers.get("content-type", "").startswith("application/json")
    ):
        return Response(status_code=403)
    return await call_next(request)


@app.post("/api/events")
def ingest(batch: list[Event]):
    if not 1 <= len(batch) <= 5000:
        raise HTTPException(400, "单次限 1 至 5000 条")
    try:
        write([x.row() for x in batch])
    except IntegrityError:
        raise HTTPException(409, "请求编号重复，整批已回滚")
    return {"inserted": len(batch)}


@app.get("/api/options")
def options(source: str = "azure"):
    with engine.connect() as c:
        return {
            k: c.scalars(
                select(events.c[k])
                .where(events.c.source == source)
                .distinct()
                .order_by(events.c[k])
            ).all()
            for k in ["project", "model"]
        }


def scope(
    source: Literal["azure", "sim", "local"] = "azure",
    project: str = "",
    model: str = "",
    start: str = "",
    end: str = "",
    q: str = "",
):
    stmt = select(events).where(events.c.source == source)
    for k, v in [("project", project), ("model", model)]:
        if v:
            stmt = stmt.where(events.c[k] == v)
    if start:
        stmt = stmt.where(events.c.ts >= start.replace("T", " "))
    if end:
        stmt = stmt.where(events.c.ts < end.replace("T", " "))
    if q:
        stmt = stmt.where(events.c.uid.contains(q, autoescape=True))
    return stmt


def plans(c):
    return c.execute(select(rates).order_by(rates.c.since.desc())).all()


@app.get("/api/summary")
def summary(stmt=Depends(scope)):
    with engine.connect() as c:
        ps = plans(c)
        return summarize(c.execute(stmt), ps)


@app.get("/api/logs")
def logs(
    stmt=Depends(scope),
    page: int = Query(1, ge=1),
    order: Literal["ts", "tin", "tout", "latency"] = "ts",
    asc: bool = False,
    export: bool = False,
):
    col = events.c[order]
    stmt = stmt.order_by(col.asc() if asc else col.desc(), events.c.uid)
    with engine.connect() as c:
        ps = plans(c)
        if export:
            buf = io.StringIO()
            out = csv.writer(buf)
            out.writerow([*events.c.keys(), "estimated_micro_usd"])
            for r in c.execute(stmt):
                out.writerow([*r, quote(r, ps, "standard")])
            return Response(
                "\ufeff" + buf.getvalue(),
                media_type="text/csv",
                headers={"Content-Disposition": 'attachment; filename="tokenlens.csv"'},
            )
        return [
            dict(r._mapping, cost=quote(r, ps, "standard"))
            for r in c.execute(stmt.limit(15).offset(15 * (page - 1)))
        ]


if Path("dist").exists():
    app.mount("/", StaticFiles(directory="dist", html=True))
