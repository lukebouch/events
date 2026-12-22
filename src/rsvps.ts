import { isEmail, randomToken } from "./tokens";

export type RsvpStatus = "going" | "maybe" | "declined" | "waitlist";
export type RsvpChoice = Exclude<RsvpStatus, "waitlist">;
export type Rsvp = {
  id: string; event_id: string; edit_token: string; name: string; email: string; status: RsvpStatus;
  extra_guests: number; note: string; created_at: number; updated_at: number;
};
export type RsvpFields = { name: string; email: string; status: RsvpChoice | ""; extra_guests: number; note: string };
export type RsvpErrors = Partial<Record<keyof RsvpFields, string>>;

export function parseRsvpForm(form: FormData): RsvpFields {
  const text = (key: string) => String(form.get(key) ?? "").replaceAll("\r\n", "\n").trim();
  const status = text("status");
  const valid = status === "going" || status === "maybe" || status === "declined";
  return {
    name: text("name"), email: text("email").toLowerCase(), status: valid ? status : "",
    extra_guests: status === "declined" ? 0 : Number(text("extra_guests") || 0), note: text("note"),
  };
}

export function validateRsvp(f: RsvpFields, maxExtra: number): RsvpErrors {
  const e: RsvpErrors = {};
  if (!f.status) e.status = "Choose a reply.";
  if (!f.name) e.name = "Enter your name.";
  else if (f.name.length > 100) e.name = "Keep your name under 100 characters.";
  if (!isEmail(f.email)) e.email = "Enter a valid email address.";
  if (!Number.isInteger(f.extra_guests) || f.extra_guests < 0 || f.extra_guests > maxExtra) {
    e.extra_guests = maxExtra ? `You can bring up to ${maxExtra}.` : "This event doesn't allow extra guests.";
  }
  if (f.note.length > 1000) e.note = "Keep your note under 1,000 characters.";
  return e;
}

// Capacity checks live inside each write, because D1 runs a statement atomically.
// Reading the count first would let two guests take the last spot.
const SEATS_TAKEN = "(SELECT COALESCE(SUM(1 + extra_guests), 0) FROM rsvps WHERE event_id = ?1 AND status = 'going' AND id <> ?2)";
// No capacity means no limit.
const CAPACITY = "(SELECT COALESCE(capacity, 9007199254740991) FROM events WHERE id = ?1)";

/** Adds a reply, or returns null if this email has already replied. "Going" becomes "waitlist" when it won't fit. */
export function createRsvp(db: D1Database, eventId: string, f: RsvpFields): Promise<Rsvp | null> {
  return db.prepare(
    `INSERT INTO rsvps (event_id, id, edit_token, name, email, status, extra_guests, note, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5,
       CASE WHEN ?6 = 'going' AND ${SEATS_TAKEN} + 1 + ?7 > ${CAPACITY} THEN 'waitlist' ELSE ?6 END,
       ?7, ?8, ?9, ?9)
     ON CONFLICT (event_id, email) DO NOTHING RETURNING *`,
  ).bind(eventId, crypto.randomUUID(), randomToken(), f.name, f.email, f.status, f.extra_guests, f.note, Date.now()).first<Rsvp>();
}

/**
 * Changes a reply. A guest who is already going keeps their spot; if they ask to bring
 * more people than fit, nothing changes and this returns null.
 */
export function updateRsvp(db: D1Database, rsvp: Rsvp, f: RsvpFields): Promise<Rsvp | null> {
  const fits = `(${SEATS_TAKEN} + 1 + ?4 <= ${CAPACITY})`;
  return db.prepare(
    `UPDATE rsvps SET
       status = CASE
         WHEN ?3 <> 'going' THEN ?3
         WHEN status IN ('going', 'waitlist') THEN status
         WHEN ${fits} THEN 'going' ELSE 'waitlist' END,
       extra_guests = ?4, name = ?5, note = ?6, updated_at = ?7
     WHERE id = ?2 AND event_id = ?1
       AND NOT (?3 = 'going' AND status = 'going' AND ?4 > extra_guests AND NOT ${fits})
     RETURNING *`,
  ).bind(rsvp.event_id, rsvp.id, f.status, f.extra_guests, f.name, f.note, Date.now()).first<Rsvp>();
}

/** Moves a waitlisted guest to going, or returns null if their party no longer fits. */
export function promoteRsvp(db: D1Database, eventId: string, id: string): Promise<Rsvp | null> {
  return db.prepare(
    `UPDATE rsvps SET status = 'going' WHERE id = ?2 AND event_id = ?1 AND status = 'waitlist'
       AND ${SEATS_TAKEN} + 1 + extra_guests <= ${CAPACITY} RETURNING *`,
  ).bind(eventId, id).first<Rsvp>();
}

export const removeRsvp = (db: D1Database, eventId: string, id: string) =>
  db.prepare("DELETE FROM rsvps WHERE id = ? AND event_id = ?").bind(id, eventId).run();

export async function listRsvps(db: D1Database, eventId: string): Promise<Rsvp[]> {
  return (await db.prepare("SELECT * FROM rsvps WHERE event_id = ? ORDER BY updated_at DESC").bind(eventId).all<Rsvp>()).results;
}

export const getRsvpByToken = (db: D1Database, eventId: string, token: string) =>
  db.prepare("SELECT * FROM rsvps WHERE event_id = ? AND edit_token = ?").bind(eventId, token).first<Rsvp>();

export const getRsvpByEmail = (db: D1Database, eventId: string, email: string) =>
  db.prepare("SELECT * FROM rsvps WHERE event_id = ? AND email = ?").bind(eventId, email).first<Rsvp>();

/** People coming, counting the guests they bring. */
export const headcount = (rsvps: Rsvp[], status: RsvpStatus) =>
  rsvps.reduce((n, r) => (r.status === status ? n + 1 + r.extra_guests : n), 0);
