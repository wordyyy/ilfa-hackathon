from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import Depends, FastAPI, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

from . import messengers
from .auth import current_user, require_admin
from .comment_segmentation import enabled, process_pending
from .db import get_session, init_db
from .importer import import_files, iter_cards
from .routes import (
    analytics,
    doctors,
    economics,
    outreach,
    patients,
    queue,
    segments,
    staff,
    stats,
    tasks,
    templates,
    today,
)
from .routes import auth as auth_routes


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    workers = [asyncio.create_task(process_pending())] if enabled() else []
    workers += [asyncio.create_task(poll()) for poll in messengers.pollers()]
    try:
        yield
    finally:
        for worker in workers:
            worker.cancel()
        for worker in workers:
            with suppress(asyncio.CancelledError):
                await worker


app = FastAPI(title="Ильфа CRM", version="1.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"],
                   allow_methods=["*"], allow_headers=["*"])
app.include_router(auth_routes.router)
for module in (analytics, patients, stats, queue, segments, templates, outreach, tasks, economics, today, staff, doctors):
    app.include_router(module.router, dependencies=[Depends(current_user)])


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/import", dependencies=[Depends(require_admin)])
async def upload(files: list[UploadFile], session: Session = Depends(get_session)):
    """Принимает карточки визитов .xls / .xlsx и/или zip-архивы с ними."""
    payload = []
    for f in files:
        payload.extend(iter_cards(f.filename or "", await f.read()))
    if not payload:
        raise HTTPException(400, "Не найдено ни одной карточки визита: подходят .xls, .xlsx и zip-архивы с ними")
    return import_files(session, payload).__dict__
