from datetime import date

from fastapi import HTTPException
import pytest

from app.services.date_extractor import extract_candidate_dates
from app.services.ethiopian_calendar import ec_to_gregorian, gregorian_to_ec
from app.services.storage import build_canonical_name, sanitize_canonical_name


def test_ethiopian_gregorian_roundtrip_and_pagume_leap():
    # New Year 2001 E.C. -> 2008-09-11
    assert ec_to_gregorian(2001, 1, 1) == date(2008, 9, 11)
    assert gregorian_to_ec(date(2008, 9, 11)) == (2001, 1, 1)

    # Pagume 6 in 2015 E.C. (Ethiopian leap year before 2016 E.C.) -> 2023-09-11
    assert ec_to_gregorian(2015, 13, 6) == date(2023, 9, 11)
    assert gregorian_to_ec(date(2023, 9, 11)) == (2015, 13, 6)

    # New Year 2016 E.C. -> 2023-09-12
    assert ec_to_gregorian(2016, 1, 1) == date(2023, 9, 12)
    assert gregorian_to_ec(date(2023, 9, 12)) == (2016, 1, 1)

    # Current reference date
    assert gregorian_to_ec(date(2026, 12, 19)) == (2019, 4, 10)
    assert ec_to_gregorian(2019, 4, 10) == date(2026, 12, 19)

    with pytest.raises(ValueError):
        ec_to_gregorian(2016, 13, 6)


def test_extract_candidate_dates_amharic_english_and_ambiguous():
    text = (
        "ቀን: መስከረም 15 2016 ዓ.ም\n"
        "Date: 19 December 2026\n"
        "Ref Date: 12/05/2015\n"
        "ISO Ref: 2024-03-08\n"
        "Signed: Yekatit 23, 2014 E.C."
    )
    results = extract_candidate_dates(text)
    calendars = {r.raw_text: r for r in results}

    assert any(
        r.calendar == "EC" and r.ec_year == 2016 and r.ec_month == 1 and r.ec_day == 15
        for r in results
    )
    assert any(
        r.calendar == "GC" and r.gregorian_date == date(2026, 12, 19) and r.ec_year == 2019
        for r in results
    )
    assert any(
        r.calendar == "GC" and r.gregorian_date == date(2024, 3, 8)
        for r in results
    )
    assert any(
        r.calendar == "EC" and r.ec_year == 2014 and r.ec_month == 6 and r.ec_day == 23
        for r in results
    )
    ambig = calendars.get("12/05/2015")
    assert ambig is not None
    assert ambig.calendar == "AMBIGUOUS"
    assert (ambig.ec_year, ambig.ec_month, ambig.ec_day) == (2015, 5, 12)
    assert ambig.gregorian_date == date(2015, 5, 12)


def test_canonical_naming_and_custom_sanitization():
    auto_name = build_canonical_name(
        ec_year=2012,
        section_code="ENG",
        project_code="Adeday",
        document_type_code="BOQ",
        reference_number="004",
        fallback_seq="0001",
    )
    assert auto_name == "2012EC_ENG_ADEDAY_BOQ_004"

    assert sanitize_canonical_name("2012EC Adeday Contract Final.pdf") == "2012EC_Adeday_Contract_Final"
    with pytest.raises(HTTPException):
        sanitize_canonical_name("  ///  ")
