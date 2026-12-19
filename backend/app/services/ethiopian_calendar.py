"""Exact offline bidirectional Ethiopian <-> Gregorian calendar converter via JDN arithmetic."""

from datetime import date

ETHIOPIAN_MONTHS_EN = [
    "Meskerem",
    "Tikimt",
    "Hidar",
    "Tahsas",
    "Tir",
    "Yekatit",
    "Megabit",
    "Miazia",
    "Ginbot",
    "Sene",
    "Hamle",
    "Nehase",
    "Pagume",
]

ETHIOPIAN_MONTHS_AM = [
    "መስከረም",
    "ጥቅምት",
    "ህዳር",
    "ታህሳስ",
    "ጥር",
    "የካቲት",
    "መጋቢት",
    "ሚያዝያ",
    "ግንቦት",
    "ሰኔ",
    "ሐምሌ",
    "ነሐሴ",
    "ጳጉሜ",
]

_EC_EPOCH = 1723856  # Julian Day Number offset for Amete Mihret


def is_ethiopian_leap_year(year_ec: int) -> bool:
    """In the Ethiopian calendar, year Y is a leap year (6 days in Pagume) iff (Y + 1) % 4 == 0."""
    return (year_ec + 1) % 4 == 0


def max_days_in_ethiopian_month(year_ec: int, month_ec: int) -> int:
    if month_ec < 1 or month_ec > 13:
        raise ValueError("Ethiopian month must be between 1 and 13.")
    if month_ec <= 12:
        return 30
    return 6 if is_ethiopian_leap_year(year_ec) else 5


def ethiopian_to_jdn(year_ec: int, month_ec: int, day_ec: int) -> int:
    max_day = max_days_in_ethiopian_month(year_ec, month_ec)
    if day_ec < 1 or day_ec > max_day:
        raise ValueError(f"Ethiopian day must be between 1 and {max_day} for month {month_ec}/{year_ec}.")
    return _EC_EPOCH + 365 + 365 * (year_ec - 1) + (year_ec // 4) + 30 * month_ec + day_ec - 31


def jdn_to_ethiopian(jdn: int) -> tuple[int, int, int]:
    r = (jdn - _EC_EPOCH) % 1461
    n = (r % 365) + 365 * (r // 1460)
    year_ec = 4 * ((jdn - _EC_EPOCH) // 1461) + (r // 365) - (r // 1460)
    month_ec = (n // 30) + 1
    day_ec = (n % 30) + 1
    return year_ec, month_ec, day_ec


def gregorian_to_jdn(year: int, month: int, day: int) -> int:
    a = (14 - month) // 12
    y = year + 4800 - a
    m = month + 12 * a - 3
    return day + ((153 * m + 2) // 5) + 365 * y + (y // 4) - (y // 100) + (y // 400) - 32045


def jdn_to_gregorian(jdn: int) -> date:
    a = jdn + 32044
    b = (4 * a + 3) // 146097
    c = a - (146097 * b) // 4
    d = (4 * c + 3) // 1461
    e = c - (1461 * d) // 4
    m = (5 * e + 2) // 153
    day = e - ((153 * m + 2) // 5) + 1
    month = m + 3 - 12 * (m // 10)
    year = 100 * b + d - 4800 + (m // 10)
    return date(year, month, day)


def ec_to_gregorian(year_ec: int, month_ec: int, day_ec: int) -> date:
    """Convert an exact Ethiopian Calendar date (Y, M, D) to a Gregorian date."""
    return jdn_to_gregorian(ethiopian_to_jdn(year_ec, month_ec, day_ec))


def gregorian_to_ec(greg_date: date) -> tuple[int, int, int]:
    """Convert a Gregorian date to (year_ec, month_ec, day_ec)."""
    return jdn_to_ethiopian(gregorian_to_jdn(greg_date.year, greg_date.month, greg_date.day))


def format_ec_date(year_ec: int, month_ec: int | None = None, day_ec: int | None = None) -> str:
    if month_ec and day_ec:
        m_name = ETHIOPIAN_MONTHS_EN[month_ec - 1]
        return f"{day_ec:02d} {m_name} {year_ec} E.C. ({day_ec:02d}/{month_ec:02d}/{year_ec})"
    if month_ec:
        m_name = ETHIOPIAN_MONTHS_EN[month_ec - 1]
        return f"{m_name} {year_ec} E.C."
    return f"{year_ec} E.C."
