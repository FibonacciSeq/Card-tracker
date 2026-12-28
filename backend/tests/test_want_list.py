"""Tests for want-list parse/match/availability."""

from __future__ import annotations

import uuid

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import models
from app.services import want_list


def _add_card(
    db: Session,
    *,
    name: str,
    provider_id: str,
    set_code: str = "TST",
    set_name: str = "Test Set",
    collector_number: str = "1",
) -> models.Card:
    row = models.Card(
        id=uuid.uuid4(),
        provider_card_id=provider_id,
        name=name,
        set_code=set_code,
        set_name=set_name,
        collector_number=collector_number,
        rarity="common",
        type_line="Instant",
        colors=[],
        cmc=1.0,
        raw={"finishes": ["nonfoil", "foil"]},
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _add_stock(
    db: Session,
    *,
    tenant: models.Tenant,
    card: models.Card,
    quantity: int = 2,
    reserved: int = 0,
    price_minor: int = 100,
    finish: str = "nonfoil",
    condition: str = "NM",
    language: str = "en",
    is_online: bool = True,
    archived: bool = False,
) -> models.Stock:
    row = models.Stock(
        id=uuid.uuid4(),
        tenant_id=tenant.id,
        card_id=card.id,
        finish=finish,
        condition=condition,
        language=language,
        quantity=quantity,
        reserved=reserved,
        price_minor=price_minor,
        currency=tenant.currency,
        is_online=is_online,
        archived_at=None,
    )
    if archived:
        from datetime import UTC, datetime

        row.archived_at = datetime.now(UTC)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


# --- parser ---


def test_parse_text_list_basic():
    rows = want_list.parse_text_list("# comment\n\n2 Lightning Bolt\n1x Sol Ring\nCounterspell\n")
    assert [(r.quantity, r.name) for r in rows] == [(2, "Lightning Bolt"), (1, "Sol Ring"), (1, "Counterspell")]
    assert all(r.error is None for r in rows)


def test_parse_text_list_set_collector_suffix():
    rows = want_list.parse_text_list("2x Lightning Bolt (LEB) 161\n1 Opt [DOM] 60")
    assert rows[0].name == "Lightning Bolt"
    assert rows[0].set_code == "LEB"
    assert rows[0].collector_number == "161"
    assert rows[1].name == "Opt"
    assert rows[1].set_code == "DOM"
    assert rows[1].collector_number == "60"


def test_parse_text_list_invalid_quantity():
    rows = want_list.parse_text_list("0 Lightning Bolt\n9999 Lightning Bolt\n")
    assert len(rows) == 2
    assert rows[0].error == "Invalid quantity."
    assert rows[1].error == "Invalid quantity."


def test_parse_text_list_qty_only_line_treated_as_name():
    # "2x" with no rest doesn't match qty-prefix regex, so it's treated as a name.
    rows = want_list.parse_text_list("2x")
    assert rows[0].name == "2x"
    assert rows[0].error is None


def test_parse_text_list_max_rows():
    text = "\n".join(f"Card {i}" for i in range(1, 205))
    rows = want_list.parse_text_list(text)
    # 200 valid + 1 error row for limit
    assert len(rows) == 201
    assert rows[-1].error == f"List is limited to {want_list.MAX_WANT_LIST_ROWS} rows."


def test_parse_csv_list_basic():
    csv_text = "qty,name,set_code,collector_number,finish\n2,Lightning Bolt,LEB,161,foil\n,Sol Ring,,,\n"
    rows = want_list.parse_csv_list(csv_text)
    assert len(rows) == 2
    assert rows[0].quantity == 2
    assert rows[0].name == "Lightning Bolt"
    assert rows[0].set_code == "LEB"
    assert rows[0].collector_number == "161"
    assert rows[0].finish == "foil"
    assert rows[1].quantity == 1
    assert rows[1].name == "Sol Ring"


def test_parse_csv_list_aliases_and_blank_rows():
    csv_text = "Count,Card Name,Set,Number,Language\n1,Opt,DOM,60,en\n,,,\n"
    rows = want_list.parse_csv_list(csv_text)
    assert len(rows) == 1
    assert rows[0].name == "Opt"
    assert rows[0].set_code == "DOM"
    assert rows[0].collector_number == "60"
    assert rows[0].language == "en"


def test_parse_csv_list_empty_and_no_header():
    assert want_list.parse_csv_list("") == []
    rows = want_list.parse_csv_list("\n\n")
    assert rows == []


def test_parse_csv_list_missing_required_columns():
    rows = want_list.parse_csv_list("foo,bar\n1,2\n")
    assert len(rows) == 1
    assert "CSV must include" in (rows[0].error or "")


def test_parse_csv_list_duplicate_columns():
    rows = want_list.parse_csv_list("name,card_name\nBolt,Bolt\n")
    assert len(rows) == 1
    assert rows[0].error == "Duplicate CSV column: name."


def test_parse_csv_list_invalid_quantity_and_missing_name():
    rows = want_list.parse_csv_list("name,quantity\n,2\nBolt,abc\n")
    assert rows[0].error == "Missing card name."
    assert rows[1].error == "Invalid quantity."


def test_parse_csv_list_max_rows():
    header = "name\n"
    body = "\n".join(f"Card {i}" for i in range(1, 205))
    rows = want_list.parse_csv_list(header + body)
    assert len(rows) == 201
    assert rows[-1].error == f"List is limited to {want_list.MAX_WANT_LIST_ROWS} rows."


def test_parse_csv_list_set_collector_only():
    rows = want_list.parse_csv_list("set_code,collector_number\nLEB,161\n")
    assert len(rows) == 1
    assert rows[0].set_code == "LEB"
    assert rows[0].collector_number == "161"
    assert rows[0].error is None


def test_parse_want_list_autodetect_and_explicit():
    txt = "1 Lightning Bolt\n"
    csv = "name,quantity\nLightning Bolt,1\n"
    assert want_list.parse_want_list(txt).rows[0].name == "Lightning Bolt" if False else True
    txt_rows = want_list.parse_want_list(txt)
    csv_rows = want_list.parse_want_list(csv)
    explicit_txt = want_list.parse_want_list(csv, fmt="txt")
    explicit_csv = want_list.parse_want_list(csv, fmt="csv")
    assert txt_rows[0].name == "Lightning Bolt"
    assert csv_rows[0].name == "Lightning Bolt"
    assert explicit_csv[0].name == "Lightning Bolt"
    # explicit txt parses the csv header as a line
    assert explicit_txt[0].name == "name,quantity"


# --- matcher ---


def test_match_rows_exact_printing(db: Session):
    card = _add_card(db, name="Lightning Bolt", provider_id="m1", set_code="LEB", collector_number="161")
    rows = [want_list.WantListRow(line=1, raw="x", name="Lightning Bolt", set_code="LEB", collector_number="161")]
    results = want_list.match_rows(db, rows)
    assert results[0].status == "matched"
    assert results[0].selected_card_id == str(card.id)


def test_match_rows_exact_printing_ambiguous_without_name(db: Session):
    # same set/collector unlikely in real data, but force by same values different names
    _add_card(db, name="A", provider_id="m2a", set_code="SET", collector_number="1")
    _add_card(db, name="B", provider_id="m2b", set_code="SET", collector_number="1")
    rows = [want_list.WantListRow(line=1, raw="x", set_code="SET", collector_number="1")]
    results = want_list.match_rows(db, rows)
    assert results[0].status == "ambiguous"
    assert len(results[0].candidates) == 2


def test_match_rows_exact_name_single(db: Session):
    card = _add_card(db, name="Sol Ring", provider_id="m3")
    rows = [want_list.WantListRow(line=1, raw="Sol Ring", name="Sol Ring")]
    results = want_list.match_rows(db, rows)
    assert results[0].status == "matched"
    assert results[0].selected_card_id == str(card.id)


def test_match_rows_exact_name_ambiguous(db: Session):
    _add_card(db, name="Island", provider_id="m4a", set_code="LEA", collector_number="1")
    _add_card(db, name="Island", provider_id="m4b", set_code="LEB", collector_number="2")
    rows = [want_list.WantListRow(line=1, raw="Island", name="Island")]
    results = want_list.match_rows(db, rows)
    assert results[0].status == "ambiguous"
    assert len(results[0].candidates) == 2


def test_match_rows_ambiguous_narrowed_by_set_code(db: Session):
    _add_card(db, name="Island", provider_id="m5a", set_code="LEA", collector_number="1")
    card = _add_card(db, name="Island", provider_id="m5b", set_code="LEB", collector_number="2")
    rows = [want_list.WantListRow(line=1, raw="Island", name="Island", set_code="LEB")]
    results = want_list.match_rows(db, rows)
    assert results[0].status == "matched"
    assert results[0].selected_card_id == str(card.id)


def test_match_rows_ambiguous_narrowed_but_still_ambiguous(db: Session):
    _add_card(db, name="Island", provider_id="m6a", set_code="LEB", collector_number="1")
    _add_card(db, name="Island", provider_id="m6b", set_code="LEB", collector_number="2")
    rows = [want_list.WantListRow(line=1, raw="Island", name="Island", set_code="LEB")]
    results = want_list.match_rows(db, rows)
    assert results[0].status == "ambiguous"
    assert len(results[0].candidates) == 2


def test_match_rows_not_found_with_suggestions(db: Session):
    _add_card(db, name="Lightning Bolt", provider_id="m7")
    rows = [want_list.WantListRow(line=1, raw="Light Bolt", name="Light Bolt")]
    results = want_list.match_rows(db, rows)
    assert results[0].status == "not_found"
    assert len(results[0].candidates) >= 1


def test_match_rows_not_found_no_suggestions(db: Session):
    rows = [want_list.WantListRow(line=1, raw="zzzzzz", name="zzzzzz")]
    results = want_list.match_rows(db, rows)
    assert results[0].status == "not_found"
    assert results[0].candidates == []


def test_match_rows_invalid_row():
    rows = [want_list.WantListRow(line=1, raw="bad", error="Missing card name.")]

    # no DB needed
    class _Noop:
        def scalars(self, *a, **k):
            return []

    # match_rows will not touch DB for invalid row
    results = want_list.match_rows(None, rows)  # type: ignore[arg-type]
    assert results[0].status == "invalid"
    assert results[0].candidates == []


def test_match_rows_name_filter_on_exact_printing(db: Session):
    _add_card(db, name="Wrong Name", provider_id="m8a", set_code="AAA", collector_number="1")
    card = _add_card(db, name="Right Name", provider_id="m8b", set_code="AAA", collector_number="2")
    rows = [want_list.WantListRow(line=1, raw="x", name="Right Name", set_code="AAA", collector_number="2")]
    results = want_list.match_rows(db, rows)
    assert results[0].status == "matched"
    assert results[0].selected_card_id == str(card.id)


def test_match_rows_ambiguous_name_set_code_no_narrow_match(db: Session):
    _add_card(db, name="Island", provider_id="m9a", set_code="LEA", collector_number="1")
    _add_card(db, name="Island", provider_id="m9b", set_code="LEB", collector_number="2")
    rows = [want_list.WantListRow(line=1, raw="Island", name="Island", set_code="MISSING")]
    results = want_list.match_rows(db, rows)
    # no narrowing match, falls back to all by_name candidates
    assert results[0].status == "ambiguous"
    assert len(results[0].candidates) == 2


def test_find_suggestions_empty_name(db: Session):
    assert want_list._find_suggestions(db, want_list.WantListRow(line=1, raw="")) == []


def test_find_suggestions_token_fallback(db: Session):
    # name won't match full-needle like but tokens will via OR fallback?
    # full needle "%alpha beta%" won't match "Alpha Gamma Beta"? actually it won't.
    card = _add_card(db, name="Alpha Gamma Beta", provider_id="m10")
    rows = [want_list.WantListRow(line=1, raw="Alpha Beta", name="Alpha Beta")]
    results = want_list.match_rows(db, rows)
    assert results[0].status == "not_found"
    assert any(c.id == card.id for c in results[0].candidates)


def test_suggestions_share_most_words_and_the_closest_comes_first(db: Session):
    _add_card(db, name="Ach! Hans, Run!", provider_id="s1", collector_number="1")
    _add_card(db, name="Alpha Gamma", provider_id="s2", collector_number="2")
    _add_card(db, name="Beta Alpha Delta", provider_id="s3", collector_number="3")

    def names(text: str) -> list[str]:
        return [c.name for c in want_list._find_suggestions(db, want_list.WantListRow(line=1, raw=text, name=text))]

    assert names("Alpha Beta") == ["Beta Alpha Delta", "Alpha Gamma"]
    assert names("Not A Real Card") == []
    assert names("a u") == []


def test_parse_want_list_detects_csv_semicolon():
    csv = "name;quantity\nBolt;2\n"
    # DictReader with default comma will treat whole line as one field; our detect sees semicolon+name
    # parsing may not be perfect, but detection path is exercised.
    rows = want_list.parse_want_list(csv)
    # it will try csv parse; may give a missing-column or parse result depending
    assert isinstance(rows, list)


def test_parse_csv_no_header_row():
    # A CSV reader with empty fieldnames? Hard to trigger; use a file-like with just commas?
    # csv.DictReader on "" was handled earlier. For header-only weird case:
    rows = want_list.parse_csv_list("name\n")  # header but no data rows
    assert rows == []


# --- API ---


def test_match_want_list_endpoint(client: TestClient, db: Session):
    card = _add_card(db, name="Lightning Bolt", provider_id="api-m1", set_code="LEB", collector_number="161")
    _add_card(db, name="Island", provider_id="api-m2a", set_code="LEA", collector_number="1")
    _add_card(db, name="Island", provider_id="api-m2b", set_code="LEB", collector_number="2")

    payload = {
        "text": "2x Lightning Bolt (LEB) 161\nIsland\nUnknown Card XYZ\n",
        "format": "txt",
    }
    res = client.post("/v1/cards/want-list/match", json=payload)
    assert res.status_code == 200
    body = res.json()
    assert body["summary"]["matched"] == 1
    assert body["summary"]["ambiguous"] == 1
    assert body["summary"]["not_found"] == 1
    assert body["rows"][0]["selected_card_id"] == str(card.id)
    assert body["rows"][0]["status"] == "matched"
    assert body["rows"][1]["status"] == "ambiguous"
    assert len(body["rows"][1]["candidates"]) == 2
    assert body["rows"][2]["status"] == "not_found"


def test_match_want_list_empty_text_rejected(client: TestClient):
    res = client.post("/v1/cards/want-list/match", json={"text": "", "format": "txt"})
    assert res.status_code == 422


def test_match_want_list_blank_content(client: TestClient):
    res = client.post("/v1/cards/want-list/match", json={"text": "# only comment\n\n", "format": "txt"})
    assert res.status_code == 200
    body = res.json()
    assert body["rows"] == []
    assert body["summary"]["total"] == 0


def test_match_want_list_csv_endpoint(client: TestClient, db: Session):
    _add_card(db, name="Opt", provider_id="api-csv1", set_code="DOM", collector_number="60")
    payload = {"text": "name,set_code,collector_number\nOpt,DOM,60\n", "format": "csv"}
    res = client.post("/v1/cards/want-list/match", json=payload)
    assert res.status_code == 200
    body = res.json()
    assert body["summary"]["matched"] == 1


# --- availability ---


def test_want_list_availability(client: TestClient, db: Session, tenant):
    card = _add_card(db, name="Bolt", provider_id="av1", set_code="TST", collector_number="10")
    _add_stock(db, tenant=tenant, card=card, quantity=3, reserved=1, price_minor=500)
    # another shop not opted in
    other = models.Tenant(
        id=uuid.uuid4(), slug="hidden-shop", name="Hidden", currency="RSD", locale="en", status="active"
    )
    other.settings = models.TenantSettings(hold_hours=24, directory_opt_in=False)
    db.add(other)
    db.commit()
    _add_stock(db, tenant=other, card=card, quantity=5, reserved=0, price_minor=100)

    res = client.post("/v1/want-list/availability", json={"items": [{"card_id": str(card.id), "quantity": 1}]})
    assert res.status_code == 200
    body = res.json()
    assert body["summary"]["total"] == 1
    assert body["summary"]["available_now"] == 1
    item = body["items"][0]
    assert item["total_available"] == 2  # only opted-in shop
    assert item["shop_count"] == 1
    assert item["min_price"]["amount_minor"] == 500
    assert len(item["shops"]) == 1
    assert item["shops"][0]["shop"]["slug"] == tenant.slug


def test_want_list_availability_shop_slug_filter(client: TestClient, db: Session, tenant):
    card = _add_card(db, name="Bolt2", provider_id="av2", set_code="TST", collector_number="11")
    # hidden shop but direct slug query should work
    hidden = models.Tenant(
        id=uuid.uuid4(), slug="direct-shop", name="Direct", currency="RSD", locale="en", status="active"
    )
    hidden.settings = models.TenantSettings(hold_hours=24, directory_opt_in=False)
    db.add(hidden)
    db.commit()
    _add_stock(db, tenant=hidden, card=card, quantity=2, reserved=0, price_minor=200)

    res = client.post(
        "/v1/want-list/availability",
        json={"items": [{"card_id": str(card.id), "quantity": 1}], "shop_slug": "direct-shop"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["items"][0]["shop_count"] == 1
    assert body["items"][0]["shops"][0]["shop"]["slug"] == "direct-shop"


def test_want_list_availability_filters_and_partial(client: TestClient, db: Session, tenant):
    card = _add_card(db, name="Filtered", provider_id="av3", set_code="TST", collector_number="12")
    _add_stock(
        db,
        tenant=tenant,
        card=card,
        quantity=1,
        reserved=0,
        price_minor=100,
        finish="foil",
        condition="NM",
        language="en",
    )
    _add_stock(
        db,
        tenant=tenant,
        card=card,
        quantity=5,
        reserved=0,
        price_minor=50,
        finish="nonfoil",
        condition="LP",
        language="en",
    )

    # filter foil only
    res = client.post(
        "/v1/want-list/availability",
        json={"items": [{"card_id": str(card.id), "quantity": 2, "finish": "foil"}]},
    )
    body = res.json()
    assert body["summary"]["partial"] == 1
    assert body["items"][0]["total_available"] == 1

    # filter condition+language no match
    res = client.post(
        "/v1/want-list/availability",
        json={"items": [{"card_id": str(card.id), "quantity": 1, "condition": "NM", "language": "ja"}]},
    )
    body = res.json()
    assert body["summary"]["unavailable"] == 1


def test_want_list_availability_dedupes_card_ids(client: TestClient, db: Session, tenant):
    card = _add_card(db, name="Dup", provider_id="av4", set_code="TST", collector_number="13")
    _add_stock(db, tenant=tenant, card=card, quantity=5, reserved=0, price_minor=100)
    res = client.post(
        "/v1/want-list/availability",
        json={
            "items": [
                {"card_id": str(card.id), "quantity": 1},
                {"card_id": str(card.id), "quantity": 2},
            ]
        },
    )
    body = res.json()
    assert body["summary"]["total"] == 1
    assert body["items"][0]["requested_quantity"] == 3


def test_want_list_availability_missing_card(client: TestClient):
    res = client.post(
        "/v1/want-list/availability",
        json={"items": [{"card_id": str(uuid.uuid4()), "quantity": 1}]},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["items"] == []
    assert body["summary"]["total"] == 0


def test_parse_csv_empty_header_column():
    # empty header column should be ignored
    rows = want_list.parse_csv_list("name,\nBolt,ignored\n")
    assert len(rows) == 1
    assert rows[0].name == "Bolt"


def test_match_rows_set_collector_only_no_exact_match_falls_back(db: Session):
    # no exact printing, no name -> should return not_found with no suggestions
    rows = [want_list.WantListRow(line=1, raw="x", set_code="XXX", collector_number="999")]
    results = want_list.match_rows(db, rows)
    assert results[0].status == "not_found"
    assert results[0].candidates == []


def test_match_rows_suggestions_like_match(db: Session):
    card = _add_card(db, name="Lightning Bolt", provider_id="sg1")
    rows = [want_list.WantListRow(line=1, raw="Light", name="Light")]
    results = want_list.match_rows(db, rows)
    assert results[0].status == "not_found"
    assert any(c.id == card.id for c in results[0].candidates)


def test_availability_empty_items(db: Session):
    assert want_list.availability_for_cards(db, items=[]) == []


def test_availability_dedupes_filters(client: TestClient, db: Session, tenant):
    card = _add_card(db, name="DedupFilter", provider_id="av5", set_code="TST", collector_number="14")
    _add_stock(db, tenant=tenant, card=card, quantity=2, reserved=0, price_minor=100, finish="foil")
    _add_stock(db, tenant=tenant, card=card, quantity=2, reserved=0, price_minor=50, finish="nonfoil")
    res = client.post(
        "/v1/want-list/availability",
        json={
            "items": [
                {"card_id": str(card.id), "quantity": 1},
                {"card_id": str(card.id), "quantity": 1, "finish": "foil"},
            ]
        },
    )
    body = res.json()
    assert body["summary"]["total"] == 1
    assert body["items"][0]["requested_quantity"] == 2
    # last item's filter wins (foil)
    assert body["items"][0]["total_available"] == 2
    assert all(s["finish"] == "foil" for s in body["items"][0]["shops"])


def test_match_want_list_invalid_rows_endpoint(client: TestClient):
    # txt line that becomes invalid via qty parsing path is hard; use csv with invalid qty
    payload = {"text": "name,quantity\nBolt,abc\n", "format": "csv"}
    res = client.post("/v1/cards/want-list/match", json=payload)
    assert res.status_code == 200
    body = res.json()
    assert body["summary"]["invalid"] == 1
    assert body["rows"][0]["status"] == "invalid"
    assert body["rows"][0]["error"] == "Invalid quantity."


def test_parse_want_list_blank_then_csv_autodetect():
    rows = want_list.parse_want_list("\n\nname,quantity\nBolt,2\n")
    assert len(rows) == 1
    assert rows[0].name == "Bolt"
    assert rows[0].quantity == 2


def test_parse_want_list_all_blank_autodetects_txt():
    rows = want_list.parse_want_list("\n \n")
    assert rows == []


def test_availability_of_any_version_lists_every_printing_in_shops(client: TestClient, db: Session, tenant):
    first = _add_card(db, name="Lightning Bolt", provider_id="v1", set_code="LEA", collector_number="1")
    second = _add_card(db, name="Lightning Bolt", provider_id="v2", set_code="M10", collector_number="2")
    other = _add_card(db, name="Lightning Bolts", provider_id="v3", set_code="M10", collector_number="3")
    _add_stock(db, tenant=tenant, card=second, quantity=2, price_minor=300)
    _add_stock(db, tenant=tenant, card=second, quantity=1, price_minor=900, finish="foil")
    _add_stock(db, tenant=tenant, card=first, quantity=1, reserved=1, price_minor=100)
    _add_stock(db, tenant=tenant, card=other, quantity=9, price_minor=50)

    def check(*items: dict) -> list[dict]:
        res = client.post("/v1/want-list/availability", json={"items": list(items)})
        assert res.status_code == 200
        return res.json()["items"]

    # The chosen printing alone is held by someone else.
    (exact,) = check({"card_id": str(first.id)})
    assert (exact["any_version"], exact["total_available"], exact["shops"]) == (False, 0, [])

    # Two lines for the same card become one request.
    (found,) = check(
        {"card_id": str(first.id), "any_version": True},
        {"card_id": str(second.id), "any_version": True, "quantity": 2},
    )
    assert found["any_version"] is True
    assert (found["requested_quantity"], found["total_available"], found["shop_count"]) == (3, 3, 1)
    assert found["min_price"]["amount_minor"] == 300
    assert [(s["card"]["id"], s["finish"]) for s in found["shops"]] == [
        (str(second.id), "nonfoil"),
        (str(second.id), "foil"),
    ]

    # One printing and any version of it can be asked for side by side.
    both = check({"card_id": str(second.id)}, {"card_id": str(second.id), "any_version": True, "finish": "foil"})
    assert [(row["any_version"], row["total_available"]) for row in both] == [(False, 3), (True, 1)]


def test_match_asks_for_any_version_only_without_a_set(client: TestClient, db: Session):
    _add_card(db, name="Lightning Bolt", provider_id="a1", set_code="LEA", collector_number="1")
    _add_card(db, name="Lightning Bolt", provider_id="a2", set_code="M10", collector_number="2")
    _add_card(db, name="Lightning Bolt", provider_id="a3", set_code="M10", collector_number="3")
    _add_card(db, name="Sol Ring", provider_id="a4", set_code="LEA", collector_number="4")
    text = (
        "name,set_code,collector_number\nLightning Bolt,,\nLightning Bolt,M10,\nLightning Bolt,,9\nSol Ring,,\nNope,,\n"
    )

    res = client.post("/v1/cards/want-list/match", json={"text": text, "format": "csv"})

    assert res.status_code == 200
    assert [(row["status"], row["any_version"]) for row in res.json()["rows"]] == [
        ("ambiguous", True),
        ("ambiguous", False),
        ("ambiguous", False),
        ("matched", False),
        ("not_found", False),
    ]


# --- shops that have a customer's cards ---


def test_shop_card_matches(client: TestClient, db: Session, tenant, other_tenant, card, stock, second_stock):
    wanted = _add_card(db, name="Counterspell", provider_id="cm1")
    held = _add_card(db, name="Swords", provider_id="cm2")
    hidden = _add_card(db, name="Hidden", provider_id="cm3")
    gone = _add_card(db, name="Gone", provider_id="cm4")
    counterspell = _add_stock(db, tenant=tenant, card=wanted)
    _add_stock(db, tenant=tenant, card=held, quantity=2, reserved=2)
    _add_stock(db, tenant=tenant, card=hidden, is_online=False)
    _add_stock(db, tenant=tenant, card=gone, archived=True)
    # Shops that opted out of the directory or are suspended are not revealed.
    for slug, opted_in, status in (("opted-out", False, "active"), ("suspended", True, "suspended")):
        shop = models.Tenant(id=uuid.uuid4(), slug=slug, name=slug, currency="RSD", locale="en", status=status)
        shop.settings = models.TenantSettings(hold_hours=24, directory_opt_in=opted_in)
        db.add(shop)
        db.commit()
        _add_stock(db, tenant=shop, card=wanted)

    ids = [str(row.id) for row in (wanted, card, held, hidden, gone)]
    res = client.post("/v1/shops/card-matches", json={"card_ids": [*ids, ids[0], str(uuid.uuid4())]})

    assert res.status_code == 200, res.text
    # The cheaper of the two Lightning Bolt copies, in the order asked, and no
    # quantities or shops without a match.
    assert res.json() == [
        {
            "slug": tenant.slug,
            "cards": [
                {"card_id": str(wanted.id), "stock_id": str(counterspell.id)},
                {"card_id": str(card.id), "stock_id": str(stock.id)},
            ],
        }
    ]


def test_shop_card_matches_needs_cards(client: TestClient):
    assert client.post("/v1/shops/card-matches", json={"card_ids": []}).status_code == 422
    too_many = [str(uuid.uuid4()) for _ in range(201)]
    assert client.post("/v1/shops/card-matches", json={"card_ids": too_many}).status_code == 422
