# Testing FastAPI with pytest

## Setup

Install (already covered if you installed `fastapi[standard]`):

```bash
uv add pytest httpx
```

Run tests:

```bash
pytest                          # all test files
pytest test_main.py -v          # specific file, verbose
pytest -k "search"              # run tests matching name
pytest --cov                    # with coverage (install pytest-cov)
```

## Fixtures & conftest.py

A **fixture** is reusable setup code that tests can request by parameter name. Pytest runs it and injects the result.

Put shared fixtures in `conftest.py` — pytest discovers them automatically in all test files under that directory.

```python
# conftest.py
import pytest
from fastapi.testclient import TestClient

from main import app


@pytest.fixture
def client():
    """Creates a TestClient per test for isolation."""
    return TestClient(app)
```

```python
# test_items.py — no import needed, pytest wires it up
def test_list_items(client):
    response = client.get("/items/")
    assert response.status_code == 200
```

### Fixture scopes

Control how often a fixture is created:

| Scope    | Created      | Use case                        |
|----------|--------------|---------------------------------|
| function | each test    | default, full isolation         |
| class    | per test class| shared class-level state      |
| module   | per file     | expensive setup, read-only data |
| session  | once per run | DB engine, global config        |

```python
@pytest.fixture(scope="session")
def db_engine():
    engine = create_engine("sqlite:///test.db")
    SQLModel.metadata.create_all(engine)
    yield engine
    SQLModel.metadata.drop_all(engine)  # cleanup after all tests
```

### Yield fixtures (setup + teardown)

Use `yield` to run cleanup after the test. Everything before `yield` is setup, everything after is teardown.

```python
@pytest.fixture
def db_session(db_engine):
    connection = db_engine.connect()
    transaction = connection.begin()
    session = Session(bind=connection)
    yield session
    session.close()
    transaction.rollback()  # clean up after each test
```

```python
@pytest.fixture
def test_user(client):
    # setup: create a user for testing
    response = client.post("/users/", json={"name": "Test"})
    user = response.json()
    yield user
    # teardown: clean up after test
    client.delete(f"/users/{user['id']}")
```

### Built-in fixtures in this project

This project's `conftest.py` provides:

- **`client`** (function-scoped) — a fresh `TestClient` per test

## Test structure & naming

### File & function naming

```
test_<endpoint_or_feature>.py
├── def test_<scenario>_<expected>()    # flat style
└── class Test<Endpoint>:               # grouped style
    └── def test_<scenario>()           # cleaner test runner output
```

### Grouping with classes

```python
class TestCreateItem:
    def test_with_valid_data(self, client):
        ...

    def test_without_required_field(self, client):
        ...

class TestDeleteItem:
    def test_existing_item(self, client):
        ...

    def test_nonexistent_item(self, client):
        ...
```

Groups-related tests visually and in CLI output. Not required — flat functions work fine for small files.

### parametrize

Test the same logic with different inputs without repeating yourself:

```python
import pytest

@pytest.mark.parametrize("item_id,expected_status", [
    (1, 200),
    (999, 404),
    (-1, 422),
])
def test_get_item_variants(client, item_id, expected_status):
    response = client.get(f"/items/{item_id}")
    assert response.status_code == expected_status
```

Multiple params generate all combinations:

```python
@pytest.mark.parametrize("q", [None, "", "hello"])
@pytest.mark.parametrize("limit", [1, 10, 100])
def test_search_combinations(client, q, limit):
    params = {}
    if q is not None:
        params["q"] = q
    params["limit"] = limit
    response = client.get("/search", params=params)
    assert response.status_code == 200
```

### Status code constants

Use `starlette.status` constants instead of raw integers:

```python
from starlette import status

assert response.status_code == status.HTTP_200_OK
assert response.status_code == status.HTTP_404_NOT_FOUND
assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
```

Common ones:

| Code | Constant                          |
|------|-----------------------------------|
| 200  | `HTTP_200_OK`                     |
| 201  | `HTTP_201_CREATED`                |
| 204  | `HTTP_204_NO_CONTENT`             |
| 400  | `HTTP_400_BAD_REQUEST`            |
| 401  | `HTTP_401_UNAUTHORIZED`           |
| 403  | `HTTP_403_FORBIDDEN`              |
| 404  | `HTTP_404_NOT_FOUND`              |
| 409  | `HTTP_409_CONFLICT`               |
| 422  | `HTTP_422_UNPROCESSABLE_CONTENT`  |

## Request patterns

```python
# GET with query params
client.get("/search", params={"q": "hello", "limit": 5})

# POST with JSON body
client.post("/items/", json={"name": "Foo", "price": 10.5})

# PUT/PATCH with partial body
client.patch("/items/1", json={"name": "Updated"})

# DELETE
client.delete("/items/1")

# With headers
client.get("/items/", headers={"X-Token": "secret"})
```

## Mocking & overriding dependencies

### Override FastAPI dependencies for tests

```python
from main import app

async def override_dependency():
    return {"user_id": 1, "role": "admin"}

app.dependency_overrides[get_current_user] = override_dependency
```

### Mock external HTTP calls

```python
from unittest.mock import patch

@patch("services.payments.charge_card")
def test_checkout(mock_charge, client):
    mock_charge.return_value = {"status": "success"}
    response = client.post("/checkout/", json={"amount": 100})
    assert response.status_code == 200
```

## TDD: Red-Green-Refactor cycle

TDD stands for **Test-Driven Development** — you write tests *before* the implementation code.

### The cycle

```
┌─────────────────────────────────────────────┐
│                   RED                        │
│  1. Write a failing test                     │
│  2. Run it → fails (test describes desired   │
│     behavior, but code doesn't exist yet)    │
└──────────────────┬──────────────────────────┘
                   │
                   ▼
┌─────────────────────────────────────────────┐
│                   GREEN                      │
│  3. Write the MINIMUM code to make it pass   │
│  4. Run it → passes                         │
└──────────────────┬──────────────────────────┘
                   │
                   ▼
┌─────────────────────────────────────────────┐
│                 REFACTOR                     │
│  5. Clean up code (both test & impl)         │
│  6. Tests still pass → safe to refactor     │
│  7. Go back to step 1 for next feature      │
└─────────────────────────────────────────────┘
```

### Concrete example

**Step 1 — RED**: Write a test before the endpoint exists.

```python
# test_items.py
def test_create_item(client):
    response = client.post("/items/", json={"name": "Table", "price": 150.0})
    assert response.status_code == 201
    data = response.json()
    assert data["name"] == "Table"
    assert data["price"] == 150.0
    assert "id" in data
```

Run it: `pytest test_items.py`. Fails with 404 since no route exists. This is the **red** phase.

**Step 2 — GREEN**: Write just enough code to pass.

```python
# main.py
from fastapi import FastAPI, status

app = FastAPI()
items_db = {}

@app.post("/items/", status_code=status.HTTP_201_CREATED)
def create_item(item: dict):  # minimal — will refactor later
    item_id = len(items_db) + 1
    items_db[item_id] = item
    return {"id": item_id, **item}
```

Run tests → passes. This is the **green** phase.

**Step 3 — REFACTOR**: Now improve the code safely.

```python
from pydantic import BaseModel

class Item(BaseModel):
    name: str
    price: float

@app.post("/items/", status_code=status.HTTP_201_CREATED)
def create_item(item: Item):
    item_id = len(items_db) + 1
    items_db[item_id] = item.model_dump()
    return {"id": item_id, **item.model_dump()}
```

Run tests again → still pass. You've refactored safely.

### Why TDD?

- **Confidence**: Tests prove your code works
- **Design pressure**: Writing tests first forces clean interfaces
- **Regression safety**: Refactor without fear of breaking things
- **Documentation**: Tests describe how the API should behave
- **Less debugging**: Catch failures immediately, not after hours of detective work

### TDD checklist

- [ ] Start with a test that describes the desired behavior
- [ ] Run it — confirm it fails (red)
- [ ] Write the simplest code that makes it pass (green)
- [ ] Run all tests — confirm they pass
- [ ] Refactor while tests keep passing
- [ ] Repeat for the next behavior
