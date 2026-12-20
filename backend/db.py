"""Compatibility import for backend.app.database.db."""

import sys

from .app.database import db

sys.modules[__name__] = db
