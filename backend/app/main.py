from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

from .db import get_session, init_db
from .importer import import_files, iter_xls
from .routes import outreach, patients, queue, stats, templates


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="Ильфа CRM", version="0.2.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"],
                   allow_methods=["*"], allow_headers=["*"])
for module in (patients, stats, queue, templates, outreach):
    app.include_router(module.router)


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/import")
async def upload(files: list[UploadFile], session: Session = Depends(get_session)):
    """Принимает .xls-карточки визитов и/или zip-архивы с ними."""
    payload = []
    for f in files:
        payload.extend(iter_xls(f.filename or "", await f.read()))
    if not payload:
        raise HTTPException(400, "Не найдено ни одного .xls-файла")
    return import_files(session, payload).__dict__
