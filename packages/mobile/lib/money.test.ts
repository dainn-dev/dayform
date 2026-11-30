import { describe, expect, test } from "bun:test";
import { formatMoney, isMoneyAmount, majorToMinor, MAX_AMOUNT, minorUnits } from "./money";

describe("minorUnits", () => {
  test("dong has no fraction, dollars and euros have two digits", () => {
    expect(minorUnits("VND")).toBe(0);
    expect(minorUnits("USD")).toBe(2);
    expect(minorUnits("EUR")).toBe(2);
  });
});

describe("formatMoney", () => {
  test("groups dong with dots in Vietnamese and commas in English", () => {
    expect(formatMoney(45000, "VND", "vi-VN")).toBe("45.000₫");
    expect(formatMoney(45000, "VND", "en-US")).toBe("45,000₫");
    expect(formatMoney(1500000, "VND", "vi-VN")).toBe("1.500.000₫");
  });
  test("shows cents for dollars and euros", () => {
    expect(formatMoney(1250, "USD", "en-US")).toBe("$12.50");
    expect(formatMoney(5, "USD", "en-US")).toBe("$0.05");
    expect(formatMoney(100, "EUR", "en-US")).toBe("€1.00");
    expect(formatMoney(1250, "USD", "vi-VN")).toBe("$12,50");
  });
  test("stays exact for large values and has no negative zero", () => {
    expect(formatMoney(MAX_AMOUNT, "VND", "en-US")).toBe("999,999,999,999₫");
    expect(formatMoney(MAX_AMOUNT, "USD", "en-US")).toBe("$9,999,999,999.99");
    expect(formatMoney(0, "VND", "en-US")).toBe("0₫");
    expect(formatMoney(0, "USD", "en-US")).toBe("$0.00");
  });
  test("refuses fractional or negative minor-unit values", () => {
    expect(() => formatMoney(10.5, "VND", "en-US")).toThrow();
    expect(() => formatMoney(-1, "VND", "en-US")).toThrow();
  });
});

describe("isMoneyAmount", () => {
  test("accepts only positive integer minor units within the cap", () => {
    expect(isMoneyAmount(1)).toBe(true);
    expect(isMoneyAmount(MAX_AMOUNT)).toBe(true);
    expect(isMoneyAmount(0)).toBe(false);
    expect(isMoneyAmount(MAX_AMOUNT + 1)).toBe(false);
    expect(isMoneyAmount(1.5)).toBe(false);
    expect(isMoneyAmount(Number.NaN)).toBe(false);
  });
});

describe("majorToMinor", () => {
  test("converts decimal text without float error", () => {
    expect(majorToMinor("45000", "VND")).toBe(45000);
    expect(majorToMinor("12.50", "USD")).toBe(1250);
    expect(majorToMinor("0.29", "USD")).toBe(29);
    expect(majorToMinor("19.99", "USD")).toBe(1999);
    expect(majorToMinor("12", "EUR")).toBe(1200);
  });
  test("rejects excess fraction digits, malformed and too-large values", () => {
    expect(majorToMinor("12.505", "USD")).toBeNull();
    expect(majorToMinor("45000.5", "VND")).toBeNull();
    expect(majorToMinor("abc", "VND")).toBeNull();
    expect(majorToMinor("", "VND")).toBeNull();
    expect(majorToMinor("-5", "VND")).toBeNull();
    expect(majorToMinor("9999999999999", "VND")).toBeNull();
  });
});
