// SPDX-License-Identifier: Apache-2.0
/**
 * Minimal, display-only iCalendar reader: extract the first VEVENT of an .ics
 * attachment so the reader can show an invitation card. No RSVP/iTIP logic lives
 * here; the card never sends anything (the original mail links stay untouched).
 */

export interface MailCalendarInviteData {
  summary: string;
  /** UTC ISO timestamps (already converted with the declared TZID when present). */
  startIso: string;
  endIso: string;
  allDay: boolean;
  location: string;
  organizer: string;
}

const DURATION_RE = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;
const DATE_ONLY_RE = /^(\d{4})(\d{2})(\d{2})$/;
const DATE_TIME_RE = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/;

/** Unfold RFC 5545 folded lines (continuation starts with a space or tab). */
function unfoldLines(text: string): string[] {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if (/^[ \t]/.test(line) && out.length > 0) out[out.length - 1] += line.slice(1);
    else out.push(line);
  }
  return out;
}

/** Split "PROP;PARAM=...:VALUE" into its upper-case name, raw params and value. */
function splitProperty(
  line: string,
): { name: string; params: Record<string, string>; value: string } | null {
  const separator = line.indexOf(":");
  if (separator < 0) return null;
  const head = line.slice(0, separator);
  const value = line.slice(separator + 1);
  const parts = head.split(";");
  const name = (parts[0] ?? "").toUpperCase();
  const params: Record<string, string> = {};
  for (const part of parts.slice(1)) {
    const equals = part.indexOf("=");
    if (equals < 0) continue;
    params[part.slice(0, equals).toUpperCase()] = part.slice(equals + 1);
  }
  return { name, params, value };
}

function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_match, char: string) =>
    char === "n" || char === "N" ? "\n" : char,
  );
}

function timezoneOffsetMinutes(tzid: string): number | null {
  const value = tzid.toUpperCase();
  if (!value) return null;
  if (value.includes("SHANGHAI") || value.includes("CHONGQING") || value.includes("BEIJING")) {
    return 8 * 60;
  }
  if (value === "UTC" || value === "GMT" || value === "Z") return 0;
  return null;
}

/** Parse DTSTART/DTEND; returns null when the value cannot be interpreted safely. */
export function parseCalendarDate(
  value: string,
  params: Record<string, string> = {},
): { iso: string; allDay: boolean } | null {
  const cleaned = value.trim();
  const dateOnly = DATE_ONLY_RE.exec(cleaned);
  if (dateOnly) {
    return { iso: `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}T00:00:00Z`, allDay: true };
  }
  const match = DATE_TIME_RE.exec(cleaned);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, utc] = match;
  const numbers = [year, month, day, hour, minute, second].map(Number);
  if (utc) {
    return {
      iso: new Date(
        Date.UTC(numbers[0], numbers[1] - 1, numbers[2], numbers[3], numbers[4], numbers[5]),
      ).toISOString(),
      allDay: false,
    };
  }
  const offset = timezoneOffsetMinutes(params.TZID ?? "");
  if (offset !== null) {
    return {
      iso: new Date(
        Date.UTC(numbers[0], numbers[1] - 1, numbers[2], numbers[3], numbers[4], numbers[5]) -
          offset * 60_000,
      ).toISOString(),
      allDay: false,
    };
  }
  // Floating time: treat it as the device's local wall clock.
  return {
    iso: new Date(
      numbers[0],
      numbers[1] - 1,
      numbers[2],
      numbers[3],
      numbers[4],
      numbers[5],
    ).toISOString(),
    allDay: false,
  };
}

function addDuration(iso: string, duration: string): string | null {
  const match = DURATION_RE.exec(duration.trim().toUpperCase());
  if (!match) return null;
  const [, days = "0", hours = "0", minutes = "0", seconds = "0"] = match;
  const base = Date.parse(iso);
  if (Number.isNaN(base)) return null;
  const delta =
    Number(days) * 86_400_000 +
    Number(hours) * 3_600_000 +
    Number(minutes) * 60_000 +
    Number(seconds) * 1_000;
  return new Date(base + delta).toISOString();
}

/** Read the first VEVENT of an iCalendar payload; returns null when nothing usable exists. */
export function parseCalendarInvite(text: string): MailCalendarInviteData | null {
  if (!text || !/BEGIN:VCALENDAR/i.test(text)) return null;
  const lines = unfoldLines(text);
  const start = lines.findIndex((line) => /^BEGIN:VEVENT/i.test(line));
  const end = lines.findIndex((line, index) => index > start && /^END:VEVENT/i.test(line));
  if (start < 0 || end < 0) return null;

  let summary = "";
  let location = "";
  let organizer = "";
  let startIso: string | null = null;
  let endIso: string | null = null;
  let allDay = false;
  let duration = "";

  for (const line of lines.slice(start + 1, end)) {
    const property = splitProperty(line);
    if (!property) continue;
    switch (property.name) {
      case "SUMMARY":
        summary = unescapeText(property.value).trim();
        break;
      case "LOCATION":
        location = unescapeText(property.value).trim();
        break;
      case "ORGANIZER": {
        const commonName = unescapeText(property.params.CN ?? "").trim();
        const address = property.value.replace(/^mailto:/i, "").trim();
        organizer = commonName || address;
        break;
      }
      case "DTSTART": {
        const parsed = parseCalendarDate(property.value, property.params);
        if (parsed) {
          startIso = parsed.iso;
          allDay = parsed.allDay;
        }
        break;
      }
      case "DTEND": {
        const parsed = parseCalendarDate(property.value, property.params);
        if (parsed) endIso = parsed.iso;
        break;
      }
      case "DURATION":
        duration = property.value;
        break;
      default:
        break;
    }
  }

  if (!startIso) return null;
  if (!endIso && duration) endIso = addDuration(startIso, duration);
  return {
    summary,
    startIso,
    endIso: endIso ?? startIso,
    allDay,
    location,
    organizer,
  };
}
