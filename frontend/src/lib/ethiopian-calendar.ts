export const ETHIOPIAN_MONTHS_EN = [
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
] as const;

export const ETHIOPIAN_MONTHS_AM = [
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
] as const;

const EC_EPOCH = 1723856;

export function isEthiopianLeapYear(yearEc: number): boolean {
  return (yearEc + 1) % 4 === 0;
}

export function maxDaysInEthiopianMonth(yearEc: number, monthEc: number): number {
  if (monthEc < 1 || monthEc > 13) return 30;
  if (monthEc <= 12) return 30;
  return isEthiopianLeapYear(yearEc) ? 6 : 5;
}

export function ethiopianToJdn(yearEc: number, monthEc: number, dayEc: number): number {
  return (
    EC_EPOCH +
    365 +
    365 * (yearEc - 1) +
    Math.floor(yearEc / 4) +
    30 * monthEc +
    dayEc -
    31
  );
}

export function jdnToEthiopian(jdn: number): { year: number; month: number; day: number } {
  const r = (jdn - EC_EPOCH) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  const year =
    4 * Math.floor((jdn - EC_EPOCH) / 1461) +
    Math.floor(r / 365) -
    Math.floor(r / 1460);
  const month = Math.floor(n / 30) + 1;
  const day = (n % 30) + 1;
  return { year, month, day };
}

export function gregorianToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

export function jdnToGregorian(jdn: number): string {
  const a = jdn + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  const day = e - Math.floor((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * Math.floor(m / 10);
  const year = 100 * b + d - 4800 + Math.floor(m / 10);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function ecToGregorianIso(yearEc: number, monthEc: number, dayEc: number): string | null {
  if (!yearEc || !monthEc || !dayEc) return null;
  const maxDay = maxDaysInEthiopianMonth(yearEc, monthEc);
  if (monthEc < 1 || monthEc > 13 || dayEc < 1 || dayEc > maxDay) return null;
  return jdnToGregorian(ethiopianToJdn(yearEc, monthEc, dayEc));
}

export function gregorianIsoToEc(
  isoDate: string
): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return jdnToEthiopian(gregorianToJdn(year, month, day));
}

export function formatEcDisplay(
  yearEc: number,
  monthEc: number | null,
  dayEc: number | null
): string {
  if (monthEc && dayEc) {
    const mEn = ETHIOPIAN_MONTHS_EN[monthEc - 1] || String(monthEc);
    return `${String(dayEc).padStart(2, "0")} ${mEn} ${yearEc} E.C.`;
  }
  if (monthEc) {
    const mEn = ETHIOPIAN_MONTHS_EN[monthEc - 1] || String(monthEc);
    return `${mEn} ${yearEc} E.C.`;
  }
  return `${yearEc} E.C.`;
}

export function ecYearGregorianRange(yearEc: number): string {
  const start = ecToGregorianIso(yearEc, 1, 1);
  const endDay = maxDaysInEthiopianMonth(yearEc, 13);
  const end = ecToGregorianIso(yearEc, 13, endDay);
  if (!start || !end) return "";
  return `${start} to ${end}`;
}
