from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import inspect, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database.session import database_url, engine_for
from app.database.models import Cart, CartItem, Customer, Inventory, Order, ProductRecord
from app.main import app

client = TestClient(app)


def test_migrated_schema_and_repeat_upgrade(isolated_database):
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    command.upgrade(config, "head")
    engine = engine_for(isolated_database)
    assert {"categories", "products", "customers", "inventory", "carts", "cart_items", "orders", "order_items"} <= set(inspect(engine).get_table_names())
    with Session(engine) as session:
        assert len(session.scalars(select(ProductRecord)).all()) == 4
        assert len(session.scalars(select(Inventory)).all()) == 4
    command.check(config)


def test_catalog_is_database_backed(isolated_database):
    with Session(engine_for(isolated_database)) as session:
        product = session.get(ProductRecord, "laptop")
        product.price_inr = 49999
        session.commit()
    assert client.get("/api/products/laptop").json()["price_inr"] == 49999
    assert client.get("/api/products?q=laptop").json()[0]["price_inr"] == 49999


def test_inactive_products_are_hidden(isolated_database):
    with Session(engine_for(isolated_database)) as session:
        session.get(ProductRecord, "laptop").is_active = False
        session.commit()
    assert client.get("/api/products/laptop").status_code == 404
    assert client.get("/api/products?q=laptop").json() == []


def test_category_and_detail_endpoints():
    assert len(client.get("/api/categories").json()) == 4
    assert client.get("/api/products/unknown").status_code == 404
    assert client.get("/api/products/laptop").json()["category"] == "Laptops"


def test_database_health_and_unmigrated_schema(monkeypatch, tmp_path):
    assert client.get("/health/database").json() == {"status": "ok"}
    url = f"sqlite:///{tmp_path / 'empty.sqlite3'}"
    monkeypatch.setenv("WEBPULSE_DATABASE_URL", url)
    assert client.get("/health/database").status_code == 503
    assert client.get("/api/products").status_code == 503
    assert client.get("/api/network/ping").status_code == 204
    engine_for(url).dispose()


def test_foreign_key_and_stock_constraints(isolated_database):
    with Session(engine_for(isolated_database)) as session:
        session.add(Inventory(product_id="missing", stock=1))
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()
        session.get(Inventory, "laptop").stock = -1
        with pytest.raises(IntegrityError):
            session.commit()


def test_cart_quantity_and_order_key_constraints(isolated_database):
    with Session(engine_for(isolated_database)) as session:
        customer = Customer(email="demo@example.test", display_name="Test", password_hash="test-placeholder-not-a-password")
        session.add(customer)
        session.flush()
        cart = Cart(customer_id=customer.id)
        session.add(cart)
        session.flush()
        customer_id, cart_id = customer.id, cart.id
        session.commit()
        session.add(CartItem(cart_id=cart_id, product_id="laptop", quantity=0))
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()
        session.add(Order(customer_id=customer_id, idempotency_key="test-key", total_inr=1))
        session.commit()
        session.add(Order(customer_id=customer_id, idempotency_key="test-key", total_inr=1))
        with pytest.raises(IntegrityError):
            session.commit()


def test_postgres_url_normalization(monkeypatch):
    monkeypatch.setenv("WEBPULSE_DATABASE_URL", "postgresql://user:password@localhost/test")
    assert database_url().startswith("postgresql+psycopg://")


def test_migration_downgrade_and_reupgrade(isolated_database):
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    command.downgrade(config, "base")
    assert "products" not in inspect(engine_for(isolated_database)).get_table_names()
    command.upgrade(config, "head")
    assert len(client.get("/api/products").json()) == 4
