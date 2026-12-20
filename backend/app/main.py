"""FastAPI application and router registration."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api.access import configure_access
from .api.ledger_routes import router as ledger_router
from .api.period_routes import router as period_router
from .api.observability import configure_observability, cors_origins
from .api.routes import DEMO_DATE, DEMO_DIR, parse_rows, router
from .api.workspace_routes import router as workspace_router
from .api.v2_routes import router as v2_router
from .database.db import init_db

app = FastAPI(title="Reconova AI (FinVerity)", version="2.1",
              description="Invoice-to-payment reconciliation. The v2 allocation ledger uses integer paise.")
configure_access(app)
configure_observability(app)
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins(),
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)
init_db()
app.include_router(v2_router)
app.include_router(router)
app.include_router(ledger_router)
app.include_router(workspace_router)
app.include_router(period_router)
