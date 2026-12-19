"""Extract candidate dates from English and Amharic OCR text with bidirectional E.C. <-> G.C. conversion."""

import re
from dataclasses import dataclass
from datetime import date

from app.services.ethiopian_calendar import (
    ETHIOPIAN_MONTHS_EN,
    ec_to_gregorian,
    gregorian_to_ec,
)


@dataclass(frozen=True)
class DetectedDateCandidate:
    raw_text: str
    calendar: str  # "EC" | "GC" | "AMBIGUOUS"
    ec_year: int | None
    ec_month: int | None
    ec_day: int | None
    gregorian_date: date | None
    display_label: str


_AMHARIC_MONTH_MAP: dict[str, int] = {
    "መስከረም": 1,
    "ጥቅምት": 2,
    "ህዳር": 3,
    "ኅዳር": 3,
    "ታህሳስ": 4,
    "ታኅሣሥ": 4,
    "ታኅሳስ": 4,
    "ጥር": 5,
    "የካቲት": 6,
    "መጋቢት": 7,
    "ሚያዝያ": 8,
    "ሚያዚያ": 8,
    "ግንቦት": 9,
    "ሰኔ": 10,
    "ሐምሌ": 11,
    "ሀምሌ": 11,
    "ነሐሴ": 12,
    "ነሀሴ": 12,
    "ጳጉሜ": 13,
    "ጳጉሜን": 13,
    "ጳጕሜ": 13,
    "ጳጕሜን": 13,
}

_EC_MONTH_EN_MAP: dict[str, int] = {
    name.lower(): idx for idx, name in enumerate(ETHIOPIAN_MONTHS_EN, start=1)
}
_EC_MONTH_EN_MAP.update(
    {
        "tikmt": 2,
        "hidar": 3,
        "tahsas": 4,
        "tir": 5,
        "yekatit": 6,
        "megabit": 7,
        "miyazia": 8,
        "miazia": 8,
        "ginbot": 9,
        "sene": 10,
        "hamle": 11,
        "nehase": 12,
        "pagume": 13,
        "pagumen": 13,
    }
)

_GC_MONTH_MAP: dict[str, int] = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}


def _try_ec(year: int, month: int, day: int, raw: str) -> DetectedDateCandidate | None:
    if not (1950 <= year <= 2100):
        return None
    try:
        gc = ec_to_gregorian(year, month, day)
    except ValueError:
        return None
    m_name = ETHIOPIAN_MONTHS_EN[month - 1]
    return DetectedDateCandidate(
        raw_text=raw.strip(),
        calendar="EC",
        ec_year=year,
        ec_month=month,
        ec_day=day,
        gregorian_date=gc,
        display_label=f"{day:02d} {m_name} {year} E.C. (= {gc.isoformat()} G.C.)",
    )


def _try_gc(year: int, month: int, day: int, raw: str) -> DetectedDateCandidate | None:
    if not (1950 <= year <= 2100):
        return None
    try:
        gc = date(year, month, day)
    except ValueError:
        return None
    ec_y, ec_m, ec_d = gregorian_to_ec(gc)
    m_name = ETHIOPIAN_MONTHS_EN[ec_m - 1]
    return DetectedDateCandidate(
        raw_text=raw.strip(),
        calendar="GC",
        ec_year=ec_y,
        ec_month=ec_m,
        ec_day=ec_d,
        gregorian_date=gc,
        display_label=f"{gc.isoformat()} G.C. (= {ec_d:02d} {m_name} {ec_y} E.C.)",
    )


def extract_candidate_dates(text: str | None, max_results: int = 6) -> list[DetectedDateCandidate]:
    """Scan OCR text for Amharic and English dates and return deduplicated candidates."""
    if not text or not text.strip():
        return []

    candidates: list[DetectedDateCandidate] = []
    seen_keys: set[tuple[str, int | None, int | None, int | None, str | None]] = set()

    def _add(cand: DetectedDateCandidate | None) -> None:
        if not cand or len(candidates) >= max_results:
            return
        key = (
            cand.calendar,
            cand.ec_year,
            cand.ec_month,
            cand.ec_day,
            cand.gregorian_date.isoformat() if cand.gregorian_date else None,
        )
        if key not in seen_keys:
            seen_keys.add(key)
            candidates.append(cand)

    # 1. Amharic month name dates: e.g. "ታህሳስ 10 ቀን 2019 ዓ.ም" or "መስከረም 1/2016"
    am_months_pattern = "|".join(sorted(_AMHARIC_MONTH_MAP.keys(), key=len, reverse=True))
    am_regex = re.compile(
        rf"({am_months_pattern})\s+(\d{{1,2}})(?:\s*ቀን)?(?:\s*[/,\- ]\s*|\s+)(\d{{4}})(?:\s*(?:ዓ\.ም\.?|ዓ/ም|E\.?C\.?))?"
    )
    for m in am_regex.finditer(text):
        month_num = _AMHARIC_MONTH_MAP.get(m.group(1))
        if month_num:
            _add(_try_ec(int(m.group(3)), month_num, int(m.group(2)), m.group(0)))

    # 2. English-spelled Ethiopian months: e.g. "10 Tahsas 2019" or "Tahsas 10, 2019 E.C."
    ec_en_pattern = "|".join(sorted(_EC_MONTH_EN_MAP.keys(), key=len, reverse=True))
    ec_en_dmy = re.compile(
        rf"\b(\d{{1,2}})\s+({ec_en_pattern})[,\s]+(\d{{4}})(?:\s*E\.?C\.?)?\b",
        re.IGNORECASE,
    )
    for m in ec_en_dmy.finditer(text):
        month_num = _EC_MONTH_EN_MAP.get(m.group(2).lower())
        if month_num:
            _add(_try_ec(int(m.group(3)), month_num, int(m.group(1)), m.group(0)))

    ec_en_mdy = re.compile(
        rf"\b({ec_en_pattern})\s+(\d{{1,2}})[,\s]+(\d{{4}})(?:\s*E\.?C\.?)?\b",
        re.IGNORECASE,
    )
    for m in ec_en_mdy.finditer(text):
        month_num = _EC_MONTH_EN_MAP.get(m.group(1).lower())
        if month_num:
            _add(_try_ec(int(m.group(3)), month_num, int(m.group(2)), m.group(0)))

    # 3. Gregorian English month names: e.g. "19 Dec 2026" or "December 19, 2026"
    gc_pattern = "|".join(sorted(_GC_MONTH_MAP.keys(), key=len, reverse=True))
    gc_dmy = re.compile(
        rf"\b(\d{{1,2}})[\s\-]+({gc_pattern})[,\s\-]+(\d{{4}})\b",
        re.IGNORECASE,
    )
    for m in gc_dmy.finditer(text):
        month_num = _GC_MONTH_MAP.get(m.group(2).lower())
        if month_num:
            _add(_try_gc(int(m.group(3)), month_num, int(m.group(1)), m.group(0)))

    gc_mdy = re.compile(
        rf"\b({gc_pattern})\s+(\d{{1,2}})[,\s]+(\d{{4}})\b",
        re.IGNORECASE,
    )
    for m in gc_mdy.finditer(text):
        month_num = _GC_MONTH_MAP.get(m.group(1).lower())
        if month_num:
            _add(_try_gc(int(m.group(3)), month_num, int(m.group(2)), m.group(0)))

    # 4. ISO dates YYYY-MM-DD (treated as Gregorian when >= 1995)
    iso_regex = re.compile(r"\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b")
    for m in iso_regex.finditer(text):
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if y >= 2020:
            _add(_try_gc(y, mo, d, m.group(0)))
        elif 1995 <= y <= 2019:
            _add(_try_ec(y, mo, d, m.group(0)))

    # 5. Numeric DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY with optional E.C. / ዓ.ም / G.C. marker
    num_regex = re.compile(
        r"\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})(?:\s*(ዓ\.ም\.?|ዓ/ም|E\.?C\.?|G\.?C\.?))?"
    )
    for m in num_regex.finditer(text):
        d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        marker = (m.group(4) or "").upper()
        if "E" in marker or "ዓ" in marker:
            _add(_try_ec(y, mo, d, m.group(0)))
        elif "G" in marker or y >= 2020:
            _add(_try_gc(y, mo, d, m.group(0)))
        elif 1995 <= y <= 2019:
            # Numeric date in overlap window without marker -> mark AMBIGUOUS with both interpretations
            cand = _try_ec(y, mo, d, m.group(0))
            if cand:
                try:
                    gc_literal: date | None = date(y, mo, d)
                except ValueError:
                    gc_literal = None
                _add(
                    DetectedDateCandidate(
                        raw_text=cand.raw_text,
                        calendar="AMBIGUOUS",
                        ec_year=cand.ec_year,
                        ec_month=cand.ec_month,
                        ec_day=cand.ec_day,
                        gregorian_date=gc_literal,
                        display_label=f"{cand.raw_text} (Ambiguous — confirm E.C. or G.C.)",
                    )
                )

    return candidates
