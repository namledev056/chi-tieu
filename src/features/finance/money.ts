const fmt = new Intl.NumberFormat("vi-VN");
const compact = new Intl.NumberFormat("vi-VN", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** Amounts are always stored as integer VND. */
export const formatVND = (n: number) => `${fmt.format(n)} ₫`;
export const formatCompact = (n: number) => compact.format(n);

export function parseAmount(input: string): number {
  const digits = input.replace(/\D/g, "");
  if (!digits) return 0;
  return Math.min(Number(digits), 999_999_999_999);
}

/** Reformat input while typing: "150000" -> "150.000" */
export function formatAmountInput(input: string): string {
  const n = parseAmount(input);
  return n ? fmt.format(n) : "";
}

/** Short amounts for chart axes and labels: "450k", "3,2tr", "1,5 tỷ" / "450K", "3.2M", "1.5B". */
export function formatShort(n: number, lang: "vi" | "en"): string {
  const num = (v: number) =>
    new Intl.NumberFormat(lang === "vi" ? "vi-VN" : "en-US", { maximumFractionDigits: v < 10 ? 1 : 0 }).format(v);
  const units: [number, string, string][] = [
    [1e9, " tỷ", "B"],
    [1e6, "tr", "M"],
    [1e3, "k", "K"],
  ];
  for (const [size, vi, en] of units) if (Math.abs(n) >= size) return num(n / size) + (lang === "vi" ? vi : en);
  return num(n);
}
