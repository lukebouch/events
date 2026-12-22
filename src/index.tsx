import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";
import type { Context } from "hono";
import { createLoginToken, isHostEmail, redeemLoginToken, requireHost, signOut, type AppEnv } from "./auth";
import { sendLoginLink, sendPromoted, sendReplyLink } from "./email";
import {
  blankEvent, deleteEvent, getHostEvent, getPublicEvent, isPublished, listEvents, parseEventForm, saveEvent, validateEvent,
  type Errors, type EventFields, type EventRow,
} from "./events";
import { deleteImage, parseImage, storeImage } from "./images";
import {
  createRsvp, getRsvpByEmail, getRsvpByToken, headcount, listRsvps, parseRsvpForm, promoteRsvp, removeRsvp, updateRsvp,
  validateRsvp, type RsvpFields, type RsvpStatus,
} from "./rsvps";
import { isEmail } from "./tokens";
import { RsvpPage } from "./views/guest";
import { EventDetailPage, EventFormPage, EventsPage, type EventTab } from "./views/host";
import { Field, HostPage, invalid, SmallPage } from "./views/ui";

const app = new Hono<AppEnv>();
type Ctx = Context<AppEnv>;

app.use(csrf());
app.use(secureHeaders({
  // Reply links hold a secret, so never send them to other sites as a referrer.
  referrerPolicy: "same-origin",
  contentSecurityPolicy: {
    defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], frameAncestors: ["'none'"],
    formAction: ["'self'"], baseUri: ["'none'"], objectSrc: ["'none'"],
    imgSrc: ["'self'", "blob:"], // The event form previews a picture before it's uploaded.
  },
}));

const origin = (c: Ctx) => new URL(c.req.url).origin;
const notFound = (c: Ctx) =>
  c.html(<SmallPage title="Page not found" lead="The link may be wrong, or the event may have been deleted."><a href="/" class="btn btn-secondary">Go to Events</a></SmallPage>, 404);
const allowed = async (c: Ctx, ...keys: string[]) =>
  (await Promise.all(keys.map((key) => c.env.LIMITER.limit({ key })))).every((r) => r.success);
const clientIp = (c: Ctx) => c.req.header("cf-connecting-ip") ?? "local";

app.notFound((c) => notFound(c as Ctx));
app.onError((err, c) => {
  if ("getResponse" in err) return err.getResponse();
  console.error(err);
  return c.html(<SmallPage title="Something went wrong" lead="Try again in a moment."><a href="/" class="btn btn-secondary">Go to Events</a></SmallPage>, 500);
});

// --- Sign in ---

const LoginPage = ({ email = "", error }: { email?: string; error?: string }) => (
  <SmallPage title="Sign in to Events" lead="We'll email you a link. No password needed.">
    <form method="post" action="/login" class="space-y-4" novalidate>
      <Field label="Email" for="email" error={error}>
        <div class="field"><input id="email" name="email" type="email" autocomplete="email" value={email} class="w-full" {...invalid("email", error)} /></div>
      </Field>
      <button class="btn btn-primary w-full">Email me a link</button>
    </form>
  </SmallPage>
);

app.get("/login", (c) => c.html(<LoginPage />));

app.post("/login", async (c) => {
  const email = String((await c.req.formData()).get("email") ?? "").trim().toLowerCase();
  if (!isEmail(email)) return c.html(<LoginPage email={email} error="Enter a valid email address." />, 422);
  if (!(await allowed(c, `login:${clientIp(c)}`, `login:${email}`))) {
    return c.html(<LoginPage email={email} error="Too many tries. Wait a minute and try again." />, 429);
  }
  // Same answer either way, so this page doesn't reveal who is a host.
  if (isHostEmail(c.env, email)) {
    const url = origin(c);
    c.executionCtx.waitUntil(createLoginToken(c.env.DB, email).then((t) => sendLoginLink(c.env, email, `${url}/login/${t}`)));
  }
  return c.html(<SmallPage title="Check your email" lead={`If ${email} can host events, a sign-in link is on its way. It expires in 15 minutes.`}><a href="/login" class="btn btn-secondary">Use another email</a></SmallPage>);
});

// Email scanners open links, so opening one only shows a button. The POST uses up the token.
app.get("/login/:token", (c) => c.html(
  <SmallPage title="Sign in to Events" lead="Continue on this device?"><form method="post"><button class="btn btn-primary w-full">Sign in</button></form></SmallPage>,
));

app.post("/login/:token", async (c) => {
  if (await redeemLoginToken(c, c.req.param("token"))) return c.redirect("/", 303);
  return c.html(<SmallPage title="This link has expired" lead="Sign-in links work once, for 15 minutes."><a href="/login" class="btn btn-primary">Get a new link</a></SmallPage>, 410);
});

app.post("/logout", async (c) => {
  await signOut(c);
  return c.redirect("/login", 303);
});

// --- Host pages ---

app.use("/", requireHost);
app.use("/profile", requireHost);
app.use("/events/*", requireHost);

const ProfilePage = ({ host, name, error }: { host: AppEnv["Variables"]["host"]; name: string; error?: string }) => (
  <HostPage title="Your name" host={host}>
    <form method="post" class="mx-auto mt-12 max-w-sm" novalidate>
      <h1 class="text-2xl font-semibold tracking-tight">Your name</h1>
      <p class="mt-1 mb-6 text-zinc-500">Guests see this as the host of your events.</p>
      <Field label="Name" for="name" error={error}><div class="field"><input id="name" name="name" autocomplete="name" value={name} class="w-full" {...invalid("name", error)} /></div></Field>
      <button class="btn btn-primary mt-4 w-full">Save</button>
    </form>
  </HostPage>
);

app.get("/profile", (c) => c.html(<ProfilePage host={c.var.host} name={c.var.host.name} />));
app.post("/profile", async (c) => {
  const name = String((await c.req.formData()).get("name") ?? "").trim();
  if (!name || name.length > 100) {
    return c.html(<ProfilePage host={c.var.host} name={name} error={name ? "Keep your name under 100 characters." : "Enter your name."} />, 422);
  }
  await c.env.DB.prepare("UPDATE hosts SET name = ? WHERE id = ?").bind(name, c.var.host.id).run();
  return c.redirect("/", 303);
});

app.get("/", async (c) => {
  const events = await listEvents(c.env.DB, c.var.host.id);
  const now = Date.now();
  const groups = {
    upcoming: events.filter((e) => isPublished(e) && e.ends_at > now),
    drafts: events.filter((e) => e.status === "draft"),
    past: events.filter((e) => isPublished(e) && e.ends_at <= now).reverse(),
  };
  const asked = c.req.query("tab");
  const tab: EventTab = asked === "drafts" || asked === "past" ? asked : "upcoming";
  return c.html(<EventsPage host={c.var.host} tab={tab} groups={groups} origin={origin(c)} />);
});

/** Adds picture problems to the form's errors. Browsers clear file inputs, so a good picture must be chosen again too. */
function withImageErrors(errors: Errors, image: { upload?: File; error?: string }): Errors {
  if (image.error) return { ...errors, image: image.error };
  return image.upload && Object.keys(errors).length ? { ...errors, image: "Choose your picture again. It wasn't saved." } : errors;
}

/** Saves an event along with its new picture, if any, and deletes the picture it replaces. Returns null, saving nothing, if the picture can't be converted. */
async function saveWithImage(c: Ctx, f: EventFields, status: EventRow["status"], opts: { upload?: File; remove?: boolean; event?: EventRow }) {
  const { upload, remove, event } = opts;
  const old = event?.image ?? null;
  const image = upload ? await storeImage(c.env, upload) : remove ? null : old;
  if (upload && !image) return null;
  const id = await saveEvent(c.env.DB, c.var.host.id, f, status, image, event);
  if (old && old !== image) c.executionCtx.waitUntil(deleteImage(c.env, old));
  return id;
}

const BAD_IMAGE: Errors = { image: "We couldn't process this picture. Try again, or choose another one." };

app.get("/events/new", (c) => {
  const tz = (c.req.raw.cf?.timezone as string | undefined) ?? "UTC";
  return c.html(<EventFormPage host={c.var.host} fields={blankEvent(tz)} errors={{}} />);
});

app.post("/events/new", async (c) => {
  const form = await c.req.formData();
  const fields = parseEventForm(form);
  const publish = form.get("action") === "publish";
  const image = await parseImage(form);
  const errors = withImageErrors(validateEvent(fields, { publish }), image);
  if (Object.keys(errors).length) return c.html(<EventFormPage host={c.var.host} fields={fields} errors={errors} />, 422);
  const id = await saveWithImage(c, fields, publish ? "published" : "draft", image);
  if (!id) return c.html(<EventFormPage host={c.var.host} fields={fields} errors={BAD_IMAGE} />, 422);
  return c.redirect(publish ? `/events/${id}` : "/?tab=drafts", 303);
});

app.get("/events/:id", async (c) => {
  const event = await getHostEvent(c.env.DB, c.var.host.id, c.req.param("id"));
  if (!event) return notFound(c);
  if (!isPublished(event)) return c.redirect(`/events/${event.id}/edit`);
  const asked = c.req.query("tab") as RsvpStatus;
  const tab = (["maybe", "declined", "waitlist"] as RsvpStatus[]).includes(asked) ? asked : "going";
  const notice = c.req.query("full") === undefined ? undefined
    : "There isn't room for that guest's whole party. Raise the capacity or free up spots first.";
  return c.html(<EventDetailPage host={c.var.host} event={event} rsvps={await listRsvps(c.env.DB, event.id)} tab={tab} origin={origin(c)} notice={notice} />);
});

app.get("/events/:id/edit", async (c) => {
  const event = await getHostEvent(c.env.DB, c.var.host.id, c.req.param("id"));
  return event ? c.html(<EventFormPage host={c.var.host} fields={event} errors={{}} event={event} />) : notFound(c);
});

app.post("/events/:id/edit", async (c) => {
  const event = await getHostEvent(c.env.DB, c.var.host.id, c.req.param("id"));
  if (!event) return notFound(c);
  const form = await c.req.formData();
  const fields = parseEventForm(form);
  const publish = event.status === "published" || form.get("action") === "publish";
  const going = headcount(await listRsvps(c.env.DB, event.id), "going");
  const image = await parseImage(form);
  const remove = form.has("remove_image");
  const errors = withImageErrors(validateEvent(fields, { publish, going }), image);
  if (Object.keys(errors).length) return c.html(<EventFormPage host={c.var.host} fields={fields} errors={errors} event={event} removeImage={remove} />, 422);
  const id = await saveWithImage(c, fields, publish ? "published" : "draft", { ...image, remove, event });
  if (!id) return c.html(<EventFormPage host={c.var.host} fields={fields} errors={BAD_IMAGE} event={event} removeImage={remove} />, 422);
  return c.redirect(publish ? `/events/${event.id}` : "/?tab=drafts", 303);
});

app.post("/events/:id/delete", async (c) => {
  const deleted = await deleteEvent(c.env.DB, c.var.host.id, c.req.param("id"));
  if (deleted?.image) c.executionCtx.waitUntil(deleteImage(c.env, deleted.image));
  return c.redirect("/", 303);
});

app.post("/events/:id/guests/:guest/promote", async (c) => {
  const event = await getHostEvent(c.env.DB, c.var.host.id, c.req.param("id"));
  if (!event || !isPublished(event)) return notFound(c);
  const rsvp = await promoteRsvp(c.env.DB, event.id, c.req.param("guest"));
  if (!rsvp) return c.redirect(`/events/${event.id}?tab=waitlist&full`, 303);
  c.executionCtx.waitUntil(
    sendPromoted(c.env, { ...event, host_name: c.var.host.name }, rsvp, `${origin(c)}/r/${event.slug}/${rsvp.edit_token}`),
  );
  return c.redirect(`/events/${event.id}?tab=waitlist`, 303);
});

app.post("/events/:id/guests/:guest/remove", async (c) => {
  const event = await getHostEvent(c.env.DB, c.var.host.id, c.req.param("id"));
  if (!event) return notFound(c);
  const guest = (await listRsvps(c.env.DB, event.id)).find((r) => r.id === c.req.param("guest"));
  await removeRsvp(c.env.DB, event.id, c.req.param("guest"));
  return c.redirect(`/events/${event.id}${guest && guest.status !== "going" ? `?tab=${guest.status}` : ""}`, 303);
});

// --- Guest pages ---

const BLANK_RSVP: RsvpFields = { name: "", email: "", status: "going", extra_guests: 0, note: "" };

app.get("/images/:key", async (c) => {
  const image = await c.env.UPLOADS.get(c.req.param("key"));
  if (!image) return notFound(c);
  return c.body(image.body, 200, {
    "Content-Type": image.httpMetadata?.contentType ?? "application/octet-stream",
    "Content-Length": String(image.size),
    "Cache-Control": "public, max-age=31536000, immutable",
  });
});

app.get("/r/:slug", async (c) => {
  const event = await getPublicEvent(c.env.DB, c.req.param("slug"));
  if (!event) return notFound(c);
  return c.html(<RsvpPage event={event} rsvps={await listRsvps(c.env.DB, event.id)} fields={BLANK_RSVP} errors={{}} />);
});

app.post("/r/:slug", async (c) => {
  const event = await getPublicEvent(c.env.DB, c.req.param("slug"));
  if (!event) return notFound(c);
  const fields = parseRsvpForm(await c.req.formData());
  const show = async (status: 200 | 409 | 422 | 429, errors: object, notice?: { text: string; error?: boolean }) =>
    c.html(<RsvpPage event={event} rsvps={await listRsvps(c.env.DB, event.id)} fields={fields} errors={errors} notice={notice} />, status);

  if (event.rsvp_closes_at <= Date.now()) return show(409, {});
  const errors = validateRsvp(fields, event.max_extra_guests);
  if (Object.keys(errors).length) return show(422, errors);
  if (!(await allowed(c, `rsvp:${clientIp(c)}`, `rsvp:${fields.email}`))) {
    return show(429, {}, { text: "Too many replies at once. Wait a minute and try again.", error: true });
  }

  const link = (token: string) => `${origin(c)}/r/${event.slug}/${token}`;
  const rsvp = await createRsvp(c.env.DB, event.id, fields);
  if (rsvp) {
    c.executionCtx.waitUntil(sendReplyLink(c.env, event, rsvp, link(rsvp.edit_token)));
    return c.redirect(`/r/${event.slug}/${rsvp.edit_token}?sent`, 303);
  }
  // Knowing someone's email mustn't be enough to change their reply, so only their inbox gets the link.
  const existing = await getRsvpByEmail(c.env.DB, event.id, fields.email);
  if (existing) c.executionCtx.waitUntil(sendReplyLink(c.env, event, existing, link(existing.edit_token)));
  return show(409, {}, { text: "This email has already replied. We've sent it a link to change the reply." });
});

app.get("/r/:slug/:token", async (c) => {
  const event = await getPublicEvent(c.env.DB, c.req.param("slug"));
  const mine = event && (await getRsvpByToken(c.env.DB, event.id, c.req.param("token")));
  if (!mine) return notFound(c);
  c.header("Cache-Control", "private, no-store");
  const notice = c.req.query("sent") === undefined ? undefined : { text: "Reply sent. You can change it here any time before RSVPs close." };
  return c.html(<RsvpPage event={event} rsvps={await listRsvps(c.env.DB, event.id)} mine={mine} fields={asFields(mine)} errors={{}} notice={notice} />);
});

app.post("/r/:slug/:token", async (c) => {
  const event = await getPublicEvent(c.env.DB, c.req.param("slug"));
  const mine = event && (await getRsvpByToken(c.env.DB, event.id, c.req.param("token")));
  if (!mine) return notFound(c);
  const fields = { ...parseRsvpForm(await c.req.formData()), email: mine.email };
  const show = async (status: 409 | 422, errors: object) =>
    c.html(<RsvpPage event={event} rsvps={await listRsvps(c.env.DB, event.id)} mine={mine} fields={fields} errors={errors} />, status);

  if (event.rsvp_closes_at <= Date.now()) return show(409, {});
  const errors = validateRsvp(fields, event.max_extra_guests);
  if (Object.keys(errors).length) return show(422, errors);
  if (!(await updateRsvp(c.env.DB, mine, fields))) return show(409, { extra_guests: "There aren't enough spots left for more guests." });
  return c.redirect(`/r/${event.slug}/${mine.edit_token}?sent`, 303);
});

const asFields = (r: { name: string; email: string; status: RsvpStatus; extra_guests: number; note: string }): RsvpFields =>
  ({ ...r, status: r.status === "waitlist" ? "going" : r.status });

export default app;
