import { env, exports } from "cloudflare:workers";
import { expect, test } from "vitest";
import { createLoginToken } from "../src/auth";
import { stripMetadata } from "../src/images";
import type { Rsvp } from "../src/rsvps";

const db = (env as any).DB as D1Database;
const BASE = "https://events.test";
const call = (path: string, init: RequestInit = {}) =>
  (exports as any).default.fetch(new Request(BASE + path, { redirect: "manual", ...init })) as Promise<Response>;
const post = (path: string, body: Record<string, string> = {}, headers: Record<string, string> = {}) =>
  call(path, { method: "POST", body: new URLSearchParams(body), headers: { origin: BASE, ...headers } });

async function signIn(email = "host@example.com") {
  const res = await post(`/login/${await createLoginToken(db, email)}`);
  const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  await post("/profile", { name: "Maren Holt" }, { cookie });
  return cookie;
}

const EVENT = {
  name: "Winter supper club", date: "2099-01-17", start_time: "19:00", end_time: "22:30", timezone: "Europe/Oslo",
  location: "Atelier Nord, Torggata 12, Oslo", capacity: "3", max_extra_guests: "2", action: "publish",
};

async function publish(cookie: string, over: Record<string, string> = {}) {
  const res = await post("/events/new", { ...EVENT, ...over }, { cookie });
  const id = res.headers.get("location")!.split("/").at(-1)!;
  const event = (await db.prepare("SELECT * FROM events WHERE id = ?").bind(id).first<{ slug: string }>())!;
  return { id, slug: event.slug };
}

const reply = (slug: string, name: string, over: Record<string, string> = {}) =>
  post(`/r/${slug}`, { name, email: `${name.toLowerCase()}@example.com`, status: "going", extra_guests: "0", ...over });
const rsvp = async (eventId: string, name: string) =>
  (await db.prepare("SELECT * FROM rsvps WHERE event_id = ? AND name = ?").bind(eventId, name).first<Rsvp>())!;

test("host pages need a session, and login links work once", async () => {
  expect((await call("/")).headers.get("location")).toBe("/login");
  const token = await createLoginToken(db, "host@example.com");
  expect((await call(`/login/${token}`)).status).toBe(200); // Opening the link doesn't use it up.
  expect((await post(`/login/${token}`)).status).toBe(303);
  expect((await post(`/login/${token}`)).status).toBe(410);
});

test("someone off the allowlist is locked out and gets no link", async () => {
  const cookie = (await post(`/login/${await createLoginToken(db, "stranger@example.com")}`)).headers.get("set-cookie")!.split(";")[0]!;
  expect((await call("/", { headers: { cookie } })).headers.get("location")).toBe("/login");
  await db.prepare("DELETE FROM login_tokens").run();
  expect((await post("/login", { email: "stranger@example.com" })).status).toBe(200);
  expect(await db.prepare("SELECT * FROM login_tokens").first()).toBeNull();
});

test("cross-site posts are rejected", async () => {
  expect((await post("/logout", {}, { origin: "https://evil.example" })).status).toBe(403);
});

test("hosts can't see or change each other's events", async () => {
  const { id } = await publish(await signIn());
  const cookie = await signIn("other@example.com");
  expect((await call(`/events/${id}`, { headers: { cookie } })).status).toBe(404);
  expect((await post(`/events/${id}/edit`, EVENT, { cookie })).status).toBe(404);
  await post(`/events/${id}/delete`, {}, { cookie });
  expect(await db.prepare("SELECT id FROM events WHERE id = ?").bind(id).first()).not.toBeNull();
});

test("drafts save with only a name, stay private, and need details to publish", async () => {
  const cookie = await signIn();
  await post("/events/new", { name: "Half an idea", timezone: "UTC", action: "draft" }, { cookie });
  const draft = (await db.prepare("SELECT id, slug FROM events WHERE name = 'Half an idea'").first<{ id: string; slug: string }>())!;
  expect((await call(`/r/${draft.slug}`)).status).toBe(404);
  const res = await post(`/events/${draft.id}/edit`, { name: "Half an idea", timezone: "UTC", action: "publish" }, { cookie });
  expect(res.status).toBe(422);
  expect(await res.text()).toContain("Choose a date.");
});

test("times are stored as the right instants, including past midnight", async () => {
  const { id } = await publish(await signIn(), { start_time: "19:00", end_time: "01:00", rsvp_by: "2099-01-10" });
  const e = (await db.prepare("SELECT * FROM events WHERE id = ?").bind(id).first<any>())!;
  expect(new Date(e.starts_at).toISOString()).toBe("2099-01-17T18:00:00.000Z");
  expect(new Date(e.ends_at).toISOString()).toBe("2099-01-18T00:00:00.000Z");
  expect(new Date(e.rsvp_closes_at).toISOString()).toBe("2099-01-10T23:00:00.000Z");
});

test("the end time is optional", async () => {
  const { id, slug } = await publish(await signIn(), { end_time: "" });
  const e = (await db.prepare("SELECT * FROM events WHERE id = ?").bind(id).first<any>())!;
  expect(new Date(e.ends_at).toISOString()).toBe("2099-01-17T23:00:00.000Z"); // Midnight in Oslo.
  expect(await (await call(`/r/${slug}`)).text()).toMatch(/7:00 PM (CET|GMT)/);
});

test("simultaneous replies never overfill an event", async () => {
  const { id, slug } = await publish(await signIn());
  await Promise.all(["A", "B", "C", "D", "E", "F"].map((n) => reply(slug, n)));
  const { results } = await db.prepare("SELECT status, COUNT(*) n FROM rsvps WHERE event_id = ? GROUP BY status ORDER BY status").bind(id).all();
  expect(results).toEqual([{ status: "going", n: 3 }, { status: "waitlist", n: 3 }]);
});

test("without a capacity everyone fits, but a mistyped one is an error", async () => {
  const cookie = await signIn();
  const { id, slug } = await publish(cookie, { capacity: "1" });
  await reply(slug, "Ann");
  await reply(slug, "Bo");
  await post(`/events/${id}/edit`, { ...EVENT, capacity: "" }, { cookie });
  await reply(slug, "Cy", { extra_guests: "2" });
  expect((await rsvp(id, "Cy")).status).toBe("going");
  await post(`/events/${id}/guests/${(await rsvp(id, "Bo")).id}/promote`, {}, { cookie });
  expect((await rsvp(id, "Bo")).status).toBe("going");
  expect((await post(`/events/${id}/edit`, { ...EVENT, capacity: "lots" }, { cookie })).status).toBe(422);
});

test("promoting from the waitlist respects party size", async () => {
  const cookie = await signIn();
  const { id, slug } = await publish(cookie);
  await reply(slug, "Ann", { extra_guests: "1" });
  await reply(slug, "Bo", { extra_guests: "1" });
  const bo = await rsvp(id, "Bo");
  expect(bo.status).toBe("waitlist");
  expect((await post(`/events/${id}/guests/${bo.id}/promote`, {}, { cookie })).headers.get("location")).toContain("full");
  expect((await rsvp(id, "Bo")).status).toBe("waitlist");
  await post(`/events/${id}/edit`, { ...EVENT, capacity: "4" }, { cookie });
  await post(`/events/${id}/guests/${bo.id}/promote`, {}, { cookie });
  expect((await rsvp(id, "Bo")).status).toBe("going");
  // Four people are going now, so the host can't shrink the event under them.
  expect((await post(`/events/${id}/edit`, { ...EVENT, capacity: "3" }, { cookie })).status).toBe(422);
});

test("guests change their reply only through their private link", async () => {
  const { id, slug } = await publish(await signIn());
  await reply(slug, "Ann");
  const again = await reply(slug, "Mallory", { email: "ann@example.com", status: "declined" });
  expect(again.status).toBe(409);
  const ann = await rsvp(id, "Ann");
  expect(ann.status).toBe("going");
  expect(await again.text()).not.toContain(ann.edit_token);

  const edit = (over: Record<string, string>) =>
    post(`/r/${slug}/${ann.edit_token}`, { name: "Ann", status: "going", extra_guests: "0", ...over });
  await reply(slug, "Bo", { extra_guests: "1" });
  expect((await edit({ extra_guests: "1" })).status).toBe(409); // No room to grow.
  expect((await edit({ note: "Vegetarian" })).status).toBe(303); // A full event still lets her keep her spot.
  expect(await rsvp(id, "Ann")).toMatchObject({ status: "going", note: "Vegetarian" });
  await edit({ status: "declined", extra_guests: "1" });
  expect(await rsvp(id, "Ann")).toMatchObject({ status: "declined", extra_guests: 0 });
});

test("bad replies and late replies are refused", async () => {
  const { id, slug } = await publish(await signIn());
  expect((await reply(slug, "Ann", { extra_guests: "9" })).status).toBe(422);
  expect((await reply(slug, "Ann", { email: "nope" })).status).toBe(422);
  await db.prepare("UPDATE events SET rsvp_closes_at = 1 WHERE id = ?").bind(id).run();
  expect((await reply(slug, "Ann")).status).toBe(409);
  expect(await rsvp(id, "Ann")).toBeNull();
});

test("guest text is escaped", async () => {
  const cookie = await signIn();
  const { id, slug } = await publish(cookie, { description: "<script>x</script>" });
  await reply(slug, "Ann", { note: "<img src=x onerror=1>" });
  expect(await (await call(`/r/${slug}`)).text()).not.toContain("<script>x");
  expect(await (await call(`/events/${id}`, { headers: { cookie } })).text()).not.toContain("<img src=x");
});

const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
const PHOTO = bytes((env as any).PHOTO); // 4096x2048 pixels, with a GPS position and a tag that turns it upright.
const PNG_START = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const size = async (data: Uint8Array<ArrayBuffer>) => (env as any).IMAGES.info(new Blob([data]).stream());
const bucket = (env as any).UPLOADS as R2Bucket;

test("an event's picture is public, replaceable, removable, and deleted with the event", async () => {
  const cookie = await signIn();
  const { id, slug } = await publish(cookie);
  const save = (over: Record<string, string | File>) => {
    const body = new FormData();
    for (const [k, v] of Object.entries({ ...EVENT, ...over })) body.append(k, v);
    return call(`/events/${id}/edit`, { method: "POST", body, headers: { origin: BASE, cookie } });
  };
  const key = async () => (await db.prepare("SELECT image FROM events WHERE id = ?").bind(id).first<string>("image"));
  const file = (bytes: Uint8Array<ArrayBuffer>) => new File([bytes], "promo.jpg", { type: "image/jpeg" });

  expect((await save({ image: file(PHOTO) })).status).toBe(303);
  const first = (await key())!;
  expect(await (await call(`/r/${slug}`)).text()).toContain(`/images/${first}-small`);
  for (const [path, width, height] of [[first, 2048, 4096], [`${first}-small`, 1920, 3840]] as const) {
    const served = await call(`/images/${path}`);
    expect(served.headers.get("content-type")).toBe("image/webp");
    expect(await size(new Uint8Array(await served.arrayBuffer()))).toMatchObject({ width, height });
  }

  // Browsers send an empty file when none is chosen. The saved picture can still be repositioned.
  await save({ image: new File([], ""), image_position: "20" });
  expect(await key()).toBe(first);
  expect(await (await call(`/r/${slug}`)).text()).toContain("object-position:20% 20%");

  // A web page posing as a picture, a broken picture, a huge file, and a good picture beside another mistake all save nothing.
  expect((await save({ image: file(new TextEncoder().encode("<script>x</script>")) })).status).toBe(422);
  expect(await (await save({ image: file(PNG_START) })).text()).toContain("We couldn&#39;t process this picture.");
  const huge = new Uint8Array(10 * 1024 * 1024 + 1);
  huge.set(PHOTO);
  expect((await save({ image: file(huge) })).status).toBe(422);
  expect(await (await save({ image: file(PHOTO), name: "" })).text()).toContain("Choose your picture again.");
  expect(await key()).toBe(first);

  await save({ image: file(PHOTO) });
  const second = (await key())!;
  expect(second).not.toBe(first);
  await expect.poll(() => bucket.head(first)).toBeNull();
  await expect.poll(() => bucket.head(`${first}-small`)).toBeNull();

  await save({ remove_image: "on" });
  expect(await key()).toBeNull();
  await expect.poll(() => bucket.head(second)).toBeNull();

  await save({ image: file(PHOTO) });
  const third = (await key())!;
  await post(`/events/${id}/delete`, {}, { cookie: await signIn("other@example.com") });
  expect(await bucket.head(third)).not.toBeNull();
  await post(`/events/${id}/delete`, {}, { cookie });
  await expect.poll(() => bucket.head(third)).toBeNull();
});

test("metadata is stripped from pictures, which still open", async () => {
  const before = bytes((env as any).WEBP);
  const after = stripMetadata(before);
  const text = (data: Uint8Array) => new TextDecoder("latin1").decode(data);
  for (const chunk of ["EXIF", "XMP "]) {
    expect(text(before)).toContain(chunk);
    expect(text(after)).not.toContain(chunk);
  }
  expect(text(after)).toContain("ICCP"); // Colors stay right.
  expect(new DataView(after.buffer).getUint32(4, true)).toBe(after.length - 8);
  expect(after[20]! & 0b1100).toBe(0);
  expect(await size(after)).toMatchObject({ format: "image/webp", width: 2, height: 2 });
});
