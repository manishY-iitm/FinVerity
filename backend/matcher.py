"""Compatibility import for backend.app.reconciliation.matcher."""

import sys

from .app.reconciliation import matcher

sys.modules[__name__] = matcher
