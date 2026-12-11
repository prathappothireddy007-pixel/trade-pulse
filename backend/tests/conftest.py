import os
import sys

os.environ["ENVIRONMENT"] = "test"
os.environ["DATABASE_URL"] = "sqlite:///./test_tradepulse.db"

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import pytest
from app.core.database import Base, SessionLocal, engine
from app.engines.market_data import market_data_engine
from app.seed import seed_database


@pytest.fixture(scope="session", autouse=True)
def setup_test_db():
    if os.path.exists("./test_tradepulse.db"):
        os.remove("./test_tradepulse.db")
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
        market_data_engine.load_initial_quotes_from_db(db)
    finally:
        db.close()
    yield
    engine.dispose()
    if os.path.exists("./test_tradepulse.db"):
        try:
            os.remove("./test_tradepulse.db")
        except OSError:
            pass


@pytest.fixture()
def db_session():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
