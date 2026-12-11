from contextlib import contextmanager
import threading
from typing import Generator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings

settings = get_settings()


class Base(DeclarativeBase):
    pass


def _build_engine(db_url: str):
    if not db_url:
        raise RuntimeError("DATABASE_URL is required on Vercel.")
    if db_url.startswith("sqlite"):
        engine = create_engine(
            db_url,
            connect_args={"check_same_thread": False},
            pool_pre_ping=True,
            future=True,
        )

        @event.listens_for(engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.close()

        return engine

    # PostgreSQL serverless-friendly pool configuration
    return create_engine(
        db_url,
        connect_args={"connect_timeout": 10},
        pool_pre_ping=True,
        pool_size=3,
        max_overflow=2,
        pool_recycle=180,
        future=True,
    )


engine = _build_engine(settings.DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)

_init_lock = threading.Lock()
_initialized = False


def init_db() -> None:
    global _initialized
    import app.models  # noqa: F401
    Base.metadata.create_all(bind=engine)
    _initialized = True


def ensure_ready() -> None:
    global _initialized
    if _initialized:
        return
    with _init_lock:
        if _initialized:
            return
        init_db()
        from app.seed import seed_database
        from app.engines.market_data import market_data_engine
        db = SessionLocal()
        try:
            seed_database(db)
            market_data_engine.load_initial_quotes_from_db(db)
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()


def get_db() -> Generator[Session, None, None]:
    ensure_ready()
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


@contextmanager
def db_session() -> Generator[Session, None, None]:
    ensure_ready()
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
