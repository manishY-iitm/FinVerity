"""Compatibility import for backend.app.reconciliation.optimizer."""

import sys

from .app.reconciliation import optimizer

sys.modules[__name__] = optimizer
