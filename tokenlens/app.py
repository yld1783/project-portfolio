import csv
import io
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, literal
from pydantic import BaseModel, ValidationError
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


class Upload(BaseModel):
    content: str
    confirm: bool = False


@app.post("/api/csv")
def import_csv(payload: Upload):
    if len(payload.content.encode()) > 2_000_000:
        raise HTTPException(413, "文件超过 2 MB")
    reader = csv.DictReader(io.StringIO(payload.content.lstrip("\ufeff")), strict=True)
    batch = []
    seen = set()
    try:
        fields = reader.fieldnames or []
        if (
            len(set(fields)) != len(fields)
            or set(fields) - Event.model_fields.keys()
            or not {"uid", "ts", "project", "model", "tin", "tout"}.issubset(fields)
        ):
            raise HTTPException(422, "表头不匹配，请使用模板，勿包含正文或密钥")
        for row in reader:
            if len(batch) >= 5000:
                raise HTTPException(422, "单次最多 5000 条")
            if None in row or None in row.values():
                raise HTTPException(422, f"第 {reader.line_num} 行列数不匹配")
            event = Event.model_validate({k: v for k, v in row.items() if v})
            if event.uid in seen:
                raise HTTPException(409, f"第 {reader.line_num} 行编号重复")
            seen.add(event.uid)
            batch.append(event)
    except ValidationError as e:
        field = next(iter(e.errors()[0]["loc"]), "缓存数量或时区")
        raise HTTPException(422, f"第 {reader.line_num} 行请检查 {field}")
    except csv.Error:
        raise HTTPException(422, f"第 {reader.line_num} 行 CSV 格式错误")
    if not batch:
        raise HTTPException(422, "没有可导入的记录")
    if payload.confirm:
        return ingest(batch)
    ids = ["local:" + uid for uid in seen]
    with engine.connect() as c:
        for i in range(0, len(ids), 500):
            if c.scalar(
                select(events.c.uid).where(events.c.uid.in_(ids[i : i + 500])).limit(1)
            ):
                raise HTTPException(409, "编号已存在，请先核对已导入的记录")
    return dict(
        n=len(batch),
        tin=sum(x.tin for x in batch),
        tout=sum(x.tout for x in batch),
        projects=len({x.project for x in batch}),
    )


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
def summary(stmt=Depends(scope), source: Literal["azure", "sim", "local"] = "azure"):
    with engine.connect() as c:
        ps = plans(c)
        if source == "azure":
            # The public files contain no latency, status or cache metrics.
            e = events.c
            minute = func.substr(e.ts, 1, 16)
            stmt = stmt.with_only_columns(
                e.project,
                minute.label("ts"),
                func.sum(e.tin).label("tin"),
                func.sum(e.tout).label("tout"),
                func.count().label("requests"),
                *[literal(None).label(k) for k in ("latency", "cached", "ok")],
            ).group_by(e.project, minute)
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
