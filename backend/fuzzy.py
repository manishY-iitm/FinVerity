"""Compatibility import for backend.app.reconciliation.name_similarity."""

import sys

from .app.reconciliation import name_similarity

sys.modules[__name__] = name_similarity
