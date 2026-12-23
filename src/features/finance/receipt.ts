import type { TxType } from "./db";

/**
 * Guess a transaction from the text OCR read off a receipt or a banking-app transfer screenshot.
 * Pure string work (no DOM), so it runs anywhere and is easy to test. OCR text is noisy and often
 * loses Vietnamese diacritics, so all matching is done on lowercase text without accents.
 */

export type CategoryHint =
  | "food"
  | "transport"
  | "bills"
  | "shopping"
  | "entertainment"
  | "health"
  | "education"
  | "salary";

/** Index of each hint in DEFAULT_CATEGORIES (db.ts), whose ids are default-<index>. */
export const HINT_TO_DEFAULT_INDEX: Record<CategoryHint, number> = {
  food: 0,
  transport: 1,
  bills: 3,
  shopping: 4,
  entertainment: 5,
  health: 6,
  education: 7,
  salary: 9,
};

export interface ReceiptGuess {
  type: TxType;
  /** Integer VND; 0 when no amount was found. */
  amount: number;
  /** YYYY-MM-DD, when the image shows a plausible date. */
  date?: string;
  note: string;
  category?: CategoryHint;
}

/** Lowercase, no diacritics, đ → d. */
export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase();

const has = (text: string, words: string[]) => words.some((w) => text.includes(w));

const TOTAL_WORDS = [
  "tong cong",
  "tong tien",
  "tong thanh toan",
  "tong so tien",
  "thanh tien",
  "can thanh toan",
  "khach phai tra",
  "phai thanh toan",
  "so tien",
  "tien chuyen",
  "grand total",
  "total",
  "amount",
];
/** Amounts on these lines are not the total (cash given, change, discounts, tax, fees). */
const NOT_TOTAL_WORDS = [
  "tien mat",
  "tien khach dua",
  "khach dua",
  "tien thua",
  "tra lai",
  "giam gia",
  "chiet khau",
  "khuyen mai",
  "vat",
  "thue",
  "phi giao dich",
  "so du",
  "balance",
  "so tai khoan",
  "stk",
  "ma giao dich",
  "so tham chieu",
  "hotline",
  "dien thoai",
  "sdt",
  "tel",
];
const INCOME_WORDS = ["nhan tien", "tien vao", "ghi co", "da nhan", "ban nhan duoc", "nhan duoc", "received"];
const EXPENSE_WORDS = [
  "chuyen tien thanh cong",
  "chuyen khoan thanh cong",
  "giao dich thanh cong",
  "thanh toan thanh cong",
  "da chuyen",
  "hoa don",
  "tong cong",
  "thanh tien",
];
const NOTE_LABELS = ["noi dung chuyen khoan", "noi dung", "loi nhan", "dien giai", "message", "description"];
const RECIPIENT_LABELS = ["ten nguoi nhan", "nguoi nhan", "ten tai khoan nhan", "chuyen den", "den tai khoan", "beneficiary"];
/** Generic receipt headings that are not the store's name. */
const GENERIC_HEADINGS = ["hoa don", "phieu thanh toan", "phieu tinh tien", "bien lai", "receipt", "invoice", "bill"];

const HINT_WORDS: [CategoryHint, string[]][] = [
  ["salary", ["luong thang", "tien luong", "salary", "payroll"]],
  // Food before transport so "grabfood" isn't a ride.
  [
    "food",
    [
      "grabfood",
      "shopeefood",
      "baemin",
      "ca phe",
      "cafe",
      "coffee",
      "tra sua",
      "highlands",
      "phuc long",
      "starbucks",
      "kfc",
      "lotteria",
      "jollibee",
      "pizza",
      "nha hang",
      "quan an",
      "pho ",
      "bun ",
      "com tam",
      "banh mi",
      "an uong",
    ],
  ],
  ["transport", ["grab", "xanh sm", "taxi", "be group", "xang", "petrolimex", "gui xe", "ve xe", "vetc", "epass"]],
  ["bills", ["tien dien", "evn", "tien nuoc", "cap nuoc", "internet", "cuoc vien thong", "fpt telecom", "vnpt", "truyen hinh"]],
  ["health", ["nha thuoc", "pharmacity", "long chau", "an khang", "benh vien", "phong kham", "nha khoa"]],
  ["education", ["hoc phi", "fahasa", "nha sach", "khoa hoc"]],
  ["entertainment", ["cgv", "lotte cinema", "galaxy cinema", "bhd", "ve xem phim", "netflix", "spotify"]],
  [
    "shopping",
    [
      "sieu thi",
      "winmart",
      "bach hoa xanh",
      "coopmart",
      "co.op",
      "aeon",
      "lotte mart",
      "go!",
      "big c",
      "circle k",
      "gs25",
      "family mart",
      "ministop",
      "7-eleven",
      "shopee",
      "lazada",
      "tiki",
    ],
  ],
];

const MAX_AMOUNT = 99_999_999_999;
const DATE_RE = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b|\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g;
const TIME_RE = /\b\d{1,2}:\d{2}(?::\d{2})?\b/g;
/** 1.250.000 / 1,250,000 / 1 250 000 / 1250000, optional sign and currency. */
const MONEY_RE = /([+\-−]\s?)?(?<!\d)(\d{1,3}(?:[.,\s]\d{3})+|\d{3,12})(?!\d)(?:[.,]\d{1,2}(?!\d))?\s*(vnd|vnđ|đ|d\b|₫)?/gi;

const pad = (n: number) => String(n).padStart(2, "0");

function findDate(text: string, today: Date): string | undefined {
  const latest = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  for (const m of text.matchAll(DATE_RE)) {
    const [d, mo, yy] = m[1] ? [Number(m[1]), Number(m[2]), Number(m[3])] : [Number(m[6]), Number(m[5]), Number(m[4])];
    const y = yy < 100 ? yy + 2000 : yy;
    const date = new Date(y, mo - 1, d);
    if (date.getMonth() !== mo - 1 || date.getDate() !== d) continue; // 31/02 and friends
    if (date > latest || y < today.getFullYear() - 5) continue;
    return `${y}-${pad(mo)}-${pad(d)}`;
  }
  return undefined;
}

interface Candidate {
  value: number;
  sign: "+" | "-" | "";
  score: number;
}

function amountCandidates(lines: string[]): Candidate[] {
  const out: Candidate[] = [];
  lines.forEach((raw, i) => {
    const line = fold(raw).replace(DATE_RE, " ").replace(TIME_RE, " ");
    const prev = i > 0 ? fold(lines[i - 1]) : "";
    const total = has(line, TOTAL_WORDS);
    const notTotal = has(line, NOT_TOTAL_WORDS);
    // A label alone on the previous line ("Tổng cộng" / "450.000").
    const labelAbove = !total && has(prev, TOTAL_WORDS) && !/\d{3}/.test(prev);
    for (const m of line.matchAll(MONEY_RE)) {
      const [, signRaw, num, currency] = m;
      const grouped = /[.,\s]/.test(num);
      const value = Number(num.replace(/\D/g, ""));
      if (!value || value < 1000 || value > MAX_AMOUNT) continue;
      // Long plain digit runs are account, card or phone numbers, not money.
      if (!grouped && !currency && num.length >= 8) continue;
      const sign = signRaw ? (signRaw.trim() === "+" ? "+" : "-") : "";
      let score = 1;
      if (grouped) score += 2;
      if (currency) score += 2;
      if (sign) score += 3;
      if (total) score += 5;
      if (labelAbove) score += 4;
      if (notTotal) score -= 6;
      out.push({ value, sign, score });
    }
  });
  return out;
}

/** The value after "Label:" on the same line, or the next line when the label stands alone. */
function labelled(lines: string[], labels: string[]): string {
  for (let i = 0; i < lines.length; i++) {
    const folded = fold(lines[i]);
    const label = labels.find((l) => folded.includes(l));
    if (!label) continue;
    const at = folded.indexOf(label) + label.length;
    const rest = lines[i].slice(at).replace(/^[\s:：\-–]+/, "").trim();
    const value = rest || (lines[i + 1] ?? "").trim();
    if (value && /\p{L}/u.test(value)) return value;
  }
  return "";
}

function storeName(lines: string[]): string {
  for (const line of lines.slice(0, 6)) {
    const t = line.trim();
    const letters = (t.match(/\p{L}/gu) ?? []).length;
    if (letters < 3 || letters < t.length / 2) continue;
    if (has(fold(t), GENERIC_HEADINGS)) continue;
    return t;
  }
  return "";
}

export function parseReceipt(text: string, today = new Date()): ReceiptGuess {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const all = fold(lines.join("\n"));

  const best = amountCandidates(lines).sort((a, b) => b.score - a.score || b.value - a.value)[0];
  const amount = best && best.score > 0 ? best.value : 0;

  let type: TxType = "expense";
  if (best?.sign === "+") type = "income";
  else if (best?.sign === "-") type = "expense";
  else if (has(all, INCOME_WORDS) && !has(all, ["chuyen tien thanh cong", "chuyen khoan thanh cong", "da chuyen"]))
    type = "income";
  else if (has(all, EXPENSE_WORDS)) type = "expense";

  const content = labelled(lines, NOTE_LABELS);
  const recipient = labelled(lines, RECIPIENT_LABELS);
  const note = (content || recipient || storeName(lines)).slice(0, 80);

  const category = HINT_WORDS.find(([, words]) => has(all, words))?.[0];

  return {
    type: category === "salary" ? "income" : type,
    amount,
    date: findDate(lines.join("\n"), today),
    note,
    category: category === "salary" || type === "expense" ? category : undefined,
  };
}
