# OAuth2 / JWT Authentication with SQLModel

## Install

```bash
uv add sqlmodel "pwdlib[argon2]" python-jose[cryptography]
```

## Complete JWT Auth Example with User Registration

This example uses **separate models** for the database, request input, and response output, plus **duplicate email/username checking** on registration.

```python
from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from jose import jwt, JWTError
from pwdlib import PasswordHash
from pydantic import BaseModel, EmailStr
from sqlmodel import Field, Session, SQLModel, create_engine, select

# --- Config ---
SECRET_KEY = "09d25e094faa6ca2556c818166b7a9563b93f7099f6f0f4caa6cf63b88e8d3e7"
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 30

# --- Database setup ---
sqlite_url = "sqlite:///./app.db"
engine = create_engine(sqlite_url, connect_args={"check_same_thread": False})

def get_session():
    with Session(engine) as session:
        yield session

SessionDep = Annotated[Session, Depends(get_session)]

# --- Models: DB table ---
class User(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    username: str = Field(unique=True, index=True)
    email: str = Field(unique=True, index=True)
    full_name: str | None = None
    disabled: bool = False
    hashed_password: str

# --- Models: Pydantic schemas (not DB tables) ---
class UserCreate(BaseModel):
    """Request body for user registration."""
    username: str
    email: str
    password: str
    full_name: str | None = None

class UserPublic(BaseModel):
    """Response body — never exposes hashed_password."""
    id: int
    username: str
    email: str
    full_name: str | None = None
    disabled: bool

class Token(BaseModel):
    access_token: str
    token_type: str

# --- Password hashing ---
password_hash = PasswordHash.recommended()

def verify_password(plain_password: str, hashed_password: str) -> bool:
    return password_hash.verify(plain_password, hashed_password)

def get_password_hash(password: str) -> str:
    return password_hash.hash(password)

# --- Token creation ---
def create_access_token(data: dict, expires_delta: timedelta | None = None) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + (expires_delta or timedelta(minutes=15))
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

# --- Auth flow dependencies ---
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="token")

def get_current_user(
    token: Annotated[str, Depends(oauth2_scheme)],
    session: SessionDep,
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail={
            "code": "UNAUTHORIZED",
            "message": "Could not validate credentials",
        },
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username: str | None = payload.get("sub")
        if username is None:
            raise credentials_exception
    except JWTError:
        raise credentials_exception

    user = session.exec(select(User).where(User.username == username)).first()
    if user is None:
        raise credentials_exception
    return user

def get_current_active_user(
    current_user: Annotated[User, Depends(get_current_user)],
) -> User:
    if current_user.disabled:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "BAD_REQUEST",
                "message": "Inactive user",
            },
        )
    return current_user

# --- App & routes ---
app = FastAPI()

@app.on_event("startup")
def on_startup():
    SQLModel.metadata.create_all(engine)

@app.post("/users/", response_model=UserPublic, status_code=status.HTTP_201_CREATED)
def register_user(user: UserCreate, session: SessionDep) -> UserPublic:
    """Register a new user. Checks for duplicate username/email."""
    existing = session.exec(
        select(User).where(
            (User.username == user.username) | (User.email == user.email)
        )
    ).first()
    if existing:
        if existing.username == user.username:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "CONFLICT",
                    "message": f"User with username '{user.username}' already exists",
                },
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "CONFLICT",
                "message": f"User with email '{user.email}' already exists",
            },
        )

    db_user = User(
        username=user.username,
        email=user.email,
        full_name=user.full_name,
        hashed_password=get_password_hash(user.password),
    )
    session.add(db_user)
    session.commit()
    session.refresh(db_user)
    return db_user

@app.post("/token", response_model=Token)
def login(
    form_data: Annotated[OAuth2PasswordRequestForm, Depends()],
    session: SessionDep,
) -> Token:
    """Login with username and password, receive JWT."""
    user = session.exec(select(User).where(User.username == form_data.username)).first()
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "code": "UNAUTHORIZED",
                "message": "Incorrect username or password",
            },
            headers={"WWW-Authenticate": "Bearer"},
        )
    access_token = create_access_token(
        data={"sub": user.username},
        expires_delta=timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
    )
    return Token(access_token=access_token, token_type="bearer")

@app.get("/users/me/", response_model=UserPublic)
def read_users_me(
    current_user: Annotated[User, Depends(get_current_active_user)],
) -> UserPublic:
    """Get the currently authenticated user's profile."""
    return current_user
```

### Key Security Points

- **Timing attack protection**: Constant-time comparison via `pwdlib` Argon2 handles this automatically
- **Secret key**: Generate via `openssl rand -hex 32`, never hardcode in production
- **Password hashing**: Always use `PasswordHash.recommended()` (Argon2) from pwdlib. Never store plaintext passwords.
- **JWT `sub`**: The "subject" claim should be a unique identifier (user ID or username)
- **Duplicate check**: Always query for existing username/email before creating a user; raise 409 Conflict with a clear message
- **Model separation**: `User` (SQLModel DB table), `UserCreate` (request body), `UserPublic` (response) — never expose `hashed_password` in responses

### OAuth2 Scopes (Advanced)

```python
from fastapi.security import OAuth2PasswordBearer, SecurityScopes

oauth2_scheme = OAuth2PasswordBearer(
    tokenUrl="token",
    scopes={"me": "Read your data", "items": "Read items"},
)

async def get_current_user(
    security_scopes: SecurityScopes,
    token: Annotated[str, Depends(oauth2_scheme)],
):
    # Validate scopes from token payload
    ...
```

### API Key via Header

```python
from fastapi import Header, HTTPException

async def verify_api_key(x_api_key: str = Header()):
    if x_api_key != "expected-key":
        raise HTTPException(status_code=403, detail="Invalid API key")
```

### HTTP Basic Auth

```python
from fastapi.security import HTTPBasic, HTTPBasicCredentials
import secrets

security = HTTPBasic()

@app.get("/users/me")
def read_current_user(credentials: Annotated[HTTPBasicCredentials, Depends(security)]):
    if not secrets.compare_digest(credentials.username, "admin") or \
       not secrets.compare_digest(credentials.password, "secret"):
        raise HTTPException(status_code=401, detail="Unauthorized")
    return {"username": credentials.username}
```
