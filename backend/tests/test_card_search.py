"""Regression coverage for partial card-name search."""

from __future__ import annotations

import uuid

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import models


def _add_card_with_stock(db: Session, tenant, name: str, provider_id: str) -> models.Card:
    row = models.Card(
        id=uuid.uuid4(),
        provider_card_id=provider_id,
        name=name,
        set_code="TST",
        set_name="Test Set",
        collector_number="1",
        rarity="common",
        type_line="Instant",
        colors=[],
        cmc=1.0,
    )
    db.add(row)
    db.flush()
    db.add(
        models.Stock(
            id=uuid.uuid4(),
            tenant_id=tenant.id,
            card_id=row.id,
            finish="nonfoil",
            condition="NM",
            language="en",
            quantity=1,
            price_minor=100,
            currency="RSD",
            is_online=True,
        )
    )
    db.commit()
    db.refresh(row)
    return row


def _staff_card_ids(client: TestClient, auth, query: str) -> set[str]:
    response = client.get("/v1/staff/cards", headers=auth, params={"query": query})
    assert response.status_code == 200
    return {card["id"] for card in response.json()}


def test_partial_names_match_with_padding_and_multiple_terms(client: TestClient, auth, tenant, card, stock):
    for query in (
        "  bolt  ",
        "ning",
        "bolt lightning",
        "edition beta",
        "161",
    ):
        cards = client.get("/v1/staff/cards", headers=auth, params={"query": query})
        assert cards.status_code == 200
        assert [entry["id"] for entry in cards.json()] == [str(card.id)], query

        staff_stock = client.get("/v1/staff/stock", headers=auth, params={"query": query})
        assert staff_stock.status_code == 200
        assert [entry["stock_id"] for entry in staff_stock.json()["items"]] == [str(stock.id)], query

        public_stock = client.get(f"/v1/shops/{tenant.slug}/stock", params={"query": query})
        assert public_stock.status_code == 200
        assert [entry["stock_id"] for entry in public_stock.json()["items"]] == [str(stock.id)], query

        shops = client.get("/v1/shops", params={"product": query})
        assert shops.status_code == 200
        assert [shop["slug"] for shop in shops.json()] == [tenant.slug], query


def test_like_wildcards_in_search_text_are_literal(client: TestClient, auth, db, tenant):
    percent = _add_card_with_stock(db, tenant, "100% Counterspell", "percent-card")
    percent_impostor = _add_card_with_stock(db, tenant, "100X Counterspell", "percent-impostor")
    underscore = _add_card_with_stock(db, tenant, "Under_score Card", "underscore-card")
    underscore_impostor = _add_card_with_stock(db, tenant, "UnderXscore Card", "underscore-impostor")
    backslash = _add_card_with_stock(db, tenant, "Slash\\Card", "backslash-card")

    assert _staff_card_ids(client, auth, "100%") == {str(percent.id)}
    assert percent_impostor.id != percent.id
    assert _staff_card_ids(client, auth, "under_score") == {str(underscore.id)}
    assert underscore_impostor.id != underscore.id
    assert _staff_card_ids(client, auth, "slash\\card") == {str(backslash.id)}


def test_empty_product_search_still_lists_shops(client: TestClient, tenant, stock):
    response = client.get("/v1/shops", params={"product": ""})
    assert response.status_code == 200
    assert tenant.slug in [shop["slug"] for shop in response.json()]
