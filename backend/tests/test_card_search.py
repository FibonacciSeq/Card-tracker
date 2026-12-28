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


def _shop_search(client: TestClient, tenant, **params) -> list[str]:
    """Names in list order, read two at a time to cover the page cursors."""
    names: list[str] = []
    cursor = None
    while True:
        page = {"limit": 2, **params, **({"cursor": cursor} if cursor else {})}
        response = client.get(f"/v1/shops/{tenant.slug}/stock", params=page)
        assert response.status_code == 200, response.text
        names += [item["card"]["name"] for item in response.json()["items"]]
        cursor = response.json()["next_cursor"]
        if not cursor:
            return names


def test_shop_search_puts_the_closest_name_first_and_sold_out_cards_last(client: TestClient, tenant, db):
    stocks = {}
    for index, name in enumerate(["Adoption", "Coptic", "Opt", "Optimus", "Option", "Uncopt"]):
        card = _add_card_with_stock(db, tenant, name, f"p-{index}")
        stocks[name] = db.query(models.Stock).filter_by(card_id=card.id).one()
        stocks[name].price_minor = 100 + index
    stocks["Optimus"].quantity = 0
    stocks["Optimus"].archived_at = models.utcnow()
    stocks["Coptic"].reserved = 1
    db.commit()

    best = _shop_search(client, tenant, query="opt")
    assert best == ["Opt", "Option", "Adoption", "Uncopt", "Optimus", "Coptic"]
    by_name = _shop_search(client, tenant, query="opt", sort="name")
    assert by_name == ["Adoption", "Opt", "Option", "Uncopt", "Coptic", "Optimus"]
    dearest = _shop_search(client, tenant, query="opt", sort="price_desc")
    assert dearest == ["Uncopt", "Option", "Opt", "Adoption", "Optimus", "Coptic"]
    # Without a search the shelf stays in name order, and leaves the sold-out card out.
    assert _shop_search(client, tenant) == ["Adoption", "Coptic", "Opt", "Option", "Uncopt"]


def test_search_refuses_a_cursor_from_another_list(client: TestClient, tenant, db):
    for index, name in enumerate(["Opt", "Option"]):
        _add_card_with_stock(db, tenant, name, f"p-{index}")
    url = f"/v1/shops/{tenant.slug}/stock"
    shelf = client.get(url, params={"limit": 1}).json()["next_cursor"]
    assert client.get(url, params={"query": "opt", "cursor": shelf}).status_code == 400
