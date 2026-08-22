# FastAPI Quick Reference

Quick reference guide for common FastAPI patterns and code examples.

---

## App setup

```python
from fastapi import FastAPI

app = FastAPI()
```

Run with: `fastapi dev main.py` (dev, auto-reload) or `fastapi run` (production)

---

## Path operations

```python
from fastapi import FastAPI, HTTPException, status

app = FastAPI()

@app.get("/items/{item_id}")
def read_item(item_id: int, q: str | None = None):
    if item_id not in items_db:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    return {"item_id": item_id, "q": q}
```

Use `async def` only when calling async libraries (databases, HTTP clients). Use `def` for sync operations. FastAPI handles both transparently.

---

## Request body via Pydantic

```python
from fastapi import FastAPI
from pydantic import BaseModel

class Item(BaseModel):
    name: str
    price: float
    tax: float | None = None

app = FastAPI()

@app.post("/items/")
def create_item(item: Item) -> Item:
    return item
```

---

## Parameters (Path, Query, Header, Cookie)

Parameters that are part of the path → path parameters. Singular types (int, str, bool) not in path → query. Pydantic models → body.

```python
from fastapi import FastAPI, Path, Query, Header

app = FastAPI()

@app.get("/items/{item_id}")
def read_item(
    item_id: int = Path(gt=0),
    q: str | None = Query(default=None, max_length=50),
    x_token: str = Header(alias="X-Token"),
):
    return {"item_id": item_id, "q": q, "x_token": x_token}
```

---

## Dependencies (prefer `Annotated` pattern)

```python
from typing import Annotated
from fastapi import Depends, FastAPI, Header, HTTPException

app = FastAPI()

async def verify_token(x_token: str = Header()):
    if x_token != "secret":
        raise HTTPException(status_code=400, detail="Invalid token")

@app.get("/items/")
def read_items(token: Annotated[str, Depends(verify_token)]):
    return {"token": token}
```

Use `Annotated[Type, Depends(func)]` (not `Type = Depends(func)`). This is the modern recommended style since FastAPI 0.95+.

Type alias for repeated use: `VerifyDep = Annotated[str, Depends(verify_token)]`

Dependencies support sub-dependencies, `yield` (for cleanup), and `async def`.

---

## Modular apps with APIRouter

```python
# app/routers/items.py
from fastapi import APIRouter, Depends

router = APIRouter(prefix="/items", tags=["items"])

@router.get("/")
def list_items():
    return [{"name": "Foo"}]

# app/main.py
from fastapi import FastAPI
from .routers import items

app = FastAPI()
app.include_router(items.router)
```

Router-level `prefix`, `tags`, `dependencies`, `responses` apply to all routes in the router.

---

## Error handling

Every error response must use a **structured envelope** with machine-readable codes and agent-friendly detail messages. Vague `"Not found"` responses cause LLM agents to get stuck — they can't self-correct without actionable information.

Minimal pattern (inline):

```python
from fastapi import HTTPException, status

raise HTTPException(
    status_code=status.HTTP_404_NOT_FOUND,
    detail={
        "code": "RESOURCE_NOT_FOUND",
        "message": f"Item with id={item_id} not found",
    },
)
```

**For the full reference covering all status codes (400, 401, 403, 404, 409, 422, 429, 500), custom exception handlers, validation error override, and testing patterns**: See [errors.md](errors.md).

---

## Response model

```python
from fastapi import FastAPI
from pydantic import BaseModel

class ItemOut(BaseModel):
    name: str
    price: float

class ItemIn(BaseModel):
    name: str
    price: float
    secret: str

app = FastAPI()

@app.post("/items/", response_model=ItemOut)
def create_item(item: ItemIn):
    # response_model filters out `secret` from the response
    return item
```

Use separate models for input and output to avoid exposing internal fields.

---

## CORS

```python
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
```

---

## Testing

Use `pytest` with `httpx` (included in `fastapi[standard]`). All tests are sync `def` (not async).

**Conventions:**
- File names: `test_*.py`
- Test functions: `def test_<scenario>()`
- Use classes for grouping endpoint tests: `class TestReadItem:`
- Status codes via `starlette.status` constants

```python
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

def test_read_item():
    response = client.get("/items/1")
    assert response.status_code == 200
    assert response.json() == {"item_id": 1}
```

**For fixture patterns, conftest setup, parametrize, and the TDD red-green cycle**: See [testing.md](testing.md).

---

## Lifespan (startup/shutdown)

```python
from contextlib import asynccontextmanager
from fastapi import FastAPI
from sqlmodel import create_engine, SQLModel

@asynccontextmanager
async def lifespan(app: FastAPI):
    # startup: create resources and attach to app.state
    app.state.engine = create_engine(DATABASE_URL)
    SQLModel.metadata.create_all(app.state.engine)
    yield
    # shutdown: clean up resources (close connections, dispose engines)
    app.state.engine.dispose()

app = FastAPI(lifespan=lifespan)
```

Use `app.state` to share resources (engine, HTTP clients, caches) across the app. Access them in dependencies via `request.app.state.engine`.

Prefer the `lifespan` pattern over the deprecated `@app.on_event("startup")`.

---

## Static files

```python
from fastapi.staticfiles import StaticFiles

app = FastAPI()
app.mount("/static", StaticFiles(directory="static"), name="static")
```

---

## Background tasks

```python
from fastapi import BackgroundTasks, FastAPI

app = FastAPI()

def write_log(message: str):
    with open("log.txt", "a") as f:
        f.write(message)

@app.post("/items/")
def create_item(background_tasks: BackgroundTasks, item: str):
    background_tasks.add_task(write_log, f"Created: {item}")
    return {"status": "ok"}
```

---

## Middleware

```python
from fastapi import FastAPI, Request

app = FastAPI()

@app.middleware("http")
async def add_process_time_header(request: Request, call_next):
    import time
    start = time.time()
    response = await call_next(request)
    response.headers["X-Process-Time"] = str(time.time() - start)
    return response
```

**Execution order**: Middleware wraps in reverse — the last `@app.middleware` decorator runs first. When you stack middleware, each outer middleware's code *before* `await call_next(request)` runs before the inner one, and its code *after* `await call_next(request)` runs after the inner one completes. This is LIFO (last in, first out).

```python
# Execution order for this stack:
# 1. process_time before-log     (outermost — last registered, runs first)
# 2. logger before-log
# 3. route handler executes
# 4. logger after-log
# 5. process_time after-log      (outermost — runs last after inner finishes)

@app.middleware("http")
async def add_process_time_header(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Process-Time"] = str(time.perf_counter() - start)
    return response

@app.middleware("http")
async def log_requests(request: Request, call_next):
    logger.info(f"{request.method} {request.url.path}")
    response = await call_next(request)
    logger.info(f"→ {response.status_code}")
    return response
```

**Practical guidance**: Register broad infrastructure middleware (CORS, gzip, trusted hosts) last so they wrap everything. Register narrow observability middleware (timing, logging, metrics) first so they run close to the route. If order matters for correctness, add comments documenting the expected stack.

---

## Settings / env vars

```python
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    app_name: str = "My API"
    admin_email: str
    database_url: str = "sqlite:///./test.db"

settings = Settings()
```

Install `pydantic-settings`. Reads from env vars or `.env` file automatically.

---

## Server-Sent Events (SSE)

Stream real-time updates from server to client over HTTP.

```python
from sse_starlette.sse import EventSourceResponse
from fastapi import Request
import asyncio

async def event_generator(request: Request):
    """Async generator that yields SSE events"""
    for i in range(10):
        if await request.is_disconnected():
            break
        yield {
            "event": "update",           # Event type
            "data": {"count": i},        # Payload (auto-serialized)
            "id": i,                     # Event ID
            "retry": 3000                # Reconnect interval (ms)
        }
        await asyncio.sleep(1)

@app.get("/stream")
async def stream_events(request: Request):
    return EventSourceResponse(event_generator(request))
```

**Pattern**: `async def` generator with `yield` → wrap in `EventSourceResponse`. Always check `request.is_disconnected()` and use `await asyncio.sleep()` (never `time.sleep()`).

**For comprehensive patterns (progress tracking, log streaming, keepalive, error handling, testing)**: See [sse.md](sse.md).
