"""Local, same-order delivery demo with an auditable event stream."""
from contextlib import closing, contextmanager
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import argparse
import json
import os
import random
import sqlite3
import tempfile
from threading import Timer
import webbrowser

ROOT = Path(__file__).resolve().parent
START = 11 * 60 + 30
ROAD_MINUTES = 15
TRAFFIC = {"normal": "通畅", "slow": "缓行", "heavy": "拥堵"}
INCIDENTS = {"road": "道路受阻", "vehicle": "车辆故障", "weather": "天气影响"}
INCIDENT_EXTRA = {"road": 7, "vehicle": 12, "weather": 5}


def train_eta():
    rng = random.Random(126)
    rows = []
    for i in range(360):
        traffic = list(TRAFFIC)[i % len(TRAFFIC)]
        free_time = rng.randint(8, 30)
        multiplier = {"normal": 1.05, "slow": 1.30, "heavy": 1.63}[traffic]
        observed = free_time * multiplier + rng.gauss(0, 2.4)
        rows.append((traffic, free_time, observed))
    train, holding = rows[:270], rows[270:]
    factors = {}
    for traffic in TRAFFIC:
        samples = [(base, real) for group, base, real in train if group == traffic]
        factors[traffic] = sum(base * real for base, real in samples) / sum(base**2 for base, _ in samples)
    errors = [abs(actual - base * factors[t]) for t, base, actual in holding]
    spread = sorted(errors)[int(len(errors) * .8)]
    return factors, max(3, round(spread)), {
        "training": len(train), "holdout": len(holding),
        "mae": round(sum(errors) / len(errors), 2),
        "baseline": round(sum(abs(actual-base) for _, base, actual in holding) / len(holding), 2),
    }


FACTORS, SPREAD, MODEL_STATS = train_eta()


def initial_state(generation=1):
    return {"generation": generation, "v": 0, "id": "SH-0527", "now": START,
            "stage": "prep", "prep_until": START + 8, "store_at": None,
            "ready_at": None, "pickup_at": None, "delivered_at": None,
            "incident": None, "traffic": "normal", "promised": START + 29}


def estimate(state):
    now = state["now"]
    if state["stage"] == "delivered":
        return {"lo": now, "hi": now, "wait": 0, "road": 0, "incident": 0,
                "risk": now > state["promised"]}
    wait = max(0, state["prep_until"] - now) if state["stage"] == "prep" else 0
    elapsed = (now - state["pickup_at"]) if state["pickup_at"] is not None else 0
    travel = max(2, round(ROAD_MINUTES * FACTORS[state["traffic"]]) - elapsed)
    extra = INCIDENT_EXTRA.get(state["incident"], 0)
    point = now + wait + travel + extra
    width = SPREAD + (2 if state["incident"] else 0)
    return {"lo": max(now + 1, point - width), "hi": point + width,
            "wait": wait, "road": travel, "incident": extra, "risk": point + width > state["promised"]}


class ActionError(ValueError):
    def __init__(self, message, status=HTTPStatus.CONFLICT):
        super().__init__(message)
        self.status = status


ROLES = {
    "merchant": {"estimate", "ready"},
    "rider": {"arrive", "pickup", "report", "clear_incident", "deliver"},
    "dispatch": {"traffic", "advance", "reset"},
    "customer": set(),
}


def transition(state, role, action, value):
    if action not in ROLES.get(role, set()):
        raise ActionError("这个角色无法执行此操作。", HTTPStatus.FORBIDDEN)
    if action == "reset":
        return initial_state(state["generation"] + 1), "已重开演示订单"
    if state["stage"] == "delivered":
        raise ActionError("订单已送达。")
    updated = dict(state)
    now = state["now"] + 1
    match action:
        case "estimate":
            if state["stage"] != "prep" or type(value) is not int or value not in (5, 10, 15, 20):
                raise ActionError("请为备餐中的订单选择有效时长。")
            updated["prep_until"] = now + value
            text = f"商户更新出餐预估，约 {value} 分钟"
        case "ready":
            if state["stage"] != "prep":
                raise ActionError("订单已完成备餐。")
            updated.update(stage="ready", ready_at=now, prep_until=now)
            text = "商户已出餐，可取货"
        case "arrive":
            if state["store_at"] is not None or state["pickup_at"] is not None:
                raise ActionError("骑手已到店。")
            updated["store_at"] = now
            text = "骑手已到店，等待取货"
        case "pickup":
            if state["stage"] != "ready" or state["store_at"] is None:
                raise ActionError("请先确认商户出餐和骑手到店。")
            updated.update(stage="transit", pickup_at=now)
            text = "骑手已取货，前往收货点"
        case "report":
            if state["stage"] != "transit" or value not in INCIDENTS or state["incident"]:
                raise ActionError("请在配送途中申报有效异常。")
            updated["incident"] = value
            text = "骑手申报：" + INCIDENTS[value]
        case "clear_incident":
            if not state["incident"]:
                raise ActionError("当前没有待解除的异常。")
            updated["incident"] = None
            text = "骑手已恢复配送，重新估算预计送达"
        case "deliver":
            if state["stage"] != "transit":
                raise ActionError("请在取货后确认送达。")
            updated.update(stage="delivered", delivered_at=now)
            text = "订单已送达"
        case "traffic":
            if value not in TRAFFIC or value == state["traffic"]:
                raise ActionError("请选择一种与当前不同的有效模拟路况。")
            updated["traffic"] = value
            text = "模拟路况更新：" + TRAFFIC[value]
        case "advance":
            now += 4
            text = "演示时钟前进 5 分钟"
        case _:
            raise ActionError("未知操作。", HTTPStatus.BAD_REQUEST)
    updated.update(now=now, v=state["v"] + 1)
    return updated, text


class Store:
    def __init__(self, filename):
        self.filename = filename
        with self.connection() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript("""
                CREATE TABLE IF NOT EXISTS current_order(id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS events(
                    seq INTEGER PRIMARY KEY AUTOINCREMENT, generation INTEGER NOT NULL,
                    request_id TEXT NOT NULL UNIQUE, event TEXT NOT NULL
                );
            """)
            db.execute("INSERT OR IGNORE INTO current_order VALUES(1, ?)", (json.dumps(initial_state()),))

    @contextmanager
    def connection(self):
        with closing(sqlite3.connect(self.filename, timeout=5)) as db, db:
            yield db

    def snapshot(self, db):
        state = json.loads(db.execute("SELECT state FROM current_order WHERE id=1").fetchone()[0])
        events = db.execute(
            "SELECT event FROM events WHERE generation=? ORDER BY seq DESC LIMIT 40", (state["generation"],)
        ).fetchall()
        return {"state": state, "estimate": estimate(state), "model": MODEL_STATS,
                "events": [json.loads(row[0]) for row in events]}

    def read(self):
        with self.connection() as db:
            db.execute("BEGIN")
            return self.snapshot(db)

    def change(self, role, action, value, generation, version, request_id):
        with self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            current = self.snapshot(db)
            if db.execute("SELECT 1 FROM events WHERE request_id=?", (request_id,)).fetchone():
                return current
            state = current["state"]
            if (generation, version) != (state["generation"], state["v"]):
                raise ActionError("三端状态刚刚更新，请刷新后再操作。")
            updated, text = transition(state, role, action, value)
            event = {"time": updated["now"], "role": role, "text": text, "kind": action, "eta": estimate(updated)}
            db.execute("UPDATE current_order SET state=? WHERE id=1", (json.dumps(updated),))
            db.execute("INSERT INTO events(generation, request_id, event) VALUES(?,?,?)",
                       (updated["generation"], request_id, json.dumps(event, ensure_ascii=False)))
            return self.snapshot(db)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def json_response(self, status, data):
        content = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/order":
            return self.json_response(HTTPStatus.OK, self.server.orders.read())
        if path not in ("/", "/index.html", "/style.css", "/app.mjs", "/engine.mjs", "/dispatch-map.mjs",
                        "/shanghai-streets.json", "/favicon.svg"):
            return self.send_error(HTTPStatus.NOT_FOUND)
        super().do_GET()

    def do_POST(self):
        if self.path != "/api/order":
            return self.send_error(HTTPStatus.NOT_FOUND)
        origin = self.headers.get("Origin")
        allowed_origin = f"http://127.0.0.1:{self.server.server_port}"
        if origin and origin != allowed_origin:
            return self.json_response(HTTPStatus.FORBIDDEN, {"error": "来源与演示服务不匹配。"})
        try:
            size = int(self.headers.get("Content-Length", 0))
            if self.headers.get_content_type() != "application/json" or not 0 < size <= 4096:
                raise ValueError()
            data = json.loads(self.rfile.read(size))
            role, action, request_id = (data[key] for key in ("role", "action", "request_id"))
            generation, version = (data[key] for key in ("generation", "version"))
            value = data.get("value")
            if not all(isinstance(item, str) for item in (role, action, request_id)) or not 12 <= len(request_id) <= 100:
                raise ValueError()
            if type(generation) is not int or type(version) is not int or not isinstance(value, (str, int, type(None))):
                raise ValueError()
            result = self.server.orders.change(role, action, value, generation, version, request_id)
            self.json_response(HTTPStatus.OK, result)
        except ActionError as error:
            self.json_response(error.status, {"error": str(error)})
        except (ValueError, KeyError, TypeError):
            self.json_response(HTTPStatus.BAD_REQUEST, {"error": "请求字段无效。"})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8776)
    parser.add_argument("--db", type=Path, default=Path(os.environ.get("LOCALAPPDATA", tempfile.gettempdir())) /
                        "ShanghaiDeliveryDemo" / "orders.sqlite3")
    parser.add_argument("--open", action="store_true", help="Open in the default browser after starting")
    args = parser.parse_args()
    args.db.parent.mkdir(exist_ok=True, parents=True)
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.orders = Store(args.db)
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"配送演示 {url}", flush=True)
        if args.open:
            timer = Timer(.45, webbrowser.open, (url,))
            timer.daemon = True
            timer.start()
        server.serve_forever()


if __name__ == "__main__":
    main()
