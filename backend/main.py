"""Compatibility import for backend.app.main."""

import sys

from .app import main

sys.modules[__name__] = main
