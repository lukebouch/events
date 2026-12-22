import { splitLocation, type PublicEvent } from "../events";
import { imageUrl, smallImageUrl } from "../images";
import { headcount, type Rsvp, type RsvpErrors, type RsvpFields } from "../rsvps";
import { fmtDate, fmtRange, tzAbbrev } from "../time";
import { Icon, type IconName } from "./icons";
import { Avatar, Field, FieldError, invalid, Notice, Page } from "./ui";

type Props = {
  event: PublicEvent; rsvps: Rsvp[]; fields: RsvpFields; errors: RsvpErrors;
  /** Set when the guest opened their private link. */
  mine?: Rsvp; notice?: { text: string; error?: boolean };
};

const STATUS_LINE = {
  going: "You're going.", maybe: "You replied maybe.", declined: "You can't make it.",
  waitlist: "You're on the waitlist. The host will let you in if a spot opens up.",
};

export function RsvpPage({ event: e, rsvps, fields: f, errors, mine, notice }: Props) {
  const loc = splitLocation(e.location);
  const going = rsvps.filter((r) => r.status === "going").toReversed();
  const people = headcount(rsvps, "going");
  const closed = e.rsvp_closes_at <= Date.now();
  const lastDay = fmtDate(e.rsvp_by || e.date, { month: "long", day: "numeric" });
  const hostFirst = e.host_name.split(" ")[0];
  return (
    <Page title={e.name}>
      <header class="flex h-16 items-center justify-between gap-4 border-b border-zinc-200 px-5 sm:px-8">
        <span class="font-semibold">Events</span>
        <span class="truncate text-xs text-zinc-500">You were invited by {e.host_name}</span>
      </header>
      <main class="mx-auto grid max-w-[1280px] grid-cols-1 items-start gap-10 px-5 py-10 min-[1320px]:px-0 lg:grid-cols-[1fr_360px]">
        <div class="min-w-0">
          {e.image && (
            <a href={imageUrl(e.image)} target="_blank" class="mb-8 block w-fit rounded-xl" title="Open full size">
              <img src={smallImageUrl(e.image)} alt={`Promo graphic for ${e.name}`} class="max-h-140 max-w-full rounded-xl border border-zinc-200" />
            </a>
          )}
          <div class="w-14 overflow-hidden rounded-lg border border-zinc-200 text-center">
            <p class="border-b border-zinc-200 bg-zinc-50 py-0.5 text-xs text-zinc-500">{fmtDate(e.date, { month: "short" })}</p>
            <p class="py-0.5 text-xl font-semibold">{fmtDate(e.date, { day: "numeric" })}</p>
          </div>
          <h1 class="mt-5 text-[32px] leading-tight font-semibold tracking-tight wrap-anywhere">{e.name}</h1>
          <p class="mt-3 flex items-center gap-2 text-zinc-500"><Avatar name={e.host_name} class="size-6 text-[10px]" /><span>Hosted by <span class="font-medium text-zinc-800">{e.host_name}</span></span></p>

          <ul class="mt-8 divide-y divide-zinc-200 border-y border-zinc-200">
            <Info icon="calendar" title={fmtDate(e.date, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}>
              {fmtRange(e.start_time, e.end_time)} {tzAbbrev(e.starts_at, e.timezone)}
            </Info>
            <Info icon="pinOutline" title={loc.venue}>
              {loc.address && `${loc.address} · `}
              <a class="underline underline-offset-2 hover:text-zinc-800" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.location)}`}>Open in Maps</a>
            </Info>
            <Info icon="ticket" title={e.capacity ? `Free · ${e.capacity} seats` : "Free"}>{closed ? "RSVPs are closed" : `Reply by ${lastDay}`}</Info>
          </ul>

          {e.description && (
            <section class="mt-8">
              <h2 class="text-base font-semibold">About</h2>
              <p class="mt-2 whitespace-pre-line wrap-anywhere">{e.description}</p>
            </section>
          )}
          {going.length > 0 && (
            <section class="mt-8">
              <h2 class="text-base font-semibold">Who's coming</h2>
              <div class="mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-2">
                <div class="flex -space-x-1.5">{going.slice(0, 5).map((r) => <Avatar name={r.name} class="size-7.5 ring-2 ring-white" />)}</div>
                <p class="text-zinc-500">{goingLine(going, people)}</p>
              </div>
            </section>
          )}
        </div>

        <section class="rounded-xl border border-zinc-200 p-6" aria-labelledby="rsvp-title">
          {notice && <Notice error={notice.error}>{notice.text}</Notice>}
          <h2 id="rsvp-title" class="text-base font-semibold">{mine ? "Your reply" : closed ? "RSVPs are closed" : "Are you coming?"}</h2>
          <p class="mt-1 text-zinc-500">
            {mine ? STATUS_LINE[mine.status] : closed ? `Contact ${hostFirst} if you have a question.` : `Let ${hostFirst} know by ${lastDay}.`}
            {mine && closed && " RSVPs are closed, so it can't be changed here."}
          </p>
          {!closed && <RsvpForm event={e} fields={f} errors={errors} mine={mine} full={e.capacity !== null && people >= e.capacity} />}
        </section>
      </main>
    </Page>
  );
}

function RsvpForm({ event: e, fields: f, errors, mine, full }: { event: PublicEvent; fields: RsvpFields; errors: RsvpErrors; mine?: Rsvp; full: boolean }) {
  const choices: [RsvpFields["status"], string, IconName][] = [["going", "Going", "check"], ["maybe", "Maybe", "question"], ["declined", "Can't go", "x"]];
  const max = e.max_extra_guests;
  return (
    <form method="post" class="group/form mt-5 space-y-5" novalidate>
      <fieldset>
        <legend class="sr-only">Your reply</legend>
        <div class="grid grid-cols-3 gap-2">
          {choices.map(([value, label, icon]) => (
            <label class="relative flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border border-zinc-200 py-3 font-medium shadow-xs hover:bg-zinc-50 has-checked:border-zinc-800 has-checked:ring-1 has-checked:ring-zinc-800 has-focus-visible:outline-2 has-focus-visible:outline-offset-3 [&:not(:has(:checked))_svg]:text-zinc-400">
              <input type="radio" name="status" value={value} checked={f.status === value} class="absolute inset-0 opacity-0" />
              <Icon name={icon} class="size-5" />{label}
            </label>
          ))}
        </div>
        {errors.status && <FieldError id="status">{errors.status}</FieldError>}
        {full && mine?.status !== "going" && <p class="mt-2.5 text-[13px] text-zinc-500">This event is full. Reply “Going” to join the waitlist.</p>}
      </fieldset>
      <Field label="Your name" for="name" error={errors.name}>
        <div class="field"><input id="name" name="name" autocomplete="name" value={f.name} class="w-full" {...invalid("name", errors.name)} /></div>
      </Field>
      <Field label="Email" for="email" error={errors.email}>
        <div class={`field ${mine ? "bg-zinc-50 text-zinc-500" : ""}`}><input id="email" name="email" type="email" autocomplete="email" value={f.email} readonly={!!mine} class="w-full" {...invalid("email", errors.email)} /></div>
      </Field>
      {max > 0 && (
        <div class="group-has-[[value=declined]:checked]/form:hidden">
          <div class="flex items-center justify-between gap-4 pt-2">
            <div>
              <label for="extra_guests" class="font-medium">Bringing guests</label>
              <p class="text-xs text-zinc-500">Up to {max} extra {max === 1 ? "guest" : "guests"}</p>
            </div>
            <div class="flex h-8 items-center rounded-lg border border-zinc-200" data-stepper>
              <button type="button" class="grid h-full w-8 place-items-center text-zinc-500" aria-label="Fewer guests" data-step="-1"><Icon name="minus" class="size-3.5" weight={2} /></button>
              <input id="extra_guests" name="extra_guests" type="number" min="0" max={max} value={Number.isInteger(f.extra_guests) ? f.extra_guests : 0} class="w-6 text-center font-medium outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" {...invalid("extra_guests", errors.extra_guests)} />
              <button type="button" class="grid h-full w-8 place-items-center text-zinc-500" aria-label="More guests" data-step="1"><Icon name="plus" class="size-3.5" weight={2} /></button>
            </div>
          </div>
          {errors.extra_guests && <FieldError id="extra_guests">{errors.extra_guests}</FieldError>}
        </div>
      )}
      <Field label="Note to host" for="note" optional error={errors.note}>
        <div class="field py-2.5"><textarea id="note" name="note" rows={2} maxlength={1000} class="field-sizing-content min-h-12 w-full resize-none" {...invalid("note", errors.note)}>{f.note}</textarea></div>
      </Field>
      <div>
        <button class="btn btn-primary w-full">{mine ? "Update reply" : "Send reply"}</button>
        <p class="mt-3 text-center text-xs text-zinc-500">{mine ? "This page is private to you. Don't share its link." : "We'll email you a link to change your reply."}</p>
      </div>
    </form>
  );
}

function goingLine(going: Rsvp[], people: number): string {
  const names = going.slice(0, 2).map((r) => r.name.split(" ")[0]);
  const others = people - names.length;
  if (others) names.push(`${others} ${others === 1 ? "other" : "others"}`);
  const list = names.length > 2 ? `${names[0]}, ${names[1]} and ${names[2]}` : names.join(" and ");
  return `${list} ${people === 1 ? "is" : "are"} going`;
}

const Info = ({ icon, title, children }: { icon: IconName; title: string; children?: unknown }) => (
  <li class="flex gap-4 py-4"><Icon name={icon} class="mt-0.5 size-5 text-zinc-400" /><div class="min-w-0 wrap-anywhere"><p class="font-medium">{title}</p><p class="text-zinc-500">{children as string}</p></div></li>
);
