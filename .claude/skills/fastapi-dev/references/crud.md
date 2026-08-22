# Common CRUD Patterns

## Full CRUD with SQLModel

```python
from typing import Annotated
from fastapi import Depends, FastAPI, HTTPException, Query, status
from sqlmodel import Field, Session, SQLModel, create_engine, select

class ItemBase(SQLModel):
    title: str
    description: str | None = None

class Item(ItemBase, table=True):
    id: int | None = Field(default=None, primary_key=True)
    owner_id: int = Field(foreign_key="user.id")

class ItemPublic(ItemBase):
    id: int
    owner_id: int

class ItemCreate(ItemBase):
    pass

class ItemUpdate(SQLModel):
    title: str | None = None
    description: str | None = None

# --- Session dependency ---
engine = create_engine("sqlite:///./database.db")
SessionDep = Annotated[Session, Depends(lambda: Session(engine))]

app = FastAPI()

@app.post("/items/", response_model=ItemPublic, status_code=status.HTTP_201_CREATED)
def create_item(item: ItemCreate, session: SessionDep) -> ItemPublic:
    db_item = Item.model_validate(item, update={"owner_id": 1})  # replace with real auth
    session.add(db_item)
    session.commit()
    session.refresh(db_item)
    return db_item

@app.get("/items/", response_model=list[ItemPublic])
def list_items(
    session: SessionDep,
    offset: int = 0,
    limit: Annotated[int, Query(le=100)] = 100,
) -> list[ItemPublic]:
    items = session.exec(select(Item).offset(offset).limit(limit)).all()
    return items

@app.get("/items/{item_id}", response_model=ItemPublic)
def get_item(item_id: int, session: SessionDep) -> ItemPublic:
    item = session.get(Item, item_id)
    if not item:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "RESOURCE_NOT_FOUND",
                "message": f"Item with id={item_id} not found",
            },
        )
    return item

@app.patch("/items/{item_id}", response_model=ItemPublic)
def update_item(item_id: int, item: ItemUpdate, session: SessionDep) -> ItemPublic:
    db_item = session.get(Item, item_id)
    if not db_item:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "RESOURCE_NOT_FOUND",
                "message": f"Item with id={item_id} not found",
            },
        )
    item_data = item.model_dump(exclude_unset=True)
    db_item.sqlmodel_update(item_data)
    session.add(db_item)
    session.commit()
    session.refresh(db_item)
    return db_item

@app.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_item(item_id: int, session: SessionDep):
    db_item = session.get(Item, item_id)
    if not db_item:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "RESOURCE_NOT_FOUND",
                "message": f"Item with id={item_id} not found",
            },
        )
    session.commit()
```

## Pagination Pattern

```python
from fastapi import Query

@app.get("/items/")
def list_items(
    session: SessionDep,
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=10, ge=1, le=100),
):
    offset = (page - 1) * per_page
    items = session.exec(select(Item).offset(offset).limit(per_page)).all()
    return items
```

## Filtering Pattern

```python
from sqlmodel import select

@app.get("/items/")
def list_items(
    session: SessionDep,
    title: str | None = None,
    min_price: float | None = None,
):
    query = select(Item)
    if title:
        query = query.where(Item.title.contains(title))
    if min_price:
        query = query.where(Item.price >= min_price)
    return session.exec(query).all()
```

## Optimistic Concurrency (version field)

```python
class Item(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    title: str
    version: int = Field(default=1)

    def bump_version(self):
        self.version += 1

@app.patch("/items/{item_id}")
def update_item(item_id: int, item: ItemUpdate, client_version: int, session: SessionDep):
    db_item = session.get(Item, item_id)
    if not db_item:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "RESOURCE_NOT_FOUND",
                "message": f"Item with id={item_id} not found",
            },
        )
    if db_item.version != client_version:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "CONFLICT",
                "message": (
                    f"Item {item_id} has version {db_item.version}, "
                    f"but you submitted version {client_version}. "
                    "Fetch the current state and retry with the latest version."
                ),
            },
        )
    item_data = item.model_dump(exclude_unset=True)
    db_item.sqlmodel_update(item_data)
    db_item.bump_version()
    session.add(db_item)
    session.commit()
    session.refresh(db_item)
    return db_item
```
