"""Browser checks against a disposable copy only."""

import os, shutil, tempfile, subprocess, sys, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

with tempfile.TemporaryDirectory() as td:
    path = Path(td) / "test.db"
    shutil.copyfile(os.getenv("TEST_DB", "lens.db"), path)
    url = "http://127.0.0.1:18733"
    proc = subprocess.Popen(
        [
            getattr(sys, "_base_executable", sys.executable),
            "-m",
            "uvicorn",
            "app:app",
            "--port",
            "18733",
            "--no-access-log",
        ],
        env={
            **os.environ,
            "PYTHONPATH": os.pathsep.join(sys.path),
            "DATABASE_URL": "sqlite:///" + path.as_posix(),
        },
    )
    try:
        for _ in range(50):
            try:
                urllib.request.urlopen(url, timeout=1).close()
                break
            except OSError:
                time.sleep(0.15)
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            p = b.new_page(viewport={"width": 1280, "height": 880})
            p.goto(url)
            p.get_by_text("成本推演", exact=True).click()
            rank = p.locator(".rank span").first
            expect(rank).to_have_text("代码补全")
            p.get_by_text("试算 $24").click()
            expect(rank).to_have_text("对话")
            p.locator(".compare").screenshot(path="docs/comparison.png")
            p.locator(".spike").first.click()
            expect(p.locator("tbody tr")).to_have_count(15)
            p.get_by_text("返回原筛选范围").click()
            expect(p.locator(".spike")).to_have_count(4)
            p.set_viewport_size({"width": 390, "height": 844})
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
            p.get_by_text("数据来源", exact=True).click()
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
            p.locator("input[type=file]").set_input_files(
                dict(
                    name="usage.csv",
                    mimeType="text/csv",
                    buffer=b"uid,project,model,ts,tin,tout\nfeature1,Sample,M1,2025-01-01 00:00:00,10,30",
                )
            )
            expect(p.get_by_role("status")).to_contain_text("1 条请求")
            p.get_by_text("确认导入").click()
            expect(p.get_by_text("local:feature1")).to_be_visible()
            b.close()
            print("Features verified")
    finally:
        proc.terminate()
        proc.wait()
