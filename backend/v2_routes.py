"""Compatibility import for backend.app.api.v2_routes."""

import sys

from .app.api import v2_routes

sys.modules[__name__] = v2_routes
