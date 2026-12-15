import os

from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1440, "height": 960})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(os.getenv("URL", "http://127.0.0.1:8731"))
    expect(page.get_by_text("28,185", exact=True)).to_be_visible(timeout=15000)
    for w in [1440, 1024, 768, 390]:
        page.set_viewport_size({"width": w, "height": 960})
        page.wait_for_timeout(800)
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), w
        if w in (1440, 390):
            page.screenshot(path=f"docs/{w}.png", full_page=True)
    page.set_viewport_size({"width": 1440, "height": 960})
    page.locator("[aria-label=project]").select_option("code")
    expect(page.get_by_text("8,819", exact=True)).to_be_visible()
    page.get_by_text("请求明细", exact=True).click()
    expect(page.locator("tbody tr")).to_have_count(15)
    page.get_by_text("下一页").click()
    page.get_by_placeholder("搜索请求编号").fill("azure:code:8819")
    expect(page.locator("tbody tr")).to_have_count(1)
    with page.expect_download() as dl:
        page.get_by_text("导出 CSV").click()
    assert dl.value.suggested_filename == "tokenlens.csv"
    page.get_by_text("重置", exact=True).click()
    page.get_by_text("成本推演", exact=True).click()
    page.get_by_role("slider").fill("100")
    expect(page.get_by_text("$57.76", exact=True)).to_be_visible()
    page.get_by_role("spinbutton").first.fill("150")
    expect(page.get_by_text("已达上限", exact=False)).to_be_visible()
    page.locator("[aria-label=切换主题]").click()
    page.wait_for_timeout(400)
    page.screenshot(path="docs/scenario.png", full_page=True)
    page.get_by_text("数据来源", exact=True).click()
    page.get_by_text("用量总览", exact=True).click()
    page.locator("[aria-label=数据集]").select_option("sim")
    expect(page.get_by_text("100,000", exact=True)).to_be_visible(timeout=30000)
    assert not errors, errors
    browser.close()
    print("browser OK")
