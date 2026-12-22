import { addDays, isDate, isTime, isTimezone, zonedToUtc } from "./time";
import { shortId } from "./tokens";

export type EventFields = {
  name: string; description: string; date: string; start_time: string; end_time: string; timezone: string;
  location: string; capacity: number | null; rsvp_by: string; max_extra_guests: number;
  /** Which part of the picture its banner shows, from 0 (top or left) to 100 (bottom or right). */
  image_position: number;
};
export type EventRow = EventFields & {
  id: string; host_id: string; slug: string; status: "draft" | "published"; image: string | null;
  starts_at: number | null; ends_at: number | null; rsvp_closes_at: number | null; created_at: number;
};
/** A published event has passed full validation, so its schedule is set. A null capacity means no limit. */
export type PublishedEvent = EventRow & {
  status: "published"; starts_at: number; ends_at: number; rsvp_closes_at: number;
};
export type Errors = Partial<Record<keyof EventFields | "image", string>>;

export const isPublished = (e: EventRow): e is PublishedEvent => e.status === "published";

export function blankEvent(timezone: string): EventFields {
  return {
    name: "", description: "", date: "", start_time: "", end_time: "", timezone,
    location: "", capacity: null, rsvp_by: "", max_extra_guests: 1, image_position: 50,
  };
}

export function parseEventForm(form: FormData): EventFields {
  const text = (key: string) => String(form.get(key) ?? "").replaceAll("\r\n", "\n").trim();
  const int = (key: string) => (/^\d{1,6}$/.test(text(key)) ? Number(text(key)) : null);
  return {
    name: text("name"), description: text("description"), date: text("date"),
    start_time: text("start_time"), end_time: text("end_time"), timezone: text("timezone"),
    location: text("location"),
    capacity: text("capacity") ? int("capacity") ?? NaN : null,
    rsvp_by: text("rsvp_by"),
    max_extra_guests: int("max_extra_guests") ?? 0,
    image_position: Math.round(Math.min(Math.max(Number(text("image_position") || 50) || 0, 0), 100)),
  };
}

/** Drafts only need a name; publishing needs everything guests rely on. */
export function validateEvent(f: EventFields, opts: { publish: boolean; going?: number }): Errors {
  const e: Errors = {};
  if (!f.name) e.name = "Give your event a name.";
  else if (f.name.length > 120) e.name = "Keep the name under 120 characters.";
  if (f.description.length > 5000) e.description = "Keep the description under 5,000 characters.";
  if (f.location.length > 300) e.location = "Keep the location under 300 characters.";
  if (f.date && !isDate(f.date)) e.date = "Enter a valid date.";
  if ([f.start_time, f.end_time].some((t) => t && !isTime(t))) e.start_time = "Enter valid times.";
  if (!isTimezone(f.timezone)) e.timezone = "Choose a time zone.";
  if (f.rsvp_by && !isDate(f.rsvp_by)) e.rsvp_by = "Enter a valid date.";
  else if (f.rsvp_by && f.date && f.rsvp_by > f.date) e.rsvp_by = "Must be on or before the event date.";
  if (Number.isNaN(f.capacity)) e.capacity = "Enter a whole number, or leave it empty for no limit.";
  if (f.capacity === 0) e.capacity = "Allow at least 1 guest.";
  if (f.max_extra_guests > 10) e.max_extra_guests = "Allow 10 or fewer.";
  if (opts.publish) {
    if (!f.date) e.date = "Choose a date.";
    if (!f.start_time) e.start_time = "Choose a start time.";
    if (!f.location) e.location = "Add a location.";
  }
  if (f.capacity && opts.going && f.capacity < opts.going) {
    e.capacity = `${opts.going} people are already going, so capacity can't go below that.`;
  }
  return e;
}

function schedule(f: EventFields) {
  if (!f.date || !f.start_time) return { starts_at: null, ends_at: null, rsvp_closes_at: null };
  const starts_at = zonedToUtc(f.date, f.start_time, f.timezone);
  // An end at or before the start means it runs past midnight.
  // With no end time, the event counts as over when its day ends.
  const endDate = f.end_time <= f.start_time ? addDays(f.date, 1) : f.date;
  const ends_at = zonedToUtc(endDate, f.end_time || "00:00", f.timezone);
  const rsvp_closes_at = f.rsvp_by
    ? Math.min(zonedToUtc(addDays(f.rsvp_by, 1), "00:00", f.timezone), starts_at)
    : starts_at;
  return { starts_at, ends_at, rsvp_closes_at };
}

function slugify(name: string): string {
  const base = name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/[\s-]+/g, "-").slice(0, 50);
  return `${base || "event"}-${shortId()}`.replace(/-+/g, "-").replace(/^-/, "");
}

export async function saveEvent(
  db: D1Database, hostId: string, f: EventFields, status: "draft" | "published", image: string | null, existing?: EventRow,
): Promise<string> {
  const s = schedule(f);
  const values = [
    status, f.name, f.description, f.date, f.start_time, f.end_time, f.timezone, f.location,
    f.capacity, f.rsvp_by, f.max_extra_guests, s.starts_at, s.ends_at, s.rsvp_closes_at, image, f.image_position,
  ];
  if (existing) {
    await db.prepare(
      `UPDATE events SET status=?, name=?, description=?, date=?, start_time=?, end_time=?, timezone=?, location=?,
       capacity=?, rsvp_by=?, max_extra_guests=?, starts_at=?, ends_at=?, rsvp_closes_at=?, image=?, image_position=?
       WHERE id=? AND host_id=?`,
    ).bind(...values, existing.id, hostId).run();
    return existing.id;
  }
  const id = crypto.randomUUID();
  await db.prepare(
    `INSERT INTO events (status, name, description, date, start_time, end_time, timezone, location, capacity, rsvp_by,
     max_extra_guests, starts_at, ends_at, rsvp_closes_at, image, image_position, id, host_id, slug, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(...values, id, hostId, slugify(f.name), Date.now()).run();
  return id;
}

export type EventWithGoing = EventRow & { going: number };

export async function listEvents(db: D1Database, hostId: string): Promise<EventWithGoing[]> {
  const { results } = await db.prepare(
    `SELECT e.*, COALESCE((SELECT SUM(1 + extra_guests) FROM rsvps WHERE event_id = e.id AND status = 'going'), 0) AS going
     FROM events e WHERE host_id = ? ORDER BY starts_at`,
  ).bind(hostId).all<EventWithGoing>();
  return results;
}

export const getHostEvent = (db: D1Database, hostId: string, id: string) =>
  db.prepare("SELECT * FROM events WHERE id = ? AND host_id = ?").bind(id, hostId).first<EventRow>();

export type PublicEvent = PublishedEvent & { host_name: string };

export const getPublicEvent = (db: D1Database, slug: string) =>
  db.prepare(
    "SELECT e.*, h.name AS host_name FROM events e JOIN hosts h ON h.id = e.host_id WHERE slug = ? AND status = 'published'",
  ).bind(slug).first<PublicEvent>();

/** Returns the deleted event's picture key, or null if there was no event. */
export const deleteEvent = (db: D1Database, hostId: string, id: string) =>
  db.prepare("DELETE FROM events WHERE id = ? AND host_id = ? RETURNING image").bind(id, hostId).first<Pick<EventRow, "image">>();

/** The single location field reads as "Venue, street, city". */
export function splitLocation(location: string) {
  const parts = location.split(",").map((p) => p.trim()).filter(Boolean);
  const venue = parts[0] ?? "";
  return {
    venue,
    address: parts.slice(1).join(", "),
    short: parts.length > 2 ? `${venue}, ${parts.at(-1)}` : parts.join(", "),
  };
}
