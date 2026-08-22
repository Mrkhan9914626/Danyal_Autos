# OpenAI Agents SDK Integration

Build agentic FastAPI applications using the OpenAI Agents SDK (Python).

## Installation

```bash
uv add agents  # OpenAI Agents SDK
```

The `agents` package provides the Agent framework, function tools, and streaming capabilities.

---

## Core Concepts

### 1. Function Tools

Convert regular Python functions into agent-callable tools using the `@function_tool` decorator.

```python
from agents import function_tool

@function_tool
def get_weather(city: str) -> str:
    """Returns weather info for the specified city."""
    return f"The weather in {city} is sunny"

@function_tool
def calculate_sum(a: int, b: int) -> int:
    """Adds two numbers together."""
    return a + b
```

**Requirements:**
- Function must have type hints for all parameters
- Function must have a docstring (used by the agent to understand what the tool does)
- Return type should be serializable (str, int, dict, list, etc.)

### 2. Creating Agents

```python
from agents import Agent

agent = Agent(
    name="Weather Assistant",
    instructions="You are a helpful weather assistant. Always use the get_weather tool to fetch current weather.",
    model="gpt-4o",  # or "gpt-4o-mini", "o1", "o1-mini"
    tools=[get_weather, calculate_sum],
)
```

**Parameters:**
- `name`: Agent identifier
- `instructions`: System prompt defining agent behavior
- `model`: OpenAI model to use
- `tools`: List of `@function_tool` decorated functions

### 3. Running Agents (Streaming)

```python
from agents import Runner
import asyncio

async def run_agent():
    result = Runner.run_streamed(
        agent,
        input="What's the weather in San Francisco?",
    )
    
    async for event in result.stream_events():
        if event.type == "run_item_stream_event":
            print(f"Event: {event.item}")
    
    print(f"Final output: {result.final_output}")

asyncio.run(run_agent())
```

---

## Event Types

When streaming agent responses, you'll receive different event types:

| Event Type | Description | When to Use |
|------------|-------------|-------------|
| `raw_response_event` | Raw model response chunks | Get text deltas for streaming UI |
| `run_item_stream_event` | Structured run items (tool calls, outputs, messages) | Track agent actions and outputs |
| `agent_updated_stream_event` | Agent state changed | Handle agent handoffs or updates |

### Event Items

Within `run_item_stream_event`, check `event.item.type`:

| Item Type | Description | Access |
|-----------|-------------|--------|
| `tool_call_item` | Agent called a tool | `event.item` |
| `tool_call_output_item` | Tool execution result | `event.item.output` |
| `message_output_item` | Agent text response | `ItemHelpers.text_message_output(event.item)` |

---

## FastAPI Integration Patterns

### Pattern 1: Basic Agent Endpoint

```python
from fastapi import FastAPI
from pydantic import BaseModel
from agents import Agent, Runner, function_tool

app = FastAPI()

@function_tool
def get_user_data(user_id: int) -> dict:
    """Fetches user data from database."""
    # Your database logic here
    return {"id": user_id, "name": "John Doe"}

agent = Agent(
    name="UserAgent",
    instructions="You help users query user data. Always use get_user_data tool.",
    model="gpt-4o-mini",
    tools=[get_user_data],
)

class QueryRequest(BaseModel):
    prompt: str

class QueryResponse(BaseModel):
    result: str

@app.post("/query", response_model=QueryResponse)
async def query_agent(request: QueryRequest):
    result = Runner.run_streamed(agent, input=request.prompt)
    
    # Consume all events
    async for event in result.stream_events():
        pass  # Process events if needed
    
    return QueryResponse(result=result.final_output)
```

### Pattern 2: Streaming Agent Response (SSE)

```python
from fastapi import FastAPI, Request
from sse_starlette.sse import EventSourceResponse
from agents import Agent, Runner, function_tool
import asyncio
import json

app = FastAPI()

@function_tool
def search_docs(query: str) -> str:
    """Searches documentation."""
    return f"Found docs for: {query}"

agent = Agent(
    name="DocAgent",
    instructions="You are a documentation assistant.",
    model="gpt-4o",
    tools=[search_docs],
)

@app.post("/stream")
async def stream_agent(request: Request):
    data = await request.json()
    prompt = data.get("prompt", "")
    
    async def event_generator():
        result = Runner.run_streamed(agent, input=prompt)
        
        try:
            async for event in result.stream_events():
                # Check for client disconnect
                if await request.is_disconnected():
                    break
                
                # Send different event types
                if event.type == "run_item_stream_event":
                    if event.item.type == "message_output_item":
                        yield {
                            "event": "message",
                            "data": json.dumps({
                                "text": event.item.content,
                            }),
                        }
                    elif event.item.type == "tool_call_item":
                        yield {
                            "event": "tool_call",
                            "data": json.dumps({
                                "tool": event.item.name,
                            }),
                        }
                
                # Small delay to prevent overwhelming client
                await asyncio.sleep(0.01)
            
            # Send final completion event
            yield {
                "event": "done",
                "data": json.dumps({"final": result.final_output}),
            }
        
        except Exception as e:
            yield {
                "event": "error",
                "data": json.dumps({"error": str(e)}),
            }
    
    return EventSourceResponse(event_generator())
```

### Pattern 3: Converting API Endpoints to Agent Tools

Convert your existing FastAPI endpoints into agent-callable tools:

```python
from fastapi import FastAPI, Depends
from sqlmodel import Session, select
from agents import Agent, Runner, function_tool
from typing import List

app = FastAPI()

# Your existing database models and dependencies
from models import User
from dependencies import get_session

# Existing API endpoint
@app.get("/users/{user_id}")
def get_user_endpoint(user_id: int, session: Session = Depends(get_session)):
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return user

# Convert to agent tool
@function_tool
def get_user_for_agent(user_id: int) -> dict:
    """Fetches user by ID. Returns user data or error message."""
    from dependencies import SessionLocal  # Use session factory directly
    
    with SessionLocal() as session:
        user = session.get(User, user_id)
        if not user:
            return {"error": f"User with id={user_id} not found"}
        return {
            "id": user.id,
            "username": user.username,
            "email": user.email,
        }

# Create agent with converted tools
user_agent = Agent(
    name="UserAgent",
    instructions="You help manage users. Use get_user_for_agent to fetch user data.",
    model="gpt-4o-mini",
    tools=[get_user_for_agent],
)

@app.post("/agent/users")
async def agent_user_query(prompt: str):
    result = Runner.run_streamed(user_agent, input=prompt)
    async for event in result.stream_events():
        pass
    return {"result": result.final_output}
```

**Key Pattern:**
- API endpoints handle HTTP concerns (request/response, status codes, auth)
- Agent tools handle pure logic and return structured data
- Tools should return error messages in the response (not raise exceptions)
- Use session factories directly in tools (not dependency injection)

### Pattern 4: Agent with Database Access

```python
from agents import Agent, function_tool
from sqlmodel import Session, select
from dependencies import SessionLocal
from models import Task

@function_tool
def create_task(title: str, description: str) -> dict:
    """Creates a new task in the database."""
    with SessionLocal() as session:
        task = Task(title=title, description=description)
        session.add(task)
        session.commit()
        session.refresh(task)
        return {
            "id": task.id,
            "title": task.title,
            "description": task.description,
            "status": task.status,
        }

@function_tool
def list_tasks(status: str = "pending") -> list[dict]:
    """Lists all tasks with the given status."""
    with SessionLocal() as session:
        tasks = session.exec(
            select(Task).where(Task.status == status)
        ).all()
        return [
            {"id": t.id, "title": t.title, "status": t.status}
            for t in tasks
        ]

@function_tool
def update_task_status(task_id: int, status: str) -> dict:
    """Updates a task's status."""
    with SessionLocal() as session:
        task = session.get(Task, task_id)
        if not task:
            return {"error": f"Task {task_id} not found"}
        
        task.status = status
        session.add(task)
        session.commit()
        session.refresh(task)
        return {"id": task.id, "status": task.status}

# Create task management agent
task_agent = Agent(
    name="TaskAgent",
    instructions=(
        "You are a task management assistant. "
        "You can create tasks, list tasks by status, and update task status. "
        "Always confirm actions with the user before executing."
    ),
    model="gpt-4o",
    tools=[create_task, list_tasks, update_task_status],
)
```

---

## Best Practices

### Tool Design

1. **Clear docstrings**: Agents rely on docstrings to understand tools
   ```python
   @function_tool
   def get_weather(city: str, units: str = "celsius") -> str:
       """
       Returns current weather for a city.
       
       Args:
           city: Name of the city (e.g., "San Francisco")
           units: Temperature units - "celsius" or "fahrenheit"
       """
   ```

2. **Type hints**: Always use type hints for parameters and return values

3. **Error handling**: Return error messages, don't raise exceptions
   ```python
   @function_tool
   def divide(a: float, b: float) -> dict:
       """Divides two numbers."""
       if b == 0:
           return {"error": "Cannot divide by zero"}
       return {"result": a / b}
   ```

4. **Serializable returns**: Return JSON-serializable types (str, int, dict, list)

### Database Access in Tools

1. **Use session factories**: Create sessions inside tools
   ```python
   @function_tool
   def get_user(user_id: int) -> dict:
       """Fetches user data."""
       with SessionLocal() as session:  # Create session in tool
           user = session.get(User, user_id)
           return {"id": user.id, "name": user.username}
   ```

2. **Don't use Depends()**: Tools can't use FastAPI dependency injection

3. **Handle not found**: Return error dict instead of None
   ```python
   if not user:
       return {"error": f"User {user_id} not found"}
   ```

### Streaming Best Practices

1. **Check disconnects**: Always check `await request.is_disconnected()`

2. **Use async generators**: Tools and event loops must be async

3. **Event filtering**: Filter events in the generator, not the client

4. **Error events**: Send structured error events on exceptions

---

## Testing Agent Endpoints

### Testing Non-Streaming Endpoints

```python
from fastapi.testclient import TestClient

def test_agent_query(client: TestClient):
    response = client.post(
        "/query",
        json={"prompt": "What's the weather in Paris?"}
    )
    assert response.status_code == 200
    data = response.json()
    assert "result" in data
    assert "Paris" in data["result"]
```

### Testing Streaming Endpoints

```python
import pytest
from fastapi.testclient import TestClient

def test_agent_stream(client: TestClient):
    with client.stream("POST", "/stream", json={"prompt": "Hello"}) as response:
        assert response.status_code == 200
        assert response.headers["content-type"] == "text/event-stream; charset=utf-8"
        
        events = []
        for line in response.iter_lines():
            if line.startswith("event:"):
                events.append(line)
        
        assert len(events) > 0
```

### Testing Tools Directly

```python
import pytest
from agents import function_tool

@function_tool
def add_numbers(a: int, b: int) -> int:
    """Adds two numbers."""
    return a + b

def test_tool_directly():
    # Tools are regular Python functions
    result = add_numbers(2, 3)
    assert result == 5
```

---

## Common Patterns

### Pattern: Tool with Authentication

```python
from fastapi import Header, HTTPException
from agents import function_tool

def verify_api_key(api_key: str) -> bool:
    """Verify API key against database."""
    # Your verification logic
    return api_key == "valid-key"

@function_tool
def protected_action(api_key: str, data: str) -> dict:
    """
    Performs a protected action. Requires valid API key.
    
    Args:
        api_key: User's API key for authentication
        data: Data to process
    """
    if not verify_api_key(api_key):
        return {"error": "Invalid API key"}
    
    # Perform action
    return {"result": f"Processed: {data}"}
```

### Pattern: Tool Chaining

```python
@function_tool
def fetch_user_id(email: str) -> dict:
    """Gets user ID from email."""
    # Database query
    return {"user_id": 123}

@function_tool
def fetch_user_orders(user_id: int) -> list[dict]:
    """Gets all orders for a user."""
    # Database query
    return [{"order_id": 1, "total": 99.99}]

# Agent will chain these tools automatically:
# User: "Get orders for user john@example.com"
# Agent: calls fetch_user_id("john@example.com") → gets user_id: 123
# Agent: calls fetch_user_orders(123) → returns orders
```

---

## Official Documentation

- **OpenAI Agents SDK**: https://github.com/openai/openai-agents-python
- **OpenAI API Docs**: https://platform.openai.com/docs
- **Function Calling Guide**: https://platform.openai.com/docs/guides/function-calling
