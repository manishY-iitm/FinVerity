"""Deterministic Indian financial data validators (GSTIN checksum, duplicates)."""

from __future__ import annotations

import re
from collections import Counter

from .models import BankCredit, Invoice

_GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
_GSTIN_RE = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")


def is_valid_gstin(gstin: str | None) -> bool | None:
    """Validate an Indian 15-character GSTIN including mod-36 check character.

    Returns None when GSTIN is absent so missing values are never fabricated.
    """
    if not gstin:
        return None
    normalized = gstin.strip().upper()
    if not _GSTIN_RE.match(normalized):
        return False

    state_code = int(normalized[:2])
    if not (1 <= state_code <= 38 or state_code in {97, 99}):
        return False

    factor = 1
    total = 0
    for ch in normalized[:-1]:
        code_point = _GSTIN_CHARS.index(ch)
        digit = factor * code_point
        factor = 2 if factor == 1 else 1
        total += (digit // 36) + (digit % 36)

    remainder = total % 36
    check_code = (36 - remainder) % 36
    return normalized[-1] == _GSTIN_CHARS[check_code]


def detect_duplicate_utrs(credits: list[BankCredit]) -> set[str]:
    counts = Counter(
        credit.utr.strip().upper()
        for credit in credits
        if credit.utr and credit.utr.strip()
    )
    return {utr for utr, count in counts.items() if count > 1}


def detect_invoice_flags(invoice: Invoice) -> list[str]:
    flags: list[str] = []
    valid = is_valid_gstin(invoice.gstin)
    if valid is False:
        flags.append("INVALID_GSTIN")
    if invoice.gst_amount == 0:
        flags.append("ZERO_GST")
    return flags


def detect_credit_flags(credit: BankCredit, duplicate_utrs: set[str]) -> list[str]:
    flags: list[str] = []
    if credit.utr and credit.utr.strip().upper() in duplicate_utrs:
        flags.append("DUPLICATE_UTR")
    if credit.credit_note_amount > 0:
        flags.append("CREDIT_NOTE_APPLIED")
    return flags
