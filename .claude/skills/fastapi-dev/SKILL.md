---
name: fastapi-dev
description: |
  [What] Comprehensive FastAPI web framework skill for building Python APIs with modern patterns (Pydantic v2, Annotated dependencies, APIRouter modular structure, SQLModel/SQLAlchemy, OAuth2/JWT auth, testing with TestClient).
  [When] This skill should be used when the user asks to create, modify, debug, or deploy FastAPI applications, or when the codebase imports from fastapi, starlette, pydantic, sqlmodel, or uvicorn.
---

# FastAPI Dev

Build modern Python APIs with FastAPI, Pydantic v2, and SQLModel.

## What This Skill Does
- Create FastAPI applications with modern patterns (Pydantic v2, Annotated, APIRouter)
- Set up SQLModel/SQLAlchemy databases with full CRUD endpoints
- Implement OAuth2/JWT authentication, API keys, and HTTP Basic auth
- Build Server-Sent Events (SSE) streaming endpoints for real-time updates
- Write and run tests with pytest and TestClient
- Containerize and deploy FastAPI applications

## What This Skill Does NOT Do
- Deploy to specific cloud providers (AWS, GCP, Azure)
- Manage infrastructure or Kubernetes
- Handle frontend/UI development
- Implement complex event-driven architectures

---

## Before Implementation

Gather context to ensure successful implementation:

| Source | Gather |
|--------|--------|
| **Codebase** | Existing project structure (APIRouter modules vs flat), database setup, auth system, testing conventions, dependency management (pip/uv/poetry) |
| **Conversation** | User's specific requirements, endpoints needed, data models, auth preferences, deployment target |
| **Skill References** | Domain patterns from `references/` (SQLModel patterns, auth flows, CRUD templates, testing strategies, deployment configs) |
| **User Guidelines** | Project-specific conventions, team standards, existing dependencies |

Ensure all required context is gathered before implementing.
Only ask user for THEIR specific requirements (domain expertise is in this skill).

---

## Required Clarifications

Before building, clarify the user's specific context:

1. **Project structure**: "Flat files or modular APIRouter layout?"
   - Flat -> Single `main.py` (simple APIs, quick prototypes)
   - Modular -> `app/routers/`, `app/models/`, `app/schemas/` (larger projects, team development)

2. **Database**: "SQLModel/SQLAlchemy or no database?"
   - SQLModel -> Full ORM with Pydantic v2 integration, sync SQLite/PostgreSQL
   - Raw SQLAlchemy -> Async support, complex queries, asyncpg
   - None -> In-memory or file-based storage, simple APIs

3. **Authentication**: "JWT, API keys, or no auth?"
   - JWT -> OAuth2 with password bearer, refresh tokens, scopes
   - API key -> Header-based key validation
   - HTTP Basic -> Simple username/password via HTTPBasic
   - None -> Public endpoints

4. **Deployment target**: "Where will this run?"
   - Docker -> Containerized with docker-compose
   - Direct -> `fastapi run` on VM or bare metal
   - Serverless -> AWS Lambda via Mangum

### Optional Clarifications

5. **Testing**: "pytest with TestClient?" (yes by default if project already has tests)
6. **CORS**: "Any frontend domains to allow?" (ask if frontend is involved)

If user skips clarifications, proceed with sensible defaults: modular structure, SQLModel, JWT auth, Docker.

---

## Installation

```bash
uv add "fastapi[standard]"
```

The `standard` package includes: uvicorn, fastapi-cli, httpx (TestClient), jinja2 (templates), python-multipart (form parsing), email-validator.

For databases: `uv add sqlmodel` (SQLModel + SQLAlchemy)
For auth: `uv add "pwdlib[argon2]" "python-jose[cryptography]"`
For SSE: `uv add sse-starlette`
For agents: `uv add openai-agents` (OpenAI Agents SDK)

## Quick Reference

All FastAPI patterns are documented in [references/quick-reference.md](references/quick-reference.md).

| Pattern | Use For | Reference |
|---------|---------|-----------|
| App setup | Initialize FastAPI app | [quick-reference.md#app-setup](references/quick-reference.md#app-setup) |
| Path operations | Define endpoints (sync/async) | [quick-reference.md#path-operations](references/quick-reference.md#path-operations) |
| Request body | Parse JSON with Pydantic | [quick-reference.md#request-body-via-pydantic](references/quick-reference.md#request-body-via-pydantic) |
| Parameters | Path, Query, Header params | [quick-reference.md#parameters-path-query-header-cookie](references/quick-reference.md#parameters-path-query-header-cookie) |
| Dependencies | Inject with Annotated pattern | [quick-reference.md#dependencies-prefer-annotated-pattern](references/quick-reference.md#dependencies-prefer-annotated-pattern) |
| APIRouter | Modular route organization | [quick-reference.md#modular-apps-with-apirouter](references/quick-reference.md#modular-apps-with-apirouter) |
| Error handling | Structured error responses | [errors.md](references/errors.md) |
| Response models | Filter output fields | [quick-reference.md#response-model](references/quick-reference.md#response-model) |
| CORS | Cross-origin middleware | [quick-reference.md#cors](references/quick-reference.md#cors) |
| Testing | TestClient with pytest | [testing.md](references/testing.md) |
| Lifespan | Startup/shutdown resources | [quick-reference.md#lifespan-startupshutdown](references/quick-reference.md#lifespan-startupshutdown) |
| Static files | Serve static assets | [quick-reference.md#static-files](references/quick-reference.md#static-files) |
| Background tasks | Async task execution | [quick-reference.md#background-tasks](references/quick-reference.md#background-tasks) |
| Middleware | Request/response processing | [quick-reference.md#middleware](references/quick-reference.md#middleware) |
| Settings | Environment configuration | [quick-reference.md#settings--env-vars](references/quick-reference.md#settings--env-vars) |
| SSE streaming | Real-time server events | [sse.md](references/sse.md) |
| OpenAI Agents | Agent tools, streaming responses | [openai-agents.md](references/openai-agents.md) |

**Installation**: `uv add "fastapi[standard]"` (includes uvicorn, httpx, jinja2, multipart, email-validator)

---

## Standards Enforcement

### Must Follow

- [ ] Use `Annotated[Type, Depends(func)]` pattern (not `Type = Depends(func)`)
- [ ] Use `lifespan` pattern for startup/shutdown (not deprecated `@app.on_event`)
- [ ] Separate input and output Pydantic models (`ItemIn`/`ItemOut`)
- [ ] Use `response_model=` to control response serialization
- [ ] Use `HTTPException` with proper `status_code` constants from `starlette.status`
- [ ] Error responses use structured envelope with `code` + `message` fields (not bare strings)
- [ ] Error detail messages include the specific identifier and explain why it failed (see [references/errors.md](references/errors.md))
- [ ] Use `PasswordHash.recommended()` (Argon2) from `pwdlib` for password hashing
- [ ] Use separate DB table model (`User`), request schema (`UserCreate`), and response schema (`UserPublic`/`UserOut`) — never expose `hashed_password`
- [ ] Check for existing username/email before creating a user; raise 409 Conflict with a clear message on duplicates
- [ ] Use `Session` per request (get session in dependency, never share across requests)
- [ ] Use `model_dump(exclude_unset=True)` for PATCH endpoints (partial updates)
- [ ] Use `model_validate()` for creating model instances from compatible objects
- [ ] Use `session.refresh()` after commit to fetch generated fields (IDs, timestamps)
- [ ] For SSE: use `async def` generators with `await asyncio.sleep()`, wrap in `EventSourceResponse`, check `request.is_disconnected()`
- [ ] For SSE: include `event` field for typed events, `id` for resumption, `retry` for reconnection interval
- [ ] For OpenAI Agents: use `@function_tool` decorator with type hints and docstrings on all agent tools
- [ ] For OpenAI Agents: tools must return error dicts (not raise exceptions) for agent-friendly error handling
- [ ] For OpenAI Agents: use session factories directly in tools (not dependency injection via `Depends()`)

### Must Avoid

- **Sharing sessions across requests** — Always create a new session per request via dependency injection
- **Using `sync def` for async database calls** — Use `async def` when the endpoint calls async ORM operations
- **Hardcoding secrets** — Never hardcode `SECRET_KEY`, database URLs, or API keys. Use `pydantic-settings` + env vars
- **Using deprecated `@app.on_event("startup")`** — Use the `lifespan` context manager pattern instead
- **Returning raw `dict`/`list` without Pydantic validation** — Always use Pydantic models for request bodies and response models
- **Exposing internal fields** — Don't return password hashes or internal IDs unless explicitly intended. Use separate output models
- **Raising `HTTPException` directly without dependency injection** — Raise in dependencies or route handlers, not in middleware (return a `Response` instead)
- **Catching broad `Exception` in route handlers** — Let FastAPI handle unexpected errors, use custom exception handlers for specific cases
- **Vague error detail messages** — Always include the specific resource identifier and why it failed. `"Not found"` becomes `"Item with id=42 not found"`. Agent callers cannot debug vague errors.
- **Using `sync` SQLAlchemy session with `async` endpoints** — Leads to thread-safety issues. Use sync session with sync endpoints or async session with async endpoints
- **Storing plaintext passwords** — Always hash with `pwdlib` Argon2 before storing
- **Using flat User models for both DB and schemas** — Use separate `User` (DB table), `UserCreate` (request), and `UserPublic`/`UserOut` (response) models. Never expose `hashed_password` in responses.
- **Skipping duplicate checks on user registration** — Always query for existing username/email before creating a user. Raise 409 Conflict on duplicates.
- **Using `def` (sync) generators for SSE** — SSE requires `async def` with `await asyncio.sleep()`, not `time.sleep()`
- **Ignoring client disconnects in SSE streams** — Always check `await request.is_disconnected()` to prevent resource leaks
- **Blocking calls in SSE generators** — Use async I/O only; blocking calls will stall the event loop
- **Missing type hints or docstrings on agent tools** — OpenAI Agents rely on these to understand tool capabilities
- **Raising exceptions in agent tools** — Tools should return error dicts like `{"error": "message"}` for agent-friendly error handling
- **Using Depends() in agent tools** — Tools can't use FastAPI dependency injection; use session factories directly

---

## Official Documentation

| Resource | URL | Use For |
|----------|-----|---------|
| FastAPI Docs | https://fastapi.tiangolo.com/ | Main reference: path operations, dependencies, middleware, testing |
| FastAPI Advanced | https://fastapi.tiangolo.com/advanced/ | WebSockets, background tasks, custom responses |
| Pydantic v2 | https://docs.pydantic.dev/latest/ | Model config, validators, serialization |
| SQLModel | https://sqlmodel.tiangolo.com/ | Table models, relationships, sessions |
| SQLAlchemy 2.0 | https://docs.sqlalchemy.org/en/20/ | Core/ORM, async engine, complex queries |
| Alembic | https://alembic.sqlalchemy.org/ | Database migrations |
| pwdlib | https://pwdlib.dev/ | Password hashing (Argon2, bcrypt) |
| python-jose | https://github.com/mpdavis/python-jose | JWT encode/decode |

For patterns not covered in this skill's references, fetch from official docs first (use `fetch-library-docs` or Context7).

---

## Output Specification

Every generated FastAPI application follows this structure:

### Project Layout (Medium-to-Large)
```
app/
├── main.py              # App creation, middleware, include_routers
├── routers/             # APIRouter modules per resource
│   ├── __init__.py
│   ├── items.py
│   └── users.py
├── models/              # SQLModel/SQLAlchemy table models
│   ├── __init__.py
│   └── item.py
├── schemas/             # Pydantic input/output models
│   ├── __init__.py
│   └── item.py
├── dependencies.py      # Shared dependencies (auth, sessions)
└── core/
    ├── config.py        # Settings via pydantic-settings
    ├── database.py      # Engine and session factory
    └── security.py      # Auth utilities (JWT, hashing)
```

### Small/Simple Layout
```
main.py                  # Everything in one file
```

### Required Elements
- [ ] `Settings` class via `pydantic-settings` for configuration
- [ ] Session-per-request dependency for database operations
- [ ] Health check endpoint (`GET /health` returns 200)
- [ ] Input/output Pydantic model separation
- [ ] Proper HTTP status codes (201 for create, 204 for delete, etc.)

---

## Output Checklist

Before delivering, verify ALL items:

### Functional
- [ ] All endpoints respond correctly (happy path)
- [ ] Error cases return appropriate status codes (404, 422, 401, 403)
- [ ] Auth-protected endpoints reject unauthenticated requests
- [ ] Database operations persist correctly (create, read, update, delete)
- [ ] Input validation rejects invalid data (422)
- [ ] Error responses include `code` + `message` fields (not bare strings)
- [ ] Error detail messages include specific identifiers and explain the cause
- [ ] 500 errors never leak stack traces or internal details

### Security
- [ ] Secrets loaded from environment variables (not hardcoded)
- [ ] Password hashing uses Argon2 (pwdlib)
- [ ] CORS configured for specific origins (not `["*"]` in production)
- [ ] No sensitive data leaked in error responses
- [ ] Auth tokens have expiry
- [ ] Separate DB model / request schema / response schema for users (never expose hashed_password)
- [ ] Duplicate username/email check before user creation (409 Conflict)

### Quality
- [ ] Uses `Annotated` pattern for dependencies (not old-style)
- [ ] Uses `lifespan` pattern (not deprecated `on_event`)
- [ ] Separate input/output Pydantic models
- [ ] Proper type hints throughout
- [ ] `response_model=` set on all endpoints

### Deployment
- [ ] `pyproject.toml` or `requirements.txt` with pinned deps
- [ ] Dockerfile present (if Docker deployment)
- [ ] Settings via environment variables (no hardcoded config)
- [ ] Database migrations handled (Alembic or auto-create)

---

## References

- **SQLModel databases**: See [references/sqlmodel.md](references/sqlmodel.md)
- **OAuth2 / JWT security**: See [references/security.md](references/security.md)
- **Common CRUD patterns**: See [references/crud.md](references/crud.md)
- **Testing patterns & TDD**: See [references/testing.md](references/testing.md)
- **Deployment**: See [references/deployment.md](references/deployment.md)
- **Structured error handling**: See [references/errors.md](references/errors.md) — full patterns for 400/401/403/404/409/422/429/500 with agent-friendly messages, custom handlers, and testing
- **Server-Sent Events (SSE)**: See [references/sse.md](references/sse.md) — async generators with yield, EventSourceResponse, event format, error handling, progress tracking, log streaming, testing
- **OpenAI Agents SDK**: See [references/openai-agents.md](references/openai-agents.md) — function_tool decorator, Agent creation with tools, Runner.run_streamed(), FastAPI integration patterns, converting endpoints to agent tools
