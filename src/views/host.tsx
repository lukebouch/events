import type { Host } from "../auth";
import { splitLocation, type Errors, type EventFields, type EventRow, type EventWithGoing, type PublishedEvent } from "../events";
import { cropStyle, IMAGE_TYPES, smallImageUrl } from "../images";
import { headcount, type Rsvp, type RsvpStatus } from "../rsvps";
import { fmtDate, fmtRange, fmtTime, timeAgo, tzAbbrev } from "../time";
import { Icon, type IconName } from "./icons";
import { Avatar, CopyButton, DeleteDialog, Field, HostPage, invalid, Notice, DatePicker, Progress, TimePicker } from "./ui";

export type EventTab = "upcoming" | "drafts" | "past";

export function EventsPage(props: { host: Host; tab: EventTab; groups: Record<EventTab, EventWithGoing[]>; origin: string }) {
  const { host, tab, groups, origin } = props;
  const events = groups[tab];
  const labels = { upcoming: "Upcoming", drafts: "Drafts", past: "Past" };
  const empty = { upcoming: "No upcoming events.", drafts: "No drafts.", past: "Past events will show up here." };
  return (
    <HostPage title="Your events" host={host}>
      <div class="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight">Your events</h1>
          <p class="mt-1 text-zinc-500">Create an event, then share its RSVP link with guests.</p>
        </div>
        <a href="/events/new" class="btn btn-primary"><Icon name="plus" weight={2} />New event</a>
      </div>
      <nav class="mt-8 flex gap-6 border-b border-zinc-200" aria-label="Filter events">
        {(["upcoming", "drafts", "past"] as const).map((t) => (
          <a href={t === "upcoming" ? "/" : `/?tab=${t}`} class="tab" aria-current={t === tab ? "page" : undefined}>
            {labels[t]} <span class="font-normal text-zinc-400">{groups[t].length}</span>
          </a>
        ))}
      </nav>
      {events.length === 0 && <p class="py-16 text-center text-zinc-500">{empty[tab]}</p>}
      <ul class="pt-2">{events.map((e) => <EventListItem event={e} origin={origin} />)}</ul>
    </HostPage>
  );
}

function EventListItem({ event: e, origin }: { event: EventWithGoing; origin: string }) {
  const draft = e.status === "draft";
  return (
    <li class="relative flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-zinc-200 py-4">
      <div class="flex h-[50px] w-12 shrink-0 flex-col items-center justify-center rounded-lg border border-zinc-200 leading-tight">
        {e.date ? (
          <>
            <span class="text-xs text-zinc-500 uppercase">{fmtDate(e.date, { month: "short" })}</span>
            <span class="text-lg leading-5 font-semibold">{fmtDate(e.date, { day: "numeric" })}</span>
          </>
        ) : <Icon name="calendar" class="size-5 text-zinc-400" />}
      </div>
      <div class="min-w-0 flex-1 basis-52">
        <a href={draft ? `/events/${e.id}/edit` : `/events/${e.id}`} class="font-medium after:absolute after:inset-0">{e.name}</a>
        <div class="mt-0.5 flex flex-wrap gap-x-3.5 text-zinc-500">
          {e.date && (
            <Meta icon="clock">
              {fmtDate(e.date, { weekday: "short" })}{e.start_time && `, ${fmtTime(e.start_time).toLowerCase()}`}
            </Meta>
          )}
          {e.location && <Meta icon="pin">{splitLocation(e.location).short}</Meta>}
          {!e.date && !e.location && "No details yet"}
        </div>
      </div>
      {!draft && (
        <div class="w-45 max-sm:w-full">
          <p><span class="font-medium">{e.going} going</span>{e.capacity && <span class="text-zinc-500"> of {e.capacity}</span>}</p>
          {e.capacity && <div class="mt-2"><Progress value={e.going} max={e.capacity} /></div>}
        </div>
      )}
      <div class="relative z-10 flex items-center justify-between gap-3 max-sm:order-last max-sm:w-full">
        {!draft && <CopyButton url={`${origin}/r/${e.slug}`} label="Copy link" icon="link" />}
        <details class="relative" data-menu>
          <summary class="grid size-8 place-items-center rounded-md text-zinc-400 hover:bg-zinc-100" aria-label={`More for ${e.name}`}>
            <Icon name="dots" class="size-5" />
          </summary>
          <div class="menu">
            <a href={`/events/${e.id}/edit`}>Edit</a>
            {!draft && <a href={`/r/${e.slug}`}>Open RSVP page</a>}
            <button type="button" class="text-red-600" data-dialog={`delete-${e.id}`}>Delete</button>
          </div>
        </details>
        <DeleteDialog id={`delete-${e.id}`} name={e.name} action={`/events/${e.id}/delete`} />
      </div>
    </li>
  );
}

const Meta = ({ icon, children }: { icon: IconName; children?: unknown }) => (
  <span class="inline-flex min-w-0 items-center gap-1"><Icon name={icon} />{children as string}</span>
);

const TIMEZONES = [...new Set([...Intl.supportedValuesOf("timeZone"), "UTC"])];

export function EventFormPage(props: { host: Host; fields: EventFields; errors: Errors; event?: EventRow; removeImage?: boolean }) {
  const { host, fields: f, errors: e, event, removeImage } = props;
  const image = event?.image ? smallImageUrl(event.image) : undefined;
  // A picture that was turned down takes its position with it.
  const position = e.image && event ? event.image_position : f.image_position;
  const published = event?.status === "published";
  const title = event ? "Edit event" : "Create event";
  const place = splitLocation(f.location).short;
  return (
    <HostPage title={title} host={host}>
      <form method="post" enctype="multipart/form-data" data-event-form novalidate>
        <div class="flex flex-wrap items-end justify-between gap-4">
          <div>
            <nav aria-label="Breadcrumb" class="flex items-center gap-2 text-xs text-zinc-500">
              <a href="/" class="hover:text-zinc-800">Events</a><Icon name="right" class="size-3" weight={2.5} />
              {published ? <a href={`/events/${event.id}`} class="hover:text-zinc-800">{event.name}</a> : <span>{event ? event.name : "New event"}</span>}
            </nav>
            <h1 class="mt-1.5 text-2xl font-semibold tracking-tight">{title}</h1>
          </div>
          <div class="flex gap-2">
            {/* Enter presses the first button, so it saves a draft rather than publishing. */}
            {published
              ? <button class="btn btn-primary">Save changes</button>
              : <><button class="btn btn-secondary" name="action" value="draft">Save draft</button>
                <button class="btn btn-primary" name="action" value="publish">Publish event</button></>}
          </div>
        </div>

        <div class="mt-8 grid grid-cols-1 items-start gap-8 lg:grid-cols-[1fr_368px]">
          <div class="divide-y divide-zinc-200 max-lg:order-2">
            <section class="space-y-5 pb-8">
              <h2 class="text-base font-semibold">Basics</h2>
              <Field label="Event name" for="name" error={e.name}>
                <div class="field"><input id="name" name="name" value={f.name} maxlength={120} class="w-full" {...invalid("name", e.name)} /></div>
              </Field>
              <Field label="Description" for="description" error={e.description}>
                <div class="field py-2.5"><textarea id="description" name="description" rows={3} class="field-sizing-content min-h-15 w-full resize-none" {...invalid("description", e.description)}>{f.description}</textarea></div>
              </Field>
              <Field label="Picture" for="image" optional error={e.image} hint="A wide banner for the RSVP page, cropped to 3:1. 1920 × 640 fits exactly. Up to 10 MB.">
                <div class="field"><input id="image" name="image" type="file" accept={IMAGE_TYPES} class="w-full cursor-pointer text-zinc-500 file:mr-3 file:cursor-pointer file:font-medium file:text-zinc-800" {...invalid("image", e.image)} /></div>
                <div data-banner hidden={!image || removeImage} class="relative mt-2.5 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-zinc-800">
                  <img data-preview-image data-saved={image} src={removeImage ? undefined : image} alt="" draggable={false} class="aspect-3/1 w-full object-cover select-none" style={cropStyle(position)} />
                  {/* app.js shows these when the picture needs cropping. Dragging sets the range; arrow keys work too. */}
                  <input type="range" name="image_position" min="0" max="100" step="any" value={position} hidden aria-label="Banner position" class="sr-only" />
                  <span data-drag-hint hidden aria-hidden="true" class="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-white">Drag to reposition</span>
                </div>
                {image && <label class="mt-2.5 flex w-fit cursor-pointer items-center gap-2"><input type="checkbox" name="remove_image" checked={removeImage} class="size-4 accent-zinc-800" />Remove current picture</label>}
              </Field>
            </section>
            <section class="space-y-5 py-8">
              <h2 class="text-base font-semibold">When and where</h2>
              <div class="grid gap-x-4 gap-y-5 sm:grid-cols-2">
                <Field label="Date" for="date" error={e.date}><DateBox name="date" label="Date" value={f.date} error={e.date} empty="Pick a date" /></Field>
                <Field label="Time" for="start_time" error={e.start_time}>
                  <div class="field">
                    <Icon name="clock" />
                    <TimePicker name="start_time" label="Start time" value={f.start_time} face={f.start_time ? fmtTime(f.start_time) : "Start"} error={e.start_time} />
                    –
                    <TimePicker name="end_time" label="End time" value={f.end_time} face={f.end_time ? fmtTime(f.end_time) : "End (optional)"} after="start_time" />
                  </div>
                </Field>
              </div>
              <Field label="Location" for="location" error={e.location}>
                <div class="field"><Icon name="pin" /><input id="location" name="location" value={f.location} placeholder="Venue, street, city" class="w-full" {...invalid("location", e.location)} /></div>
              </Field>
              <Field label="Time zone" for="timezone" error={e.timezone}>
                <div class="field">
                  <select id="timezone" name="timezone" class="w-full">
                    {[...new Set([f.timezone, ...TIMEZONES])].map((tz) => <option value={tz} selected={tz === f.timezone}>{tz.replaceAll("_", " ")}</option>)}
                  </select>
                </div>
              </Field>
            </section>
            <section class="space-y-5 pt-8">
              <h2 class="text-base font-semibold">RSVP settings</h2>
              <div class="grid gap-x-4 gap-y-5 sm:grid-cols-2">
                <Field label="Capacity" for="capacity" error={e.capacity}>
                  <label class="field gap-1"><input id="capacity" name="capacity" inputmode="numeric" value={f.capacity || ""} placeholder="No limit" class="peer field-sizing-content max-w-20 min-w-4" {...invalid("capacity", e.capacity)} /><span class="peer-placeholder-shown:hidden">guests</span></label>
                </Field>
                <Field label="RSVP by" for="rsvp_by" error={e.rsvp_by} hint="Leave empty to accept replies until the event starts.">
                  <DateBox name="rsvp_by" label="RSVP by" value={f.rsvp_by} error={e.rsvp_by} empty="No deadline" />
                </Field>
                <Field label="Extra guests per reply" for="max_extra_guests" error={e.max_extra_guests} hint="They count toward capacity.">
                  <div class="field"><input id="max_extra_guests" name="max_extra_guests" inputmode="numeric" value={f.max_extra_guests} class="w-full" {...invalid("max_extra_guests", e.max_extra_guests)} /></div>
                </Field>
              </div>
            </section>
          </div>

          <aside class="rounded-xl border border-zinc-200 p-5 lg:sticky lg:top-8" aria-label="Guest preview">
            <div class="flex justify-between text-xs text-zinc-500">
              <span>Guest preview</span><span data-preview="capacity">{f.capacity ? `${f.capacity} spots` : ""}</span>
            </div>
            <img data-preview-image data-saved={image} src={removeImage ? undefined : image} hidden={!image || removeImage} alt="" class="mt-4 aspect-3/1 w-full rounded-lg border border-zinc-200 object-cover" style={cropStyle(position)} />
            <p class="mt-4 text-base font-semibold wrap-anywhere" data-preview="name">{f.name || "Untitled event"}</p>
            <ul class="mt-3 space-y-2 text-zinc-500">
              <PreviewLine icon="calendar" name="when">
                {f.date ? fmtDate(f.date, { weekday: "short", month: "short", day: "numeric" }) + (f.start_time ? ` · ${fmtTime(f.start_time)}` : "") : "Date and time"}
              </PreviewLine>
              <PreviewLine icon="pin" name="location">{place || "Location"}</PreviewLine>
            </ul>
            <div class="mt-4 grid grid-cols-3 gap-2 text-center text-xs font-medium" aria-hidden="true">
              <span class="rounded-lg bg-zinc-800 py-2 text-white">Going</span>
              <span class="rounded-lg border border-zinc-200 py-2">Maybe</span>
              <span class="rounded-lg border border-zinc-200 py-2">Can't go</span>
            </div>
          </aside>
        </div>
      </form>
    </HostPage>
  );
}

const PreviewLine = ({ icon, name, children }: { icon: IconName; name: string; children?: unknown }) => (
  <li class="flex items-center gap-2"><Icon name={icon} /><span class="min-w-0 wrap-anywhere" data-preview={name}>{children as string}</span></li>
);

const DateBox = ({ name, label, value, error, empty }: { name: string; label: string; value: string; error?: string; empty: string }) => (
  <DatePicker name={name} label={label} value={value} error={error} face={value ? fmtDate(value, { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : empty} />
);

const STATUSES: [RsvpStatus, string][] = [["going", "Going"], ["maybe", "Maybe"], ["declined", "Can’t go"], ["waitlist", "Waitlist"]];

export function EventDetailPage(props: { host: Host; event: PublishedEvent; rsvps: Rsvp[]; tab: RsvpStatus; origin: string; notice?: string }) {
  const { host, event: e, rsvps, tab, origin, notice } = props;
  // "Going" counts people, since that's what fills the room. The rest count replies.
  const count = (s: RsvpStatus) => (s === "going" ? headcount(rsvps, s) : rsvps.filter((r) => r.status === s).length);
  const guests = rsvps.filter((r) => r.status === tab);
  const url = `${origin}/r/${e.slug}`;
  const loc = splitLocation(e.location);
  const time = fmtRange(e.start_time, e.end_time).toLowerCase();
  const lastDay = e.rsvp_by || e.date;
  const closed = e.rsvp_closes_at <= Date.now();
  const extra = e.max_extra_guests;
  return (
    <HostPage title={e.name} host={host}>
      <a href="/" class="mt-2 inline-flex items-center gap-1.5 text-zinc-500 hover:text-zinc-800"><Icon name="left" weight={2} />Your events</a>
      <div class="mt-3 mb-8 flex flex-wrap items-start justify-between gap-4">
        <div class="min-w-0">
          <h1 class="text-2xl font-semibold tracking-tight wrap-anywhere">{e.name}</h1>
          <div class="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-zinc-500">
            <Meta icon="calendar">{fmtDate(e.date, { weekday: "long", month: "long", day: "numeric" })}, {time}</Meta>
            <Meta icon="pin">{loc.short}</Meta>
          </div>
        </div>
        <a href={`/events/${e.id}/edit`} class="btn btn-secondary"><Icon name="edit" weight={2} />Edit</a>
      </div>
      {notice && <Notice error>{notice}</Notice>}

      <dl class="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-zinc-200 bg-zinc-200 md:grid-cols-4">
        {STATUSES.map(([s, label]) => (
          <div class="min-h-26 bg-white p-5 pt-4">
            <dt class="text-zinc-500">{label}</dt>
            <dd>
              <span class="text-2xl font-semibold">{count(s)}</span>
              {s === "going" && e.capacity && <><span class="text-zinc-500"> of {e.capacity} spots</span><div class="mt-3"><Progress value={count(s)} max={e.capacity} /></div></>}
            </dd>
          </div>
        ))}
      </dl>

      <div class="mt-8 grid grid-cols-1 items-start gap-8 lg:grid-cols-[1fr_308px]">
        <section class="min-w-0">
          <div class="flex items-center justify-between gap-4">
            <h2 class="text-base font-semibold">Guests</h2>
            <label class="field min-h-8 w-50 min-w-0 text-[13px]"><Icon name="search" class="size-3.5 text-zinc-500" weight={2.5} /><input type="search" placeholder="Search guests" aria-label="Search guests" class="w-full" data-search /></label>
          </div>
          <nav class="mt-4 flex gap-6 overflow-x-auto border-b border-zinc-200" aria-label="Filter guests">
            {STATUSES.map(([s, label]) => (
              <a href={`/events/${e.id}${s === "going" ? "" : `?tab=${s}`}`} class="tab mb-0 shrink-0" aria-current={s === tab ? "page" : undefined}>
                {label} <span class="font-normal text-zinc-400">{count(s)}</span>
              </a>
            ))}
          </nav>
          {guests.length === 0 && <p class="py-12 text-center text-zinc-500">{tab === "waitlist" ? "Nobody is waiting." : "No replies here yet."}</p>}
          <ul>
            {guests.map((r) => (
              <li class="group flex items-center gap-3 border-b border-zinc-200 py-3" data-guest={`${r.name} ${r.email}`.toLowerCase()}>
                <Avatar name={r.name} />
                <div class="min-w-0 flex-1">
                  <p class="font-medium wrap-anywhere" title={r.email}>{r.name}</p>
                  <p class="text-[13px] whitespace-pre-line text-zinc-500 wrap-anywhere">{r.note ? `“${r.note}”` : "No note"}</p>
                </div>
                {r.extra_guests > 0 && <span class="text-[13px] text-zinc-500">+{r.extra_guests}</span>}
                {tab === "waitlist" && <form method="post" action={`/events/${e.id}/guests/${r.id}/promote`}><button class="btn btn-secondary btn-sm">Move to going</button></form>}
                <div class="flex w-18 items-center justify-end">
                  <time class="text-xs text-zinc-400 group-focus-within:hidden group-hover:hidden [@media(hover:none)]:hidden">{timeAgo(r.updated_at, Date.now(), e.timezone)}</time>
                  <details class="relative -my-1 [@media(hover:hover)]:not-group-hover:not-group-focus-within:sr-only" data-menu>
                    <summary class="grid size-8 place-items-center rounded-md text-zinc-400 hover:bg-zinc-100" aria-label={`More for ${r.name}`}><Icon name="dots" class="size-5" /></summary>
                    <div class="menu">
                      <a href={`mailto:${r.email}`}>Email guest</a>
                      <button type="button" class="text-red-600" data-dialog={`remove-${r.id}`}>Remove</button>
                    </div>
                  </details>
                </div>
                <dialog id={`remove-${r.id}`} aria-labelledby={`remove-${r.id}-title`}>
                  <h2 id={`remove-${r.id}-title`} class="text-base font-semibold">Remove {r.name}?</h2>
                  <p class="mt-2 text-zinc-500">Their reply is deleted and they aren't notified. They can still reply again with the RSVP link.</p>
                  <div class="mt-6 flex justify-end gap-2">
                    <button type="button" class="btn btn-secondary" data-close>Cancel</button>
                    <form method="post" action={`/events/${e.id}/guests/${r.id}/remove`}><button class="btn btn-danger">Remove</button></form>
                  </div>
                </dialog>
              </li>
            ))}
          </ul>
          <p class="py-12 text-center text-zinc-500" data-no-match hidden>No guests match your search.</p>
        </section>

        <aside class="space-y-4">
          <section class="rounded-xl border border-zinc-200 p-5">
            <h2 class="text-base font-semibold">RSVP link</h2>
            <div class="mt-3 flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-[3px] pl-3">
              <span class="min-w-0 flex-1 truncate text-[13px] text-zinc-500">{url.replace(/^https?:\/\//, "")}</span>
              <CopyButton url={url} label="Copy" icon="copy" />
            </div>
            <p class="mt-2 text-xs text-zinc-500">
              {closed ? "RSVPs are closed." : `Anyone with the link can RSVP until ${fmtDate(lastDay, { month: "short", day: "numeric" })}.`}
            </p>
          </section>
          <section class="rounded-xl border border-zinc-200 p-5">
            <h2 class="text-base font-semibold">Details</h2>
            <ul class="mt-4 space-y-4">
              <Detail icon="calendar" title={fmtDate(e.date, { weekday: "short", month: "short", day: "numeric", year: "numeric" })} sub={`${time} ${tzAbbrev(e.starts_at, e.timezone)}`} />
              <Detail icon="pinOutline" title={loc.venue} sub={loc.address} />
              <Detail icon="group" title={e.capacity ? `${e.capacity} spots` : "No guest limit"} sub={extra ? `Guests can bring ${extra === 1 ? "one +1" : `up to ${extra} others`}` : "No extra guests"} />
            </ul>
            {e.description && <p class="mt-4 whitespace-pre-line text-zinc-500 wrap-anywhere">{e.description}</p>}
          </section>
        </aside>
      </div>
    </HostPage>
  );
}

const Detail = ({ icon, title, sub }: { icon: IconName; title: string; sub: string }) => (
  <li class="flex gap-3"><Icon name={icon} class="size-6" /><div class="min-w-0 wrap-anywhere"><p>{title}</p>{sub && <p class="text-zinc-500">{sub}</p>}</div></li>
);
