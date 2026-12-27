import type { Response } from "express";

export const exportRowLimit = 20_000;

type Cell = string | null | undefined;

// Spreadsheet programs run cells that start like a formula. Student-supplied
// text must never do that, so such cells get a leading apostrophe.
function cell(value: Cell) {
  const text = (value ?? "").replace(/\0/g, "");
  const safe = /^\s*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCsv(header: string[], rows: Cell[][]) {
  // The byte order mark makes Excel read Bengali names correctly.
  return `\uFEFF${[header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}

// Excel turns 01711... into 1711... and 221-1-5 into a date. A leading tab keeps
// IDs, phone numbers and references exactly as written.
export function csvIdentifier(value: Cell) {
  if (!value) return "";
  return /^\d[\d\s./-]*$/.test(value) ? `\t${value}` : value;
}

export function csvMoney(value: { toFixed(digits: number): string } | null | undefined) {
  return value ? value.toFixed(2) : "";
}

const dhakaTime = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Dhaka", dateStyle: "short", timeStyle: "short" });
export function csvDate(value: Date | null | undefined) {
  return value ? dhakaTime.format(value) : "";
}

export function exportFileName(kind: string, slug: string, now = new Date()) {
  const safeSlug = slug.replace(/[^a-z0-9-]+/gi, "-").slice(0, 60);
  return `${kind}-${safeSlug}-${dhakaTime.format(now).slice(0, 10)}.csv`;
}

export function sendCsv(response: Response, file: { csv: string; fileName: string }) {
  response.status(200).set({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${file.fileName}"`,
    "Cache-Control": "no-store",
  }).send(file.csv);
}
