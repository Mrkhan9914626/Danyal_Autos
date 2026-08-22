# Server-Sent Events (SSE) in FastAPI

Server-Sent Events enable real-time server-to-client streaming over HTTP. Use SSE for live updates, progress tracking, log streaming, or any scenario where the server needs to push data to clients continuously.

## When to Use SSE

| Use SSE | Don't Use SSE |
|---------|---------------|
| Server → Client unidirectional streaming | Bidirectional communication (use WebSockets) |
| Progress updates, notifications, live feeds | Client needs to send data during stream |
| Log tailing, monitoring dashboards | Binary data streaming |
| Real-time analytics, metrics | High-frequency data (>10 events/sec sustained) |

SSE works over standard HTTP, reconnects automatically, and has built-in event IDs for resumption.

---

## Installation

```bash
uv add sse-starlette
```

The `sse-starlette` package provides `EventSourceResponse` for FastAPI.

---

## Basic Pattern: Async Generator + EventSourceResponse

SSE endpoints use async generator functions that `yield` data, wrapped in `EventSourceResponse`.

```python
from fastapi import FastAPI
from sse_starlette.sse import EventSourceResponse
import asyncio

app = FastAPI()

async def event_generator():
    """Async generator that yields SSE events"""
    for i in range(10):
        # Yield data - will be formatted as SSE automatically
        yield {"data": f"Event {i}"}
        await asyncio.sleep(1)

@app.get("/events")
async def stream_events():
    return EventSourceResponse(event_generator())
```

**Pattern**: 
1. Define `async def` generator that yields dictionaries
2. Use `await asyncio.sleep()` for delays (never `time.sleep()`)
3. Wrap generator in `EventSourceResponse`
4. Return the response from the endpoint

---

## SSE Event Format

EventSourceResponse accepts dictionaries with these fields:

| Field | Purpose | Format |
|-------|---------|--------|
| `data` | Event payload (required) | String or JSON-serializable object |
| `event` | Event type name | String (default: "message") |
| `id` | Event ID for resumption | String or int |
| `retry` | Reconnect interval (ms) | Integer |

### Example with All Fields

```python
async def typed_events():
    yield {
        "event": "user_update",           # Event type
        "data": {"user": "alice", "status": "online"},  # Payload (auto-serialized to JSON)
        "id": 1,                           # Event ID
        "retry": 5000                      # Client reconnects after 5s on disconnect
    }
    
    yield {
        "event": "system_alert",
        "data": {"level": "warning", "message": "High CPU usage"},
        "id": 2
    }
```

**Client-side listening** (JavaScript):
```javascript
const eventSource = new EventSource('/events');

// Listen to specific event types
eventSource.addEventListener('user_update', (e) => {
    const data = JSON.parse(e.data);
    console.log('User update:', data);
});

eventSource.addEventListener('system_alert', (e) => {
    const data = JSON.parse(e.data);
    console.log('Alert:', data);
});

// Listen to all events (default "message" type)
eventSource.onmessage = (e) => {
    console.log('Message:', e.data);
};
```

---

## Error Handling

### Client Disconnects

Detect disconnects with `EventSourceResponse`'s `is_disconnected` check or handle `asyncio.CancelledError`.

```python
from fastapi import Request
from sse_starlette.sse import EventSourceResponse
import asyncio

async def safe_event_generator(request: Request):
    try:
        for i in range(1000):
            # Check if client disconnected
            if await request.is_disconnected():
                print(f"Client disconnected at event {i}")
                break
            
            yield {"data": f"Event {i}"}
            await asyncio.sleep(1)
    except asyncio.CancelledError:
        # Raised when client disconnects
        print("Stream cancelled by client")
        raise  # Re-raise to properly clean up

@app.get("/events")
async def stream_events(request: Request):
    return EventSourceResponse(safe_event_generator(request))
```

### Exception Handling in Generator

Wrap generator body in try/except to handle errors gracefully.

```python
async def resilient_generator():
    try:
        while True:
            # Simulate data fetching that might fail
            data = await fetch_data()  # Could raise exception
            yield {"data": data}
            await asyncio.sleep(1)
    except Exception as e:
        # Send error event before closing
        yield {
            "event": "error",
            "data": {"error": str(e), "code": "FETCH_FAILED"}
        }
        # Stream ends after this yield
```

**Important**: Exceptions in the generator close the stream. Send an error event before raising/returning.

---

## Common Patterns

### Progress Tracking

```python
async def job_progress(job_id: str):
    """Stream job progress updates"""
    job = await get_job(job_id)
    
    while job.status != "completed":
        yield {
            "event": "progress",
            "data": {
                "progress": job.progress_percent,
                "status": job.status,
                "message": job.current_step
            },
            "id": job.updated_at.timestamp()
        }
        await asyncio.sleep(2)
        job = await get_job(job_id)  # Refresh job state
    
    # Final completion event
    yield {
        "event": "complete",
        "data": {"result": job.result},
        "id": job.updated_at.timestamp()
    }

@app.get("/jobs/{job_id}/progress")
async def stream_job_progress(job_id: str):
    return EventSourceResponse(job_progress(job_id))
```

### Log Streaming

```python
async def stream_logs(request: Request, service: str):
    """Tail logs from a service"""
    log_file = f"/var/log/{service}.log"
    
    # Read existing logs
    with open(log_file) as f:
        for line in f:
            yield {"event": "log", "data": line.strip()}
    
    # Watch for new lines
    async for line in watch_file(log_file):
        if await request.is_disconnected():
            break
        yield {"event": "log", "data": line}

@app.get("/logs/{service}")
async def logs(service: str, request: Request):
    return EventSourceResponse(stream_logs(request, service))
```

### Keepalive (Prevent Timeout)

Send periodic keepalive events to prevent proxy/client timeouts.

```python
async def events_with_keepalive(request: Request):
    last_event_time = asyncio.get_event_loop().time()
    keepalive_interval = 15  # seconds
    
    while True:
        # Check for new data
        data = await get_next_event(timeout=keepalive_interval)
        
        if data:
            yield {"data": data}
            last_event_time = asyncio.get_event_loop().time()
        else:
            # No data - send keepalive comment
            # Comments (lines starting with ':') are ignored by clients
            yield {"comment": "keepalive"}
        
        if await request.is_disconnected():
            break
```

Note: `sse-starlette` supports `{"comment": "text"}` for keepalive comments.

---

## Testing SSE Endpoints

### Using httpx Client (AsyncIterator)

```python
import pytest
from httpx import AsyncClient
from main import app

@pytest.mark.asyncio
async def test_sse_stream():
    async with AsyncClient(app=app, base_url="http://test") as client:
        async with client.stream("GET", "/events") as response:
            assert response.status_code == 200
            assert response.headers["content-type"] == "text/event-stream"
            
            events = []
            async for line in response.aiter_lines():
                if line.startswith("data:"):
                    data = line[5:].strip()  # Remove "data:" prefix
                    events.append(data)
                    
                    if len(events) >= 3:  # Collect first 3 events
                        break
            
            assert len(events) == 3
            assert "Event 0" in events[0]
```

### Testing Event Types

```python
@pytest.mark.asyncio
async def test_typed_events():
    async with AsyncClient(app=app, base_url="http://test") as client:
        async with client.stream("GET", "/typed-events") as response:
            event_type = None
            event_data = None
            
            async for line in response.aiter_lines():
                if line.startswith("event:"):
                    event_type = line[6:].strip()
                elif line.startswith("data:"):
                    event_data = line[5:].strip()
                    
                if event_type and event_data:
                    # Verify first event
                    assert event_type == "user_update"
                    assert "alice" in event_data
                    break
```

### Testing Error Handling

```python
@pytest.mark.asyncio
async def test_generator_error():
    """Test that errors are sent as events before stream closes"""
    async with AsyncClient(app=app, base_url="http://test") as client:
        async with client.stream("GET", "/failing-stream") as response:
            error_event = None
            
            async for line in response.aiter_lines():
                if line.startswith("event:") and "error" in line:
                    # Next line should be error data
                    continue
                if line.startswith("data:") and error_event is None:
                    error_event = line[5:].strip()
                    break
            
            assert error_event is not None
            assert "error" in error_event.lower()
```

---

## Best Practices

### Use Request Dependency for Disconnect Detection

Always accept `Request` parameter to check `is_disconnected()`.

```python
async def generator(request: Request):
    while True:
        if await request.is_disconnected():
            break
        yield {"data": "..."}
```

### Set Appropriate Retry Interval

```python
yield {
    "data": {"status": "processing"},
    "retry": 3000  # Client reconnects after 3s if disconnected
}
```

### Clean Up Resources

Use `try/finally` to ensure cleanup even on disconnect.

```python
async def generator_with_cleanup(request: Request):
    connection = await db.connect()
    try:
        async for item in connection.stream():
            if await request.is_disconnected():
                break
            yield {"data": item}
    finally:
        await connection.close()
```

### Limit Stream Duration or Event Count

Prevent infinite streams that could exhaust resources.

```python
async def bounded_stream(max_events: int = 100):
    for i in range(max_events):
        yield {"data": f"Event {i}"}
        await asyncio.sleep(1)
    # Stream naturally ends after max_events
```

---

## Standards Enforcement

### Must Follow

- [ ] Use `async def` generators with `await` for delays (never `time.sleep()`)
- [ ] Wrap generators in `EventSourceResponse`
- [ ] Accept `Request` parameter and check `await request.is_disconnected()`
- [ ] Clean up resources in `finally` blocks
- [ ] Send error events before closing stream on errors
- [ ] Use `event` field for typed events (not just default "message")
- [ ] Include `id` field for resumable streams
- [ ] Set `retry` field for reconnection interval

### Must Avoid

- [ ] Using `def` (sync) generators — SSE requires `async def`
- [ ] Blocking calls (`time.sleep()`, sync I/O) in generators — use `await asyncio.sleep()` and async I/O
- [ ] Ignoring client disconnects — leads to resource leaks
- [ ] Raising exceptions without sending error event — client sees abrupt close
- [ ] Infinite streams without bounds — add limits or timeouts
- [ ] Missing `content-type: text/event-stream` — handled automatically by `EventSourceResponse`

---

## Official Resources

| Resource | URL |
|----------|-----|
| sse-starlette | https://github.com/sysid/sse-starlette |
| SSE Specification | https://html.spec.whatwg.org/multipage/server-sent-events.html |
| MDN SSE Guide | https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events |
| EventSource API | https://developer.mozilla.org/en-US/docs/Web/API/EventSource |
