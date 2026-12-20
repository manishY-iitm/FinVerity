"""Exercise the built frontend against an isolated FinVerity API and synthetic files."""
from pathlib import Path
from tempfile import TemporaryDirectory
import time
from urllib.error import URLError
from urllib.request import urlopen

import pymupdf
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DEMO = ROOT / "shared/demo_data"
URL = "http://localhost:5173"

PAGES = {
    "overview": "Reconciliation overview",
    "invoices": "Invoice management",
    "bank": "Bank statements",
    "reconciliation": "Payment reconciliation",
    "exceptions": "Discrepancies",
    "follow-ups": "Follow-up messages",
    "reports": "Reports & analytics",
    "audit": "Activity history",
    "settings": "Settings",
}


def wait_for_server(url: str):
    for _ in range(40):
        try:
            with urlopen(url, timeout=2):
                return
        except URLError:
            time.sleep(0.5)
    raise RuntimeError(f"Service unavailable at {url}")


def submit_run(page, invoices, bank, label, password=None):
    page.goto(f"{URL}/#invoices")
    expect(page.get_by_role("heading", name="Invoice management", exact=True)).to_be_visible()
    dialog = page.get_by_role("dialog", name="New reconciliation run")
    page.get_by_role("button", name="New run").click()
    expect(dialog).to_be_visible()
    expect(dialog.get_by_role("button", name="Run reconciliation")).to_be_disabled()
    dialog.get_by_label("Invoice register").set_input_files(invoices)
    dialog.get_by_label("Bank statement").set_input_files(bank)
    dialog.get_by_placeholder("e.g. December close").fill(label)
    if password is not None:
        dialog.get_by_text("PDF options", exact=True).click()
        dialog.get_by_label("Bank statement PDF password").fill(password)
    with page.expect_response(lambda res: res.url.endswith("/api/v2/runs") and res.request.method == "POST") as result:
        dialog.get_by_role("button", name="Run reconciliation").click()
    response = result.value
    assert response.ok, response.text()
    expect(dialog).to_have_count(0)
    return response.json()["run"]["run_id"]


def audit():
    wait_for_server("http://localhost:8000/health")
    wait_for_server(URL)
    with TemporaryDirectory() as directory, sync_playwright() as playwright:
        protected = Path(directory) / "synthetic-protected.pdf"
        password = "finverity-qa-password"
        with pymupdf.open(DEMO / "FinVerity_Test_Bank_Statement.pdf") as source:
            source.save(protected, encryption=pymupdf.PDF_ENCRYPT_AES_256,
                        owner_pw="finverity-qa-owner", user_pw=password)

        browser = playwright.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 1000}, reduced_motion="reduce")
        issues = []
        page.on("pageerror", lambda error: issues.append(str(error)))
        page.on("response", lambda res: issues.append(f"HTTP {res.status} {res.url}")
                if res.status >= 500 and res.url.startswith("http://localhost") else None)

        page.goto(URL)
        expect(page.get_by_role("link", name="FinVerity home")).to_be_visible()
        page.get_by_role("link", name="Open workspace").first.click()
        submit_run(page, DEMO / "FinVerity_Test_Invoices.pdf", protected, "Encrypted PDF smoke", password)
        qa_run = submit_run(page, DEMO / "qa/invoices.json", DEMO / "qa/bank.csv", "Synthetic QA smoke")
        data = page.request.get(f"http://localhost:8000/api/v2/runs/{qa_run}/ledger").json()
        assert len(data["invoices"]) == 5 and len(data["transactions"]) == 8
        assert any(item["code"] == "UNVERIFIED_TDS" for item in data["discrepancies"])

        for width in (1440, 768, 375):
            page.set_viewport_size({"width": width, "height": 1000})
            for route, heading in PAGES.items():
                page.goto(f"{URL}/#{route}")
                expect(page.get_by_role("heading", name=heading, exact=True)).to_be_visible()
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), (
                    f"Page {route} overflows horizontally at {width}px"
                )
            page.get_by_role("button", name="Light", exact=True).click()
            expect(page.locator("html")).to_have_attribute("data-theme", "light")
            page.get_by_role("button", name="Dark", exact=True).click()
            expect(page.locator("html")).to_have_attribute("data-theme", "dark")
            page.screenshot(path=f"/tmp/finverity-smoke-{width}.png")

        page.set_viewport_size({"width": 1440, "height": 1000})
        page.get_by_role("button", name="New run").click()
        expect(page.get_by_role("dialog")).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.get_by_role("dialog")).to_have_count(0)
        assert not issues, issues
        browser.close()


if __name__ == "__main__":
    audit()
