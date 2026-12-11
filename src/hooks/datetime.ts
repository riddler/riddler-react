// A datetime question's zone (ADR-0001, Decision 15, and its Note of
// 2026-12-11), shared by both bindings.
//
// riddler's `datetime` is an instant: `YYYY-MM-DDTHH:MM`, seconds where
// written, then `Z` or an offset `+HH:MM` or `-HH:MM`. A visitor picks a wall
// time. The wall time picked is sent with the offset the zone has at that
// wall time; a presented value, `min` and `max` are shown as the wall times
// they are in the same zone.
//
// The zone is the device's own, read from `Date`, unless the host passes
// both `timeZone` and `zoneOffset`: then `zoneOffset` answers the offset.
// Nothing here consults locale data. A wall time the device's zone skips or
// passes twice is read with the offset in force before the change, which is
// how `Date` reads a local time it is handed field by field.
//
// It is internal to the bindings: no entry point exports it.

/** A host's zone: its name and the function that answers its offset at a wall time. */
export interface HostZone {
  readonly timeZone: string;
  readonly zoneOffset: (wallTime: string, timeZone: string) => number;
}

const instantShape = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})$/;
// A browser may write a whole second's fraction, `.000`, which is dropped:
// riddler's datetime carries none.
const wallShape = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.0+)?)?$/;

/** The host's zone where both of its options are given; null for the device's own. */
export function hostZone(
  timeZone: string | undefined,
  zoneOffset: ((wallTime: string, timeZone: string) => number) | undefined,
): HostZone | null {
  if (typeof timeZone !== "string" || typeof zoneOffset !== "function") return null;
  return { timeZone, zoneOffset };
}

interface Fields {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly seconds: boolean;
}

function fieldsOf(match: RegExpExecArray): Fields {
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    second: match[6] === undefined ? 0 : Number(match[6]),
    seconds: match[6] !== undefined,
  };
}

function utcOf(fields: Fields): number {
  const at = new Date(0);
  at.setUTCFullYear(fields.year, fields.month - 1, fields.day);
  at.setUTCHours(fields.hour, fields.minute, fields.second, 0);
  return at.getTime();
}

function two(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** The wall time `ms` is at `offset` minutes east of UTC, or null outside four-digit years. */
function wallAt(ms: number, offset: number, seconds: boolean): string | null {
  const at = new Date(ms + offset * 60000);
  const year = at.getUTCFullYear();
  if (!Number.isFinite(year) || year < 1000 || year > 9999) return null;
  const date = `${year}-${two(at.getUTCMonth() + 1)}-${two(at.getUTCDate())}`;
  const time = `${two(at.getUTCHours())}:${two(at.getUTCMinutes())}`;
  return `${date}T${time}${seconds ? `:${two(at.getUTCSeconds())}` : ""}`;
}

/** `+HH:MM`, `-HH:MM`, or `Z` for an offset of zero. */
export function offsetText(minutes: number): string {
  if (minutes === 0) return "Z";
  const sign = minutes < 0 ? "-" : "+";
  const whole = Math.abs(minutes);
  return `${sign}${two(Math.floor(whole / 60))}:${two(whole % 60)}`;
}

/** The device zone's offset at a wall time, in minutes east of UTC. */
function deviceOffsetAt(fields: Fields): number {
  const local = new Date(2000, 0, 1, 0, 0, 0, 0);
  local.setFullYear(fields.year, fields.month - 1, fields.day);
  local.setHours(fields.hour, fields.minute, fields.second, 0);
  return Math.round((utcOf(fields) - local.getTime()) / 60000);
}

/** The offset of `zone` at a wall time; the device's own where `zone` is null. */
function offsetAtWall(wall: string, fields: Fields, zone: HostZone | null): number | null {
  const offset = zone === null ? deviceOffsetAt(fields) : zone.zoneOffset(wall, zone.timeZone);
  return Number.isFinite(offset) ? Math.round(offset) : null;
}

/**
 * The instant a wall time picked in a datetime-local input is sent as, the
 * wall time with the zone's offset at it; the wall time unchanged where it is
 * not one or the zone answers no offset, so the server refuses its format.
 */
export function instantFor(wall: string, zone: HostZone | null): string {
  const match = wallShape.exec(wall);
  if (match === null) return wall;
  const fields = fieldsOf(match);
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  const written = `${date}T${match[4]}:${match[5]}${fields.seconds ? `:${match[6]}` : ""}`;
  const offset = offsetAtWall(written, fields, zone);
  return offset === null ? written : `${written}${offsetText(offset)}`;
}

/**
 * The wall time a presented instant is in the zone, for a datetime-local
 * input, seconds where the instant carries them; null for a value that is
 * not an instant in riddler's shape or falls outside four-digit years.
 */
export function wallFor(instant: unknown, zone: HostZone | null): string | null {
  if (typeof instant !== "string") return null;
  const match = instantShape.exec(instant);
  if (match === null) return null;
  const fields = fieldsOf(match);
  const written = match[7] as string;
  const writtenOffset =
    written === "Z"
      ? 0
      : (written[0] === "-" ? -1 : 1) *
        (Number(written.slice(1, 3)) * 60 + Number(written.slice(4, 6)));
  const ms = utcOf(fields) - writtenOffset * 60000;
  if (!Number.isFinite(ms)) return null;
  if (zone === null) {
    return wallAt(ms, -new Date(ms).getTimezoneOffset(), fields.seconds);
  }
  // The zone's offset is asked of a wall time, so it is asked twice: once at
  // the instant's wall time in UTC, then at the wall time that offset gives.
  const first = wallAt(ms, 0, fields.seconds);
  if (first === null) return null;
  const guess = zone.zoneOffset(first, zone.timeZone);
  if (!Number.isFinite(guess)) return null;
  const near = wallAt(ms, Math.round(guess), fields.seconds);
  if (near === null) return null;
  const offset = zone.zoneOffset(near, zone.timeZone);
  return Number.isFinite(offset) ? wallAt(ms, Math.round(offset), fields.seconds) : null;
}
