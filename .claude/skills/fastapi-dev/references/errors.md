# Structured Error Handling

```json
// Vague — agent has no idea what to fix
{"detail": "Not found"}

// Actionable — agent can self-correct
{
  "error": {
    "code": "RESOURCE_NOT_FOUND",
    "message": "Item with id=42 not found in collection 'products'",
    "details": {
      "resource_type": "Item",
      "resource_id": "42",
      "collection": "products"
    }
  }
}
```

---

## Error Response Envelope

Use a consistent Pydantic model for all error responses across the API:

```python
from pydantic import BaseModel
from datetime import datetime, timezone

class ErrorDetail(BaseModel):
    """A single error message with context."""
    code: str           # Machine-readable error code, e.g. "RESOURCE_NOT_FOUND"
    message: str        # Human-readable description — specific, not generic
    field: str | None = None         # Which input field caused the error (for 422)
    suggested_value: str | None = None  # Optional hint for the agent

class ErrorResponse(BaseModel):
    """Envelope wrapping all error information."""
    error: ErrorDetail
    timestamp: str | None = None
    request_id: str | None = None   # Correlate with server logs
```

## Standard Error Codes by Status Code

| Status | When to Use | Error Code | detail.message Pattern |
|--------|-------------|------------|----------------------|
| 400 | Malformed request, invalid state transition | `BAD_REQUEST` | `"Cannot delete item 42: it has active orders [ORD-123, ORD-124]"` |
| 401 | Missing or invalid authentication | `UNAUTHORIZED` | `"Missing or invalid API token. Provide a valid token in the Authorization header."` |
| 403 | Authenticated but not allowed | `FORBIDDEN` | `"User 'john' lacks permission 'items:delete' on resource 'items/42'"` |
| 404 | Resource doesn't exist | `RESOURCE_NOT_FOUND` | `"Item with id=42 not found"` |
| 409 | Version conflict, duplicate resource, race condition | `CONFLICT` | `"User with username 'john' already exists"` or `"Item 42 has version 3, but you submitted version 2. Fetch the latest and retry."` |
| 422 | Validation failure (Pydantic or business rule) | `VALIDATION_ERROR` | `"Field 'email' must be a valid email address, got 'not-an-email'"` |
| 429 | Rate limited | `RATE_LIMITED` | `"Rate limit exceeded. Retry after 30 seconds. See Retry-After header."` |
| 500 | Unexpected server error | `INTERNAL_ERROR` | `"An unexpected error occurred. Request ID: req_abc123 — include this when reporting."` |

## HTTPException Patterns

### 400 — Bad Request

```python
from fastapi import HTTPException, status

# Client made a mistake in the request semantics
raise HTTPException(
    status_code=status.HTTP_400_BAD_REQUEST,
    detail={
        "code": "BAD_REQUEST",
        "message": "Cannot delete item 42: it has 3 active orders [ORD-101, ORD-102, ORD-103]. Cancel orders first.",
    },
)
```

### 401 — Unauthorized

```python
raise HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail={
        "code": "UNAUTHORIZED",
        "message": "Missing or invalid API token. Provide a valid token in the Authorization header.",
    },
    headers={"WWW-Authenticate": "Bearer"},
)
```

### 403 — Forbidden

```python
raise HTTPException(
    status_code=status.HTTP_403_FORBIDDEN,
    detail={
        "code": "FORBIDDEN",
        "message": "User 'john' lacks permission 'items:delete' on resource 'items/42'. Required role: admin.",
    },
)
```

### 404 — Not Found

```python
raise HTTPException(
    status_code=status.HTTP_404_NOT_FOUND,
    detail={
        "code": "RESOURCE_NOT_FOUND",
        "message": f"Item with id={item_id} not found",
    },
)
```

### 409 — Conflict

**Version conflict (optimistic concurrency):**

```python
raise HTTPException(
    status_code=status.HTTP_409_CONFLICT,
    detail={
        "code": "CONFLICT",
        "message": f"Item {item_id} has version {db_item.version}, but you submitted version {client_version}. "
                    "Fetch the current state and retry with the latest version.",
    },
)
```

**Duplicate resource (unique constraint violation — e.g. duplicate username/email):**

```python
raise HTTPException(
    status_code=status.HTTP_409_CONFLICT,
    detail={
        "code": "CONFLICT",
        "message": f"User with username '{user.username}' already exists",
    },
)
```

Always check duplicates with an explicit query before inserting, rather than relying on catching a database integrity error. This gives you control over the error message and avoids leaking database internals.

### 422 — Validation Error

```python
# Pydantic handles field-level validation automatically, producing:
# {
#   "detail": [
#     {
#       "type": "string_type",
#       "loc": ["body", "email"],
#       "msg": "Input should be a valid string",
#       "input": null
#     }
#   ]
# }

# For business-rule validation, raise explicitly:
raise HTTPException(
    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
    detail={
        "code": "VALIDATION_ERROR",
        "message": "Field 'email' must be a valid email address, got 'not-an-email'",
        "field": "email",
        "suggested_value": "user@example.com",
    },
)
```

### 429 — Rate Limited

```python
raise HTTPException(
    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
    detail={
        "code": "RATE_LIMITED",
        "message": "Rate limit exceeded. 30 requests per minute allowed. Retry after 30 seconds.",
    },
    headers={"Retry-After": "30"},
)
```

---

## Custom Exception Handlers

Register a global handler to normalize all unexpected errors into the structured format:

```python
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from datetime import datetime, timezone

app = FastAPI()

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    return JSONResponse(
        status_code=500,
        content={
            "error": {
                "code": "INTERNAL_ERROR",
                "message": "An unexpected error occurred. If this persists, contact support with the request ID.",
            },
            "timestamp": datetime.now(timezone.utc).isoformat(),
        },
    )
```

## Validation Error Override

Override FastAPI's default 422 response to match your structured envelope:

```python
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    errors = []
    for err in exc.errors():
        field_path = " -> ".join(str(loc) for loc in err["loc"])
        errors.append({
            "code": "VALIDATION_ERROR",
            "message": f"Field '{field_path}': {err['msg']}. Got: {err.get('input')!r}",
            "field": field_path,
        })
    return JSONResponse(
        status_code=422,
        content={"error": errors[0] if len(errors) == 1 else errors},
    )
```

---

## Testing Error Responses

Every error test should verify the structured body, not just the status code:

```python
def test_get_nonexistent_item_returns_structured_error(client: TestClient):
    response = client.get("/items/99999")
    assert response.status_code == 404
    body = response.json()
    assert body["error"]["code"] == "RESOURCE_NOT_FOUND"
    assert "99999" in body["error"]["message"]

def test_create_item_without_required_field(client: TestClient):
    response = client.post("/items/", json={})  # missing required fields
    assert response.status_code == 422
    body = response.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert "name" in body["error"]["message"]

def test_unauthorized_request_returns_structured_error(client: TestClient):
    response = client.get("/items/", headers={})  # no auth header
    assert response.status_code == 401
    body = response.json()
    assert body["error"]["code"] == "UNAUTHORIZED"
```

---

## Detail Message Guidelines for Agent-Friendly APIs

| Rule | Bad | Good |
|------|-----|------|
| Include the specific identifier | `"Item not found"` | `"Item with id=42 not found"` |
| Explain why it failed | `"Invalid request"` | `"Cannot delete item 42: it has 3 active orders"` |
| Tell the agent what to do next | `"Conflict"` | `"Item 42 has version 3, submitted version 2. Fetch latest and retry."` |
| Include the offending value | `"Invalid email"` | `"Field 'email': Input should be a valid email, got 'not-an-email'"` |
| Reference related resources | `"Cannot delete"` | `"Cannot delete item 42: it has active orders [ORD-101, ORD-102]"` |
