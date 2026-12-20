"""Exercise the built browser workspace and its same-session v2 API."""
import time
from urllib.error import URLError
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

for url in ("http://localhost:8000/health", "http://localhost:5173/"):
    for _ in range(40):
        try:
            with urlopen(url, timeout=2):
                break
        except URLError:
            time.sleep(0.5)
    else:
        raise RuntimeError(f"Service unavailable at {url}")

with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    page = browser.new_page(viewport={"width": 1440, "height": 1000})
    page.goto("http://localhost:5173/")
    page.locator("body").get_by_text("FinVerity", exact=False).first.wait_for()
    result = page.evaluate("""async () => {
        const response = await fetch("http://localhost:8000/api/v2/runs", {
            method: "POST", headers: {"Content-Type": "application/json"},
            body: JSON.stringify({mode: "demo"})
        });
        if (!response.ok) throw new Error(await response.text());
        const {run} = await response.json();
        const ledger = await fetch(`http://localhost:8000/api/v2/runs/${run.run_id}/ledger`);
        if (!ledger.ok) throw new Error(await ledger.text());
        return await ledger.json();
    }""")
    assert result["revision"] == 0 and result["allocations"] and result["discrepancies"]
    page.get_by_role("link", name="Open workspace").first.click()
    page.get_by_role("heading", name="Run overview").wait_for(timeout=15000)
    page.screenshot(path="/tmp/finverity-smoke.png")
    browser.close()
