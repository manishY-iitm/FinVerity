"""Optional authenticated pilot access with a separate SQLite database per workspace."""

import json
import os
import re
from contextvars import ContextVar
from dataclasses import dataclass
from hashlib import sha256
from hmac import compare_digest
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse


@dataclass(frozen=True)
class Principal:
    workspace: str
    actor: str
    role: str


principal: ContextVar[Principal | None] = ContextVar("finverity_principal", default=None)


def workspace_root() -> Path:
    default = "/tmp/finverity/workspaces" if os.getenv("VERCEL") else "backend/data/workspaces"
    return Path(os.getenv("FINVERITY_WORKSPACE_ROOT", default)).resolve()


def require_role(*roles: str) -> Principal | None:
    user = principal.get()
    if user is not None and user.role not in roles:
        raise HTTPException(403, detail="Your workspace role cannot perform this operation.")
    return user


def configure_access(app: FastAPI) -> None:
    config = json.loads(os.getenv("FINVERITY_ACCESS_JSON") or "{}")
    if not isinstance(config, dict):
        raise ValueError("FINVERITY_ACCESS_JSON must be an object of token digests.")
    credentials = {}
    for digest, entry in config.items():
        if not re.fullmatch(r"[0-9a-f]{64}", digest):
            raise ValueError("Each pilot credential key must be a SHA-256 token digest.")
        user = Principal(entry["workspace"], entry["actor"], entry["role"])
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,49}", user.workspace) or not user.actor.strip() or len(user.actor) > 120:
            raise ValueError("Invalid pilot workspace or actor.")
        if user.role not in {"admin", "reviewer", "editor", "viewer"}:
            raise ValueError("Invalid pilot role.")
        credentials[digest] = user

    @app.middleware("http")
    async def workspace_access(request: Request, call_next):
        if not credentials or not request.url.path.startswith("/api/") or request.method == "OPTIONS":
            return await call_next(request)
        scheme, _, token = request.headers.get("authorization", "").partition(" ")
        user = None
        if scheme.lower() == "bearer" and 32 <= len(token) <= 512:
            digest = sha256(token.encode()).hexdigest()
            user = next((entry for key, entry in credentials.items() if compare_digest(key, digest)), None)
        if user is None:
            return JSONResponse(status_code=401, content={"detail": "A workspace bearer token is required."},
                                headers={"WWW-Authenticate": "Bearer"})
        if user.role == "viewer" and request.method != "GET":
            return JSONResponse(status_code=403, content={"detail": "This workspace credential is read-only."})
        context = principal.set(user)
        try:
            return await call_next(request)
        finally:
            principal.reset(context)
