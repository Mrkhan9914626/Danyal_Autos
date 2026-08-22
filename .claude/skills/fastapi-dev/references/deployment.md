# Deployment

## Production Server

```bash
# Uvicorn directly (no auto-reload)
fastapi run

# Or with explicit workers:
fastapi run --workers 4

# Or via uvicorn directly:
uvicorn main:app --host 0.0.0.0 --port 80 --workers 4
```

## Docker

```dockerfile
FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:latest /uv /bin/uv

WORKDIR /app

COPY pyproject.toml .
RUN uv sync --frozen

COPY . .

EXPOSE 80

CMD ["fastapi", "run", "--port", "80"]
```

```dockerfile
# With uvicorn workers explicitly:
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "80", "--workers", "4"]
```

## Docker Compose

```yaml
# docker-compose.yml
services:
  api:
    build: .
    ports:
      - "80:80"
    environment:
      - DATABASE_URL=postgresql+asyncpg://user:pass@db:5432/app
    depends_on:
      - db

  db:
    image: postgres:16
    environment:
      POSTGRES_USER: user
      POSTGRES_PASSWORD: pass
      POSTGRES_DB: app
    volumes:
      - postgres_data:/var/lib/postgresql/data

volumes:
  postgres_data:
```

## pyproject.toml

```toml
[project]
name = "my-app"
version = "0.1.0"
dependencies = [
    "fastapi[standard]>=0.115.0",
    "sqlmodel>=0.0.22",
]

[tool.fastapi]
entrypoint = "app.main:app"
```

The `entrypoint` is used by `fastapi run/dev` to find your app. Equivalent to `from app.main import app`.

## Environment Management

```python
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    app_name: str = "My API"
    database_url: str
    secret_key: str
    debug: bool = False

    model_config = {"env_file": ".env", "env_file_encoding": "utf-8"}

settings = Settings()
```

Install `pydantic-settings`. The `.env` file is automatically loaded.

## Deployment Checklist

- [ ] Use `fastapi run` or `uvicorn` with multiple workers
- [ ] Set `SECRET_KEY` via environment variable (not hardcoded)
- [ ] Use a production database (PostgreSQL, not SQLite)
- [ ] Add CORS middleware if serving frontend from different domain
- [ ] Use HTTPS (via reverse proxy like nginx or cloud provider)
- [ ] Set up proper logging
- [ ] Add health check endpoint (`GET /health`)
- [ ] Pin dependencies with `uv lock` (generates `uv.lock`)
- [ ] Run database migrations on deploy (separate from app start)
- [ ] Set `PYTHONPATH` correctly for module imports
