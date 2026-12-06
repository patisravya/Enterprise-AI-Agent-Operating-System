import time
import uuid
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded

from app.config import get_settings
from app.database import SessionLocal, engine
from app.logging_config import logger
from app.migrations import run_migrations
from app.rate_limit import limiter
from app.routers import (
    agents_router,
    assistant_router,
    auth_router,
    context_router,
    governance_router,
    observability_router,
    tools_router,
    workflows_router,
)
from app.seed import seed_demo_data

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    run_migrations(engine)
    db = SessionLocal()
    try:
        seed_demo_data(db)
    finally:
        db.close()
    # Pre-warm FastEmbed semantic model at startup so first RAG query has zero cold-start delay
    from app.services.vector_service import _get_fastembed_model
    _get_fastembed_model()
    yield


app = FastAPI(
    title="ContextOS API",
    description="The Operating System for Enterprise AI Agents — Orchestration, Shared Context, Tooling, Observability, Evaluation, and Governance.",
    version="2.0.0",
    lifespan=lifespan,
)

app.state.limiter = limiter

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Organization-Id"],
)


@app.middleware("http")
async def structured_request_logging(request: Request, call_next):
    request_id = uuid.uuid4().hex[:12]
    started = time.perf_counter()
    try:
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - started) * 1000, 2)
        response.headers["X-Request-Id"] = request_id
        logger.info(
            f"{request.method} {request.url.path} -> {response.status_code}",
            extra={
                "request_id": request_id,
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
            },
        )
        return response
    except Exception as exc:
        duration_ms = round((time.perf_counter() - started) * 1000, 2)
        logger.exception(
            f"Unhandled error in {request.method} {request.url.path}: {exc}",
            extra={"request_id": request_id, "method": request.method, "path": request.url.path, "duration_ms": duration_ms},
        )
        return JSONResponse(
            status_code=500,
            content={
                "detail": "An unexpected internal server error occurred.",
                "error_code": "INTERNAL_ERROR",
                "request_id": request_id,
            },
        )


@app.exception_handler(RateLimitExceeded)
async def rate_limit_handler(_request: Request, exc: RateLimitExceeded):
    return JSONResponse(
        status_code=429,
        content={"detail": f"Rate limit exceeded: {exc.detail}", "error_code": "RATE_LIMIT_EXCEEDED"},
    )


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail, "error_code": f"HTTP_{exc.status_code}"},
        headers=exc.headers,
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError):
    return JSONResponse(
        status_code=422,
        content={"detail": exc.errors(), "error_code": "VALIDATION_ERROR"},
    )


app.include_router(auth_router.router)
app.include_router(assistant_router.router)
app.include_router(agents_router.router)
app.include_router(context_router.router)
app.include_router(workflows_router.router)
app.include_router(tools_router.router)
app.include_router(observability_router.router)
app.include_router(governance_router.router)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "service": "ContextOS Backend",
        "version": "2.0.0",
        "environment": settings.contextos_env,
        "nvidia_configured": settings.nvidia_configured,
    }
