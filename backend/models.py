"""Compatibility import for backend.app.schemas.models."""

import sys

from .app.schemas import models

sys.modules[__name__] = models
