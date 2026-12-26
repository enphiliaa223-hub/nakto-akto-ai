/**
 * Extra verification for sensitive account changes.
 *
 * The owner chooses a short answer that only they should know (for example a
 * date). It is stored as a scrypt verifier, exactly like the password, so the
 * plaintext never reaches the database or logs. This is a second gate on top
 * of the current password, not a replacement for it.
 */

function pad(value: string): string {
  return value.padStart(2, "0");
}

/**
 * Accepts `YYYY-MM-DD`, `DD/MM/YYYY`, `DD-MM-YYYY`, or `DD.MM.YYYY` and
 * returns a canonical `YYYY-MM-DD` string. Ambiguous input is read day-first,
 * matching the Indonesian convention used in the UI. Invalid dates return null.
 */
export function normalizeVerificationAnswer(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  let year: string;
  let month: string;
  let day: string;

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (iso) {
    [, year, month, day] = iso;
  } else {
    const dayFirst = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/.exec(trimmed);
    if (!dayFirst) return null;
    [, day, month, year] = dayFirst;
  }

  const dayNumber = Number(day);
  const monthNumber = Number(month);
  const yearNumber = Number(year);

  if (
    !Number.isInteger(dayNumber) ||
    !Number.isInteger(monthNumber) ||
    !Number.isInteger(yearNumber) ||
    yearNumber < 1900 ||
    yearNumber > 2200 ||
    monthNumber < 1 ||
    monthNumber > 12 ||
    dayNumber < 1 ||
    dayNumber > 31
  ) {
    return null;
  }

  const candidate = new Date(
    Date.UTC(yearNumber, monthNumber - 1, dayNumber),
  );
  if (
    candidate.getUTCFullYear() !== yearNumber ||
    candidate.getUTCMonth() !== monthNumber - 1 ||
    candidate.getUTCDate() !== dayNumber
  ) {
    return null;
  }

  return `${year}-${pad(month)}-${pad(day)}`;
}
