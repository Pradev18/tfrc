/** Integer minor-unit helpers for QAR (1 QAR = 100 dirhams). */

export function toMinorUnits(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

export function fromMinorUnits(minor: number): number {
  return minor / 100;
}

export function formatMinorQar(minor: number, currency = "QAR"): string {
  return `${currency} ${fromMinorUnits(minor).toFixed(2)}`;
}

export function multiplyMinor(unitMinor: number, quantity: number): number {
  return unitMinor * Math.max(0, Math.trunc(quantity));
}
