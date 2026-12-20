"""Request metadata and stable infrastructure errors."""

import json
import logging
import os
from time import perf_counter
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

logger = logging.getLogger("uvicorn.error.finverity.api")


def cors_origins() -> list[str]:
    raw = os.getenv("FINVERITY_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    return [origin.strip() for origin in raw.split(",") if origin.strip() and origin.strip() != "*"]


def configure_observability(app: FastAPI) -> None:
    @app.exception_handler(SQLAlchemyError)
    async def database_error(request: Request, exc: SQLAlchemyError):
        logger.error(json.dumps({"event": "database.error", "error_type": type(exc).__name__,
                                 "request_id": getattr(request.state, "request_id", None)}))
        return JSONResponse(status_code=503, content={"detail": "Reconciliation storage is temporarily unavailable."})

    @app.middleware("http")
    async def log_request(request: Request, call_next):
        started = perf_counter()
        request.state.request_id = uuid4().hex
        status = 500
        try:
            response = await call_next(request)
            status = response.status_code
            response.headers["X-Request-ID"] = request.state.request_id
            response.headers["Cache-Control"] = "no-store"
            return response
        finally:
            route = request.scope.get("route")
            logger.info(json.dumps({"event": "http.request", "request_id": request.state.request_id,
                                    "method": request.method, "route": getattr(route, "path", None),
                                    "status": status, "duration_ms": round((perf_counter() - started) * 1000, 2)}))
