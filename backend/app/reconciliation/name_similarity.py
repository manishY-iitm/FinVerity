"""RapidFuzz-backed buyer/payer name normalization and similarity scoring."""

from __future__ import annotations

import re

try:
    from rapidfuzz import fuzz as _rf_fuzz
except ImportError:  # pragma: no cover - fallback only if optional pkg absent
    _rf_fuzz = None
    from difflib import SequenceMatcher

LEGAL_SUFFIXES = {
    "pvt",
    "private",
    "ltd",
    "limited",
    "llp",
    "llc",
    "inc",
    "corp",
    "corporation",
    "co",
    "company",
    "m/s",
    "ms",
}

NAME_THRESHOLD = 0.84


def normalize_name(name: str | None) -> str:
    if not name:
        return ""
    tokens = re.findall(r"[^\W_]+", name.casefold())
    filtered = [tok for tok in tokens if tok not in LEGAL_SUFFIXES]
    return " ".join(filtered or tokens)


def name_similarity(buyer_name: str | None, payer_text: str | None, *, has_explicit_payer: bool) -> float:
    """Return deterministic similarity score in [0.0, 1.0]."""
    buyer_key = normalize_name(buyer_name)
    payer_key = normalize_name(payer_text)
    if not buyer_key or not payer_key:
        return 0.0

    # Exact word-bounded containment in bank narrations is high-signal
    if not has_explicit_payer and f" {buyer_key} " in f" {payer_key} ":
        return 0.96

    if _rf_fuzz is not None:
        if has_explicit_payer:
            score = max(
                _rf_fuzz.ratio(buyer_key, payer_key),
                _rf_fuzz.token_sort_ratio(buyer_key, payer_key),
                _rf_fuzz.token_set_ratio(buyer_key, payer_key) * 0.96,
            )
        else:
            score = max(
                _rf_fuzz.partial_ratio(buyer_key, payer_key) * 0.95,
                _rf_fuzz.token_set_ratio(buyer_key, payer_key),
            )
        return round(min(100.0, max(0.0, score)) / 100.0, 4)

    return round(SequenceMatcher(None, buyer_key, payer_key, autojunk=False).ratio(), 4)
