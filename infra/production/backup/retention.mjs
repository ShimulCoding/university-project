// Backup retention: keep the newest 14 daily backups plus the newest backup in
// each of the last 8 ISO weeks (counting the current week). Everything else with
// a backup name expires. Names: mu-YYYY-MM-DD.tar.age. Other names are ignored.
// CLI: node retention.mjs < names.txt   (prints expired names, one per line)
import { pathToFileURL } from "node:url";

const PATTERN = /^mu-(\d{4})-(\d{2})-(\d{2})\.tar\.age$/;
const KEEP_DAILY = 14;
const KEEP_WEEKS = 8;
const DAY = 86_400_000;

function parseDate(name) {
  const match = PATTERN.exec(name);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === `${match[1]}-${match[2]}-${match[3]}` ? date : null;
}

/** Monday (UTC midnight, ms) of the ISO week containing `date`. */
function isoWeekStart(date) {
  const day = (date.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - day * DAY;
}

/** @param {string[]} names @param {Date} now @returns {string[]} names to delete */
export function selectExpired(names, now) {
  const backups = names
    .map((name) => ({ name, date: parseDate(name) }))
    .filter((backup) => backup.date !== null)
    .sort((a, b) => b.date - a.date || (a.name < b.name ? 1 : -1));

  const keep = new Set(backups.slice(0, KEEP_DAILY).map((backup) => backup.name));
  const oldestWeek = isoWeekStart(now) - (KEEP_WEEKS - 1) * 7 * DAY;
  const weeksSeen = new Set();
  for (const backup of backups) {
    const week = isoWeekStart(backup.date);
    if (week < oldestWeek || weeksSeen.has(week)) continue;
    weeksSeen.add(week);
    keep.add(backup.name);
  }
  return backups.filter((backup) => !keep.has(backup.name)).map((backup) => backup.name);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = await new Promise((resolve) => {
    let text = "";
    process.stdin.setEncoding("utf8").on("data", (chunk) => (text += chunk)).on("end", () => resolve(text));
  });
  for (const name of selectExpired(input.split(/\r?\n/).filter(Boolean), new Date())) console.log(name);
}
