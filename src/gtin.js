// GTIN (EAN/UPC) cleaning and check-digit validation.
// Pure functions, no network. Supported lengths: GTIN-8, GTIN-12 (UPC-A),
// GTIN-13 (EAN-13) and GTIN-14.

export const GTIN_LENGTHS = [8, 12, 13, 14];

/** Keep only digits: "4006 3813-3393 1" -> "4006381333931". */
export function cleanGtin(value) {
  if (value === null || value === undefined) return '';
  // Numbers can lose leading zeros in spreadsheets; we can only use what we got.
  return String(value).replace(/\D/g, '');
}

/**
 * Expected check digit for the data digits (all digits except the last).
 * Weights alternate 3, 1, 3, 1... starting with 3 for the digit immediately
 * to the left of the check digit (GS1 rule, same for all GTIN lengths).
 */
export function gtinCheckDigit(dataDigits) {
  let sum = 0;
  let weight = 3;
  for (let i = dataDigits.length - 1; i >= 0; i -= 1) {
    sum += Number(dataDigits[i]) * weight;
    weight = weight === 3 ? 1 : 3;
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * Validate a GTIN value.
 * Returns { gtin, valid, reason } where reason is one of:
 * 'ok' | 'empty' | 'bad-length' | 'bad-check-digit'.
 */
export function validateGtin(value) {
  const gtin = cleanGtin(value);
  if (!gtin) return { gtin: '', valid: false, reason: 'empty' };
  if (!GTIN_LENGTHS.includes(gtin.length)) {
    return { gtin, valid: false, reason: 'bad-length' };
  }
  const expected = gtinCheckDigit(gtin.slice(0, -1));
  const actual = Number(gtin[gtin.length - 1]);
  if (expected !== actual) {
    return { gtin, valid: false, reason: 'bad-check-digit', expectedCheckDigit: expected };
  }
  return { gtin, valid: true, reason: 'ok' };
}
