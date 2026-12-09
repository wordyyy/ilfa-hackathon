from __future__ import annotations

import os
from datetime import date, datetime
from pathlib import Path

from sqlalchemy import (
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    create_engine,
    func,
    inspect,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, sessionmaker

DEFAULT_DB = Path(__file__).resolve().parents[2] / "data" / "ilfa.db"
DATABASE_URL = os.environ.get("ILFA_DATABASE_URL", f"sqlite:///{DEFAULT_DB}")

engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False}
                       if DATABASE_URL.startswith("sqlite") else {})
SessionLocal = sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


class Patient(Base):
    """Пациент. Импорт сопоставляет строки выгрузки по фамилии и имени."""
    __tablename__ = "patients"
    __table_args__ = (UniqueConstraint("last_name", "first_name"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    last_name: Mapped[str] = mapped_column(String(200))
    first_name: Mapped[str] = mapped_column(String(200))
    sex: Mapped[str | None] = mapped_column(String(1))  # M / F / None
    phone: Mapped[str | None] = mapped_column(String(32))  # в выгрузках нет — заполняет менеджер
    marketing_consent: Mapped[bool] = mapped_column(default=False)
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    visits: Mapped[list[Visit]] = relationship(back_populates="patient", order_by="Visit.visit_date")


class Visit(Base):
    __tablename__ = "visits"

    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[int] = mapped_column(Integer, unique=True)  # «Визит № …» из ИС клиники
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), index=True)
    visit_date: Mapped[date] = mapped_column(Date, index=True)
    author: Mapped[str | None] = mapped_column(String(200))
    comment: Mapped[str | None] = mapped_column(Text)
    identity_review: Mapped[str | None] = mapped_column(Text)
    sex: Mapped[str | None] = mapped_column(String(1))  # пол из карточки этого визита (для датасета без утечек)
    source: Mapped[str] = mapped_column(String(20), default="xls")  # xls / receipt / manual
    imported_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    patient: Mapped[Patient] = relationship(back_populates="visits")
    items: Mapped[list[VisitItem]] = relationship(back_populates="visit", cascade="all, delete-orphan")


class VisitItem(Base):
    __tablename__ = "visit_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    visit_id: Mapped[int] = mapped_column(ForeignKey("visits.id", ondelete="CASCADE"), index=True)
    service: Mapped[str] = mapped_column(String(500), index=True)
    doctor: Mapped[str | None] = mapped_column(String(200), index=True)
    qty: Mapped[float] = mapped_column(Float, default=1)
    price: Mapped[float] = mapped_column(Float, default=0)
    amount: Mapped[float] = mapped_column(Float, default=0)

    visit: Mapped[Visit] = relationship(back_populates="items")


class CommentSegmentation(Base):
    """Задача разбора комментария и последний результат для версии истории пациента."""
    __tablename__ = "comment_segmentations"

    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id", ondelete="CASCADE"), primary_key=True)
    revision: Mapped[str] = mapped_column(String(32))
    visit_number: Mapped[int | None] = mapped_column(Integer)
    next_attempt_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    checked_through: Mapped[date | None] = mapped_column(Date)
    segment: Mapped[str | None] = mapped_column(String(32))


class ReviewResolution(Base):
    """Сверка, снятая сотрудником: визиты проверены в программе клиники, работа с пациентом продолжается."""
    __tablename__ = "review_resolutions"
    __table_args__ = (UniqueConstraint("patient_id", "key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id", ondelete="CASCADE"), index=True)
    key: Mapped[str] = mapped_column(String(64))  # отпечаток сверки: причина и визиты (segments.review_key)
    reason: Mapped[str] = mapped_column(Text)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class User(Base):
    """Сотрудник клиники: admin — шаблоны и загрузка данных, manager — работа с пациентами."""
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    login: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    role: Mapped[str] = mapped_column(String(16), default="manager")
    password_hash: Mapped[str] = mapped_column(String(256))
    active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class AuthSession(Base):
    __tablename__ = "auth_sessions"

    token: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime)


class Task(Base):
    """Задача менеджера по пациенту: перезвонить, напомнить. Будущая дата откладывает контакт."""
    __tablename__ = "tasks"

    id: Mapped[int] = mapped_column(primary_key=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    title: Mapped[str] = mapped_column(String(300))
    due_date: Mapped[date] = mapped_column(Date, index=True)
    done: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    done_at: Mapped[datetime | None] = mapped_column(DateTime)


class Template(Base):
    """Шаблон сообщения. Тексты пишут люди, модель только выбирает подходящий."""
    __tablename__ = "templates"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str | None] = mapped_column(String(64), unique=True)  # у стартовых шаблонов
    title: Mapped[str] = mapped_column(String(200))
    segment: Mapped[str] = mapped_column(String(32), index=True)
    audience: Mapped[str] = mapped_column(String(16), default="any")
    body: Mapped[str] = mapped_column(Text)
    active: Mapped[bool] = mapped_column(default=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())


class Communication(Base):
    """Запись журнала: кому, каким шаблоном и по какому каналу написали."""
    __tablename__ = "communications"

    id: Mapped[int] = mapped_column(primary_key=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), index=True)
    template_id: Mapped[int | None] = mapped_column(ForeignKey("templates.id", ondelete="SET NULL"))
    segment: Mapped[str | None] = mapped_column(String(32))
    channel: Mapped[str] = mapped_column(String(16))  # manual / whatsapp / telegram_link / max_link — пишет менеджер со своего аккаунта
    text: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16))  # sent / failed
    error: Mapped[str | None] = mapped_column(Text)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))  # кто отправил
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), index=True)
    outcome: Mapped[str | None] = mapped_column(String(16))  # итог контакта: no_answer / callback / booked / declined
    outcome_at: Mapped[datetime | None] = mapped_column(DateTime)
    task_id: Mapped[int | None] = mapped_column(ForeignKey("tasks.id", ondelete="SET NULL"))  # задача, поставленная итогом


def _add_missing_columns() -> None:
    """Мини-миграция SQLite: новые nullable-колонки в уже существующих таблицах."""
    insp = inspect(engine)
    with engine.begin() as conn:
        for table in Base.metadata.sorted_tables:
            if not insp.has_table(table.name):
                continue
            existing = {c["name"] for c in insp.get_columns(table.name)}
            for col in table.columns:
                if col.name in existing:
                    continue
                if not col.nullable:
                    raise RuntimeError(f"В таблице {table.name} нет обязательной колонки {col.name}: мини-миграция "
                                       "добавляет только необязательные. Удалите data/ilfa.db и импортируйте заново.")
                conn.exec_driver_sql(
                    f"ALTER TABLE {table.name} ADD COLUMN {col.name} {col.type.compile(engine.dialect)}")


def init_db() -> None:
    if DATABASE_URL.startswith("sqlite"):
        DEFAULT_DB.parent.mkdir(parents=True, exist_ok=True)
    fresh = not inspect(engine).has_table("templates")
    Base.metadata.create_all(engine)
    _add_missing_columns()
    if fresh:  # только при первом создании: удалённые командой шаблоны не возвращаются после перезапуска
        from .default_templates import seed_templates
        with SessionLocal() as session:
            seed_templates(session)


def get_session():
    with SessionLocal() as session:
        yield session
