import { html } from "hono/html";
import type { PublicEvent } from "./events";
import type { Rsvp } from "./rsvps";
import { fmtDate, fmtRange, tzAbbrev } from "./time";

type Message = { to: string; subject: string; lines: string[]; action: { label: string; url: string } };

/** The only place that talks to an email provider. Failures are logged, never thrown at the user. */
async function send(env: Env, { to, subject, lines, action }: Message) {
  const body = await html`<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#27272a;max-width:480px">
${lines.map((l) => html`<p>${l}</p>`)}
<p><a href="${action.url}" style="display:inline-block;background:#27272a;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">${action.label}</a></p>
</div>`;
  try {
    await env.EMAIL.send({
      to, subject, from: { email: env.EMAIL_FROM as string, name: "Events" },
      html: String(body), text: [...lines, `${action.label}: ${action.url}`].join("\n\n"),
    });
  } catch (err) {
    console.error("Email failed", { subject, code: (err as { code?: string }).code, message: (err as Error).message });
  }
}

export const sendLoginLink = (env: Env, to: string, url: string) =>
  send(env, {
    to, subject: "Sign in to Events",
    lines: ["Use this link to sign in. It works once and expires in 15 minutes.", "If you didn't ask for it, ignore this email."],
    action: { label: "Sign in", url },
  });

const when = (e: PublicEvent) =>
  `${fmtDate(e.date, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}, ${fmtRange(e.start_time, e.end_time)} ${tzAbbrev(e.starts_at, e.timezone)}`;

const SUBJECT = { going: "You're going", maybe: "You replied maybe", declined: "You can't make it", waitlist: "You're on the waitlist" };

export const sendReplyLink = (env: Env, event: PublicEvent, rsvp: Rsvp, url: string) =>
  send(env, {
    to: rsvp.email, subject: `${SUBJECT[rsvp.status]}: ${event.name}`,
    lines: [
      `${SUBJECT[rsvp.status]}: ${event.name}.`, `${when(event)}\n${event.location}`,
      "Use this link to see or change your reply. Keep it to yourself, since anyone with it can edit your reply.",
    ],
    action: { label: "Change your reply", url },
  });

export const sendPromoted = (env: Env, event: PublicEvent, rsvp: Rsvp, url: string) =>
  send(env, {
    to: rsvp.email, subject: `A spot opened up: ${event.name}`,
    lines: [`You're off the waitlist and going to ${event.name}.`, `${when(event)}\n${event.location}`, "Can't make it any more? Change your reply so someone else can come."],
    action: { label: "See your reply", url },
  });
