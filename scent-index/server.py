"""Local HTTP application for Scent Index."""

from __future__ import annotations

import argparse
import json
import mimetypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
from urllib.parse import parse_qs, urlsplit

from agent import Provider, interpret
from scent import Catalogue, MODES, normalize, ranking_signals, recommend

ROOT = Path(__file__).parent
PUBLIC = {
    "/": "index.html", "/app.js": "app.js", "/site.css": "site.css",
    "/assets/incense.jpg": "assets/incense.jpg", "/atlas.css": "atlas.css",
    "/history.js": "history.js", "/particles.js": "particles.js", "/atlas.js": "atlas.js",
    "/entrance.js": "entrance.js",
}


class ScentServer(ThreadingHTTPServer):
    def __init__(self, address):
        self.catalogue = Catalogue()
        self.provider = Provider.read(ROOT)
        super().__init__(address, Handler)


class Handler(BaseHTTPRequestHandler):
    def send_bytes(self, content: bytes, status: int, content_type: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; style-src 'self'; script-src 'self'; "
                         "img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(content)

    def send_json(self, value: object, status: int = 200) -> None:
        self.send_bytes(json.dumps(value, ensure_ascii=False).encode("utf-8"),
                        status, "application/json; charset=utf-8")

    def do_GET(self) -> None:
        url = urlsplit(self.path)
        catalogue = self.server.catalogue
        if url.path == "/api/status":
            provider = self.server.provider
            self.send_json({
                "remote_ready": bool(provider), "model": provider.model if provider else "",
                "notes": len(catalogue.notes), "blends": len(catalogue.blends),
                "materials": len(catalogue.materials), "taxonomy": catalogue.taxonomy,
                "families": catalogue.families, "note_options": catalogue.notes,
            })
        elif url.path == "/api/library":
            query = parse_qs(url.query)
            q = query.get("q", [""])[0][:80]
            family = query.get("family", [""])[0][:24]
            source = query.get("source", ["all"])[0]
            if source not in {"all", "notes", "materials"}:
                self.send_json({"error": "未知的气味库栏目"}, 400)
                return
            try:
                page = int(query.get("page", ["1"])[0])
                if not 1 <= page <= 1000:
                    raise ValueError
            except ValueError:
                self.send_json({"error": "页码无效"}, 400)
                return
            limit = 12 if source != "all" else 24
            data = catalogue.search(q, family, limit=limit, source=source, offset=(page - 1) * limit)
            self.send_json({**data, "page": page, "page_size": limit})
        elif url.path == "/api/benchmark":
            file = ROOT / "data" / "benchmark.json"
            if file.is_file():
                self.send_bytes(file.read_bytes(), 200, "application/json; charset=utf-8")
            else:
                self.send_json({"error": "试评结果暂不可用"}, 404)
        elif url.path in PUBLIC or re.fullmatch(r"/assets/atlas-(?:[1-9]|10)\.webp", url.path):
            file = ROOT / "static" / PUBLIC.get(url.path, url.path.lstrip("/"))
            mime = mimetypes.guess_type(file)[0] or "application/octet-stream"
            if mime.startswith("text/"):
                mime += "; charset=utf-8"
            if not file.is_file():
                self.send_json({"error": "资源暂不可用"}, 404)
                return
            self.send_bytes(file.read_bytes(), 200, mime)
        else:
            self.send_json({"error": "找不到这个页面"}, 404)

    def do_POST(self) -> None:
        if self.path not in {"/api/explore", "/api/recommend"}:
            self.send_json({"error": "找不到接口"}, 404)
            return
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin", "")
        if origin and (origin != f"http://{host}" or host not in {
                f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}):
            self.send_json({"error": "请从本机项目页面调用接口"}, 403)
            return
        if self.headers.get_content_type() != "application/json":
            self.send_json({"error": "请求格式应为 JSON"}, 415)
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 16_384:
                self.send_json({"error": "输入大小无效"}, 413)
                return
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict):
                raise ValueError()
        except (ValueError, UnicodeError):
            self.send_json({"error": "请求内容无效"}, 400)
            return

        catalogue = self.server.catalogue
        if self.path == "/api/explore":
            value = payload.get("text", "")
            if not isinstance(value, str) or len(value) > 500:
                self.send_json({"error": "描述最多 500 字"}, 400)
                return
            self.send_json(interpret(value.strip(), payload.get("chosen"), payload.get("use_agent") is True,
                                     catalogue, self.server.provider))
            return
        mode = payload.get("mode", "context")
        if mode not in MODES:
            self.send_json({"error": "未知的排序策略"}, 400)
            return
        intent = normalize(payload.get("intent"), catalogue)
        self.send_json({
            "results": recommend(catalogue, intent, mode), "mode": mode, "intent": intent,
            "signals": ranking_signals(catalogue, intent), "trace": ["按输入的避开项和香薰形式筛选", "对相同候选目录排序", "选出至多三条并标明依据"],
        })

    def log_message(self, format, *args) -> None:
        pass


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8766)
    config = parser.parse_args()
    with ScentServer(("127.0.0.1", config.port)) as server:
        print(f"Scent Index: http://127.0.0.1:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
