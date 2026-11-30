export const CURRENCIES = ["VND", "USD", "EUR"] as const;
export type Currency = (typeof CURRENCIES)[number];
export const MAX_AMOUNT = 999_999_999_999;

const MINOR_UNITS: Readonly<Record<Currency, number>> = { VND: 0, USD: 2, EUR: 2 };
const CURRENCY_SYMBOL: Readonly<Record<Currency, string>> = { VND: "₫", USD: "$", EUR: "€" };
const CURRENCY_POSITION: Readonly<Record<Currency, "before" | "after">> = { VND: "after", USD: "before", EUR: "before" };

export function minorUnits(currency: Currency): number {
  return MINOR_UNITS[currency];
}

export function isMoneyAmount(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0 && value <= MAX_AMOUNT;
}

function assertMinorUnits(amount: number): void {
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_AMOUNT) {
    throw new RangeError("Money must be a non-negative safe integer within the supported limit.");
  }
}

function groupedInteger(value: string, locale: string): string {
  const separator = new Intl.NumberFormat(locale).formatToParts(1000).find(part => part.type === "group")?.value ?? ",";
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}

function decimalSeparator(locale: string): string {
  return new Intl.NumberFormat(locale).formatToParts(1.1).find(part => part.type === "decimal")?.value ?? ".";
}

/** Format exact minor units without converting the amount through floating-point arithmetic. */
export function formatMoney(amount: number, currency: Currency, locale: string): string {
  assertMinorUnits(amount);
  const digits = minorUnits(currency);
  const scale = 10 ** digits;
  const whole = Math.trunc(amount / scale);
  const fraction = amount % scale;
  const symbol = CURRENCY_SYMBOL[currency];
  if (digits === 0) {
    const number = groupedInteger(String(whole), locale);
    return CURRENCY_POSITION[currency] === "after" ? `${number}${symbol}` : `${symbol}${number}`;
  }
  const number = `${groupedInteger(String(whole), locale)}${decimalSeparator(locale)}${String(fraction).padStart(digits, "0")}`;
  return CURRENCY_POSITION[currency] === "after" ? `${number} ${symbol}` : `${symbol}${number}`;
}

/** Parse a plain major-unit text field to integer minor units, rejecting rounding or overflow. */
export function majorToMinor(text: string, currency: Currency): number | null {
  const value = text.trim();
  const digits = minorUnits(currency);
  const pattern = digits === 0 ? /^(?:0|[1-9]\d*)$/ : new RegExp(`^(?:0|[1-9]\\d*)(?:\\.(\\d{1,${digits}}))?$`);
  if (!pattern.test(value)) return null;
  const [wholeText, fractionText = ""] = value.split(".");
  const whole = Number(wholeText);
  const fraction = digits === 0 ? 0 : Number(fractionText.padEnd(digits, "0"));
  const amount = whole * (10 ** digits) + fraction;
  return isMoneyAmount(amount) ? amount : null;
}
