"""Generate realistic synthetic invoice and bank statement PDFs for testing FinVerity offline."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "shared" / "demo_data"
DOWNLOADS_DIR = Path.home() / "Downloads"


@dataclass(frozen=True)
class SampleInvoice:
    invoice_id: str
    contact: str
    buyer_name: str
    city: str
    gstin: str
    invoice_date: str
    due_date: str
    item: str
    qty: int
    rate: Decimal
    gst_rate: Decimal = Decimal("0.18")

    @property
    def taxable(self) -> Decimal:
        return (self.rate * self.qty).quantize(Decimal("0.01"))

    @property
    def gst(self) -> Decimal:
        return (self.taxable * self.gst_rate).quantize(Decimal("0.01"))

    @property
    def total(self) -> Decimal:
        return self.taxable + self.gst


@dataclass(frozen=True)
class SampleTxn:
    date: str
    narration: tuple[str, ...]
    ref: str
    debit: Decimal | None
    credit: Decimal | None


INVOICES: tuple[SampleInvoice, ...] = (
    SampleInvoice("FV-T-101", "Rohan Kulkarni", "Sunrise Engineering Works", "Pune, Maharashtra", "27AABCS1011A1Z5", "2026-11-01", "2026-12-01", "CNC machined brackets", 500, Decimal("100.00")),
    SampleInvoice("FV-T-102", "Meera Nair", "Lotus Automation Pvt Ltd", "Bengaluru, Karnataka", "29AABCL2022B1Z8", "2026-11-03", "2026-12-03", "PLC sensor assemblies", 100, Decimal("1000.00")),
    SampleInvoice("FV-T-103", "Ankit Verma", "Pinnacle Packaging LLP", "Ahmedabad, Gujarat", "24AABCP3033C1Z2", "2026-11-05", "2026-12-05", "Corrugated export cartons", 300, Decimal("100.00")),
    SampleInvoice("FV-T-104", "Ankit Verma", "Pinnacle Packaging LLP", "Ahmedabad, Gujarat", "24AABCP3033C1Z2", "2026-11-07", "2026-12-07", "Reinforced packing tape", 200, Decimal("100.00")),
    SampleInvoice("FV-T-105", "Neha Joshi", "Greenleaf Retail Mart", "Mumbai, Maharashtra", "27AABCG4044D1Z9", "2026-11-09", "2026-12-09", "Modular display racks", 15, Decimal("1000.00")),
    SampleInvoice("FV-T-106", "Sanjay Rao", "Delta Precision Tools Pvt Ltd", "Hyderabad, Telangana", "36AABCD5055E1Z1", "2026-11-10", "2026-12-10", "Carbide milling inserts", 80, Decimal("1000.00")),
    SampleInvoice("FV-T-107", "Priya Menon", "Harbor Cold Logistics LLP", "Kochi, Kerala", "32AABCH6066F1Z7", "2026-11-12", "2026-12-12", "Insulated crate liners", 400, Decimal("100.00")),
    SampleInvoice("FV-T-108", "Devansh Shah", "Apex Textile Machinery Pvt Ltd", "Surat, Gujarat", "24AABCA7077G1Z3", "2026-10-01", "2026-10-31", "Precision loom rollers", 60, Decimal("1000.00")),
    SampleInvoice("FV-T-109", "Kavita Shetty", "Coastal Food Systems Pvt Ltd", "Mangaluru, Karnataka", "29AABCC8088H1Z4", "2026-11-28", "2026-12-18", "Stainless conveyor guides", 25, Decimal("1000.00")),
    SampleInvoice("FV-T-110", "Rajesh Gupta", "Narmada Valve Corp", "Indore, Madhya Pradesh", "23AABCN9099J1Z6", "2026-10-15", "2026-11-14", "Industrial ball valves", 45, Decimal("1000.00")),
)

OPENING_BALANCE = Decimal("250000.00")

TRANSACTIONS: tuple[SampleTxn, ...] = (
    # Page 1: Nov 2026 activity (mixed credits + debits)
    SampleTxn("04/11/26", ("NEFT-SUNRISE ENGINEERING WORKS", "INV FV-T-101 FULL SETTLEMENT"), "N308261104000101", None, Decimal("59000.00")),
    SampleTxn("06/11/26", ("ATM WDL OFFICE PETTY CASH", "PUNE BRANCH"), "ATM261106000202", Decimal("8500.00"), None),
    SampleTxn("10/11/26", ("NEFT-LOTUS AUTOMATION PVT LTD", "INV FV-T-102 LESS TDS 194C"), "N314261110000303", None, Decimal("116000.00")),
    SampleTxn("18/11/26", ("NEFT-SUPPLIER STEEL INDIA PVT LTD", "RAW MATERIAL PURCHASE"), "N322261118000404", Decimal("42000.00"), None),
    SampleTxn("20/11/26", ("NEFT-PINNACLE PACKAGING LLP", "COMBINED REMITTANCE"), "N324261120000505", None, Decimal("59000.00")),
    SampleTxn("25/11/26", ("UPI-VIKRAM DESAI-vikram.desai@okicici", "STORE FIXTURES PAYMENT"), "UPI261125000606", None, Decimal("17700.00")),
    SampleTxn("29/11/26", ("RTGS-DELTA PRECISION TOOLS", "PARTIAL PAYMENT FV-T-106"), "R333261129000707", None, Decimal("47200.00")),
    # Page 2: Dec 2026 activity (continuation page without repeated header)
    SampleTxn("04/12/26", ("NEFT-HARBOR COLD LOGISTICS", "FV-T-107 SHORT FREIGHT CLAIM"), "N338261204000808", None, Decimal("43700.00")),
    SampleTxn("08/12/26", ("ECS-CLOUD HOSTING TELECOM", "MONTHLY SUBSCRIPTION"), "ECS261208000909", Decimal("6450.00"), None),
    SampleTxn("12/12/26", ("IMPS-COASTAL FOOD SYSTEMS", "INV FV-T-109 PAYMENT"), "IMP261212001010", None, Decimal("29500.00")),
    SampleTxn("14/12/26", ("CHQ/BANK CHARGES NEFT FEE", "SERVICE CHARGE INCL GST"), "CHG261214001111", Decimal("118.00"), None),
    SampleTxn("15/12/26", ("NEFT-ORBIT TRADERS ADVANCE", "UNALLOCATED DEC ADVANCE"), "N349261215001212", None, Decimal("22500.00")),
)


def fmt_inr(amount: Decimal) -> str:
    whole, frac = f"{amount:.2f}".split(".")
    if len(whole) > 3:
        tail = whole[-3:]
        head = whole[:-3]
        groups = []
        while head:
            groups.insert(0, head[-2:])
            head = head[:-2]
        whole = ",".join(groups) + "," + tail
    return f"{whole}.{frac}"


def draw_right(page: pymupdf.Page, right_x: float, y: float, text: str, *, font: str = "helv", size: float = 8.5, color=(0.1, 0.1, 0.1)) -> None:
    width = pymupdf.get_text_length(text, fontname=font, fontsize=size)
    page.insert_text((right_x - width, y), text, fontname=font, fontsize=size, color=color)


def build_invoices_pdf(dest: Path) -> None:
    with pymupdf.open() as doc:
        for inv in INVOICES:
            page = doc.new_page(width=595, height=842)  # A4
            accent = (0.14, 0.32, 0.30)
            muted = (0.42, 0.44, 0.46)
            ink = (0.10, 0.12, 0.14)

            page.draw_rect(pymupdf.Rect(0, 0, 595, 88), color=None, fill=accent)
            page.insert_text((44, 42), "Demo Meridian Industrial Supplies", fontname="hebo", fontsize=17, color=(1, 1, 1))
            page.insert_text((44, 62), "TAX INVOICE  |  Currency: INR  |  GSTIN: 27AADCM0001K1Z0", fontname="helv", fontsize=8.5, color=(0.86, 0.92, 0.91))
            draw_right(page, 551, 46, "SYNTHETIC TEST DATA", font="hebo", size=9, color=(0.98, 0.78, 0.56))

            page.insert_text((44, 132), "BILL TO", fontname="hebo", fontsize=8.5, color=muted)
            draw_right(page, 551, 132, inv.invoice_id, font="hebo", size=14, color=accent)
            page.insert_text((44, 152), inv.contact, fontname="helv", fontsize=10, color=ink)
            draw_right(page, 551, 152, f"Invoice date: {inv.invoice_date}", font="helv", size=9.5, color=ink)
            page.insert_text((44, 169), inv.buyer_name, fontname="hebo", fontsize=10.5, color=ink)
            draw_right(page, 551, 169, f"Due date: {inv.due_date}", font="helv", size=9.5, color=ink)
            page.insert_text((44, 186), f"{inv.city}  |  GSTIN: {inv.gstin}", fontname="helv", fontsize=8.5, color=muted)

            # Line item table
            page.draw_rect(pymupdf.Rect(44, 224, 551, 250), color=None, fill=(0.94, 0.95, 0.96))
            page.insert_text((56, 241), "DESCRIPTION", fontname="hebo", fontsize=8.5, color=muted)
            draw_right(page, 340, 241, "QTY", font="hebo", size=8.5, color=muted)
            draw_right(page, 435, 241, "RATE (INR)", font="hebo", size=8.5, color=muted)
            draw_right(page, 539, 241, "AMOUNT (INR)", font="hebo", size=8.5, color=muted)

            page.insert_text((56, 280), inv.item, fontname="helv", fontsize=10, color=ink)
            draw_right(page, 340, 280, str(inv.qty), font="helv", size=10, color=ink)
            draw_right(page, 435, 280, fmt_inr(inv.rate), font="helv", size=10, color=ink)
            draw_right(page, 539, 280, fmt_inr(inv.taxable), font="helv", size=10, color=ink)
            page.draw_line((44, 300), (551, 300), color=(0.85, 0.87, 0.89), width=0.8)

            # Totals block
            page.insert_text((345, 344), "Subtotal", fontname="helv", fontsize=10, color=muted)
            draw_right(page, 539, 344, fmt_inr(inv.taxable), font="helv", size=10, color=ink)
            page.insert_text((345, 368), "GST (18%)", fontname="helv", fontsize=10, color=muted)
            draw_right(page, 539, 368, fmt_inr(inv.gst), font="helv", size=10, color=ink)
            page.draw_rect(pymupdf.Rect(330, 386, 551, 432), color=None, fill=(0.94, 0.96, 0.96))
            draw_right(page, 539, 405, "TOTAL INVOICE AMOUNT", font="hebo", size=8, color=accent)
            draw_right(page, 539, 423, f"INR {fmt_inr(inv.total)}", font="hebo", size=13, color=ink)

            # Notes
            page.draw_line((44, 710), (551, 710), color=(0.85, 0.87, 0.89), width=0.6)
            page.insert_text((44, 730), "Reference and document notes", fontname="hebo", fontsize=9, color=ink)
            page.insert_text((44, 748), "Supplier: Demo Meridian Industrial Supplies (Fictional MSME test supplier)", fontname="helv", fontsize=8.5, color=muted)
            page.insert_text((44, 764), f"Invoice reference: {inv.invoice_id} | Synthetic test data for FinVerity reconciliation.", fontname="helv", fontsize=8.5, color=muted)
            page.insert_text((44, 806), "FICTIONAL TEST INVOICE - NOT VALID FOR PAYMENT OR TAX FILING", fontname="helv", fontsize=7.5, color=muted)
            draw_right(page, 551, 806, inv.invoice_id, font="hebo", size=8, color=muted)
        dest.write_bytes(doc.tobytes(deflate=True))


def _draw_statement_frame(page: pymupdf.Page, y_top: float, y_bottom: float, *, with_header: bool) -> None:
    xs = (30, 82, 268, 355, 408, 482, 556, 636)
    page.draw_rect(pymupdf.Rect(xs[0], y_top, xs[-1], y_bottom), color=(0.35, 0.35, 0.35), width=0.7)
    for x in xs[1:-1]:
        page.draw_line((x, y_top), (x, y_bottom), color=(0.6, 0.6, 0.6), width=0.5)
    if with_header:
        page.draw_line((xs[0], y_top + 22), (xs[-1], y_top + 22), color=(0.35, 0.35, 0.35), width=0.7)
        headers = [
            (40, "Date"),
            (142, "Narration"),
            (282, "Chq./Ref.No."),
            (364, "Value Dt"),
            (414, "Withdrawal Amt."),
            (494, "Deposit Amt."),
            (566, "Closing Balance"),
        ]
        for x, label in headers:
            page.insert_text((x, y_top + 14), label, fontname="hebo", fontsize=7.2, color=(0.12, 0.12, 0.12))


def _render_txn_rows(page: pymupdf.Page, rows: tuple[SampleTxn, ...], start_y: float, balance: Decimal) -> Decimal:
    y = start_y
    for txn in rows:
        if txn.credit is not None:
            balance += txn.credit
        if txn.debit is not None:
            balance -= txn.debit
        page.insert_text((38, y), txn.date, fontname="helv", fontsize=7.8, color=(0.1, 0.1, 0.1))
        for offset, line in enumerate(txn.narration):
            page.insert_text((88, y + offset * 10), line, fontname="helv", fontsize=7.4, color=(0.1, 0.1, 0.1))
        page.insert_text((274, y), txn.ref, fontname="helv", fontsize=7.2, color=(0.2, 0.2, 0.2))
        page.insert_text((362, y), txn.date, fontname="helv", fontsize=7.6, color=(0.2, 0.2, 0.2))
        if txn.debit is not None:
            draw_right(page, 476, y, fmt_inr(txn.debit), font="helv", size=7.8)
        if txn.credit is not None:
            draw_right(page, 550, y, fmt_inr(txn.credit), font="helv", size=7.8)
        draw_right(page, 630, y, fmt_inr(balance), font="helv", size=7.8)
        y += max(26, 12 * len(txn.narration) + 12)
    return balance


def build_statement_pdf(dest: Path) -> None:
    page1_txns = TRANSACTIONS[:7]
    page2_txns = TRANSACTIONS[7:]
    total_debits = sum((t.debit for t in TRANSACTIONS if t.debit), Decimal("0.00"))
    total_credits = sum((t.credit for t in TRANSACTIONS if t.credit), Decimal("0.00"))
    closing = OPENING_BALANCE + total_credits - total_debits

    with pymupdf.open() as doc:
        p1 = doc.new_page(width=666, height=500)
        p1.insert_text((30, 34), "DEMO NATIONAL BANK OF INDIA", fontname="hebo", fontsize=13, color=(0.12, 0.22, 0.38))
        draw_right(p1, 636, 32, "Page No .: 1", font="helv", size=8, color=(0.35, 0.35, 0.35))
        p1.insert_text((30, 54), "Account Holder : Demo Meridian Industrial Supplies", fontname="helv", fontsize=8.5)
        p1.insert_text((30, 68), "Account No     : 00001234567890 (CURRENT ACCOUNT - SYNTHETIC TEST DATA)", fontname="helv", fontsize=8.5)
        p1.insert_text((30, 82), "Period         : 01/11/2026 To 20/12/2026  |  Currency : INR", fontname="helv", fontsize=8.5)
        draw_right(p1, 636, 68, f"Opening Balance : {fmt_inr(OPENING_BALANCE)}", font="hebo", size=8.5)

        _draw_statement_frame(p1, 102, 415, with_header=True)
        balance = _render_txn_rows(p1, page1_txns, 140, OPENING_BALANCE)
        p1.insert_text((30, 444), "FICTIONAL TEST BANK STATEMENT - NOT A REAL FINANCIAL DOCUMENT", fontname="helv", fontsize=7.5, color=(0.4, 0.4, 0.4))

        p2 = doc.new_page(width=666, height=500)
        draw_right(p2, 636, 26, "Page No .: 2", font="helv", size=8, color=(0.35, 0.35, 0.35))
        p2.insert_text((30, 26), "Account Statement (continued) - Demo Meridian Industrial Supplies", fontname="helv", fontsize=8.5, color=(0.25, 0.25, 0.25))
        _draw_statement_frame(p2, 44, 280, with_header=False)
        _render_txn_rows(p2, page2_txns, 68, balance)

        p2.insert_text((30, 316), "STATEMENT SUMMARY :", fontname="hebo", fontsize=9, color=(0.12, 0.22, 0.38))
        p2.draw_line((30, 323), (636, 323), color=(0.5, 0.5, 0.5), width=0.6)
        summary_lines = (
            f"Opening Balance : INR {fmt_inr(OPENING_BALANCE)}",
            f"Dr Count        : {sum(1 for t in TRANSACTIONS if t.debit)}    Total Debits  : INR {fmt_inr(total_debits)}",
            f"Cr Count        : {sum(1 for t in TRANSACTIONS if t.credit)}    Total Credits : INR {fmt_inr(total_credits)}",
            f"Closing Balance : INR {fmt_inr(closing)}",
        )
        for idx, line in enumerate(summary_lines):
            p2.insert_text((30, 342 + idx * 16), line, fontname="cour", fontsize=8.5, color=(0.15, 0.15, 0.15))
        p2.insert_text((30, 444), "*** End of Statement ***  |  SYNTHETIC TEST DATA FOR FINVERITY", fontname="helv", fontsize=7.5, color=(0.4, 0.4, 0.4))

        dest.write_bytes(doc.tobytes(deflate=True))


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    invoices_path = OUT_DIR / "FinVerity_Test_Invoices.pdf"
    statement_path = OUT_DIR / "FinVerity_Test_Bank_Statement.pdf"
    build_invoices_pdf(invoices_path)
    build_statement_pdf(statement_path)

    if DOWNLOADS_DIR.is_dir():
        (DOWNLOADS_DIR / invoices_path.name).write_bytes(invoices_path.read_bytes())
        (DOWNLOADS_DIR / statement_path.name).write_bytes(statement_path.read_bytes())

    print(f"Created {invoices_path} ({invoices_path.stat().st_size} bytes)")
    print(f"Created {statement_path} ({statement_path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
