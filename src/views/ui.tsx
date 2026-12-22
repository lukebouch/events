import type { Child, PropsWithChildren } from "hono/jsx";
import { html } from "hono/html";
import type { Host } from "../auth";
import { Icon } from "./icons";

export function Page({ title, children }: PropsWithChildren<{ title: string }>) {
  return html`<!doctype html>${(
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{title}</title>
        <link rel="icon" href="/icon.svg" />
        <link rel="preload" href="/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin="" />
        <link rel="stylesheet" href="/app.css" />
        <script src="/app.js"></script>
      </head>
      <body>{children}</body>
    </html>
  )}`;
}

export function HostPage({ title, host, children }: PropsWithChildren<{ title: string; host: Host }>) {
  return (
    <Page title={`${title} · Events`}>
      <header class="flex h-16 items-center justify-between border-b border-zinc-200 px-6">
        <a href="/" class="text-base font-semibold">Events</a>
        <details class="relative" data-menu>
          <summary class="rounded-full" aria-label="Account menu"><Avatar name={host.name || host.email} /></summary>
          <div class="menu">
            <p class="truncate px-2.5 py-1.5 text-[13px] text-zinc-500">{host.email}</p>
            <a href="/profile">Your name</a>
            <form method="post" action="/logout"><button>Sign out</button></form>
          </div>
        </details>
      </header>
      <main class="mx-auto max-w-[1280px] px-5 py-8 min-[1320px]:px-0">{children}</main>
    </Page>
  );
}

/** Centered single-purpose page: sign in, profile, not found. */
export function SmallPage({ title, lead, children }: PropsWithChildren<{ title: string; lead?: Child }>) {
  return (
    <Page title={`${title} · Events`}>
      <main class="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-12">
        <h1 class="text-2xl font-semibold tracking-tight">{title}</h1>
        {lead && <p class="mt-2 text-zinc-500">{lead}</p>}
        <div class="mt-6">{children}</div>
      </main>
    </Page>
  );
}

export function Avatar({ name, class: cls = "size-8" }: { name: string; class?: string }) {
  const words = name.split(/\s+/).filter(Boolean);
  const initials = [words[0], words.length > 1 ? words.at(-1) : ""].map((w) => (w ? [...w][0] : "")).join("");
  return (
    <span aria-hidden="true" class={`grid shrink-0 place-items-center rounded-full border border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-500 uppercase ${cls}`}>
      {initials}
    </span>
  );
}

export function Progress({ value, max }: { value: number; max: number }) {
  return (
    <div class="h-1 overflow-hidden rounded-full bg-zinc-200">
      <div class="h-full bg-zinc-800" style={`width:${Math.min(100, (value / max) * 100)}%`} />
    </div>
  );
}

type FieldProps = PropsWithChildren<{ label: string; for: string; error?: string; hint?: string; optional?: boolean }>;
export function Field({ label, for: id, error, hint, optional, children }: FieldProps) {
  return (
    <div>
      <label for={id} class="mb-2 block font-medium">
        {label} {optional && <span class="font-normal text-zinc-400">(optional)</span>}
      </label>
      {children}
      {error ? <FieldError id={id}>{error}</FieldError> : hint && <p class="mt-1.5 text-xs text-zinc-500">{hint}</p>}
    </div>
  );
}

export const FieldError = ({ id, children }: PropsWithChildren<{ id: string }>) => (
  <p id={`${id}-error`} class="mt-1.5 text-[13px] text-red-600">{children}</p>
);

/** Attributes that tie an input to the message shown by <Field error>. */
export const invalid = (id: string, error?: string) =>
  error ? { "aria-invalid": "true" as const, "aria-describedby": `${id}-error` } : {};

export function Picker(props: { type: "date" | "time"; name: string; value: string; face: string; label?: string; error?: string }) {
  return (
    <span class={`picker ${props.type === "date" ? "grow" : ""}`}>
      <span data-face class={props.value ? "" : "text-zinc-400"}>{props.face}</span>
      <input type={props.type} id={props.name} name={props.name} value={props.value} aria-label={props.label} {...invalid(props.name, props.error)} />
    </span>
  );
}

export function DeleteDialog({ id, name, action }: { id: string; name: string; action: string }) {
  return (
    <dialog id={id} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} class="text-base font-semibold">Delete “{name}”?</h2>
      <p class="mt-2 text-zinc-500">Its RSVP link stops working and all replies are deleted. Guests aren't notified.</p>
      <div class="mt-6 flex justify-end gap-2">
        <button type="button" class="btn btn-secondary" data-close>Cancel</button>
        <form method="post" action={action}><button class="btn btn-danger">Delete event</button></form>
      </div>
    </dialog>
  );
}

export function CopyButton({ url, label, icon }: { url: string; label: string; icon: "link" | "copy" }) {
  return (
    <button type="button" class="btn btn-secondary btn-sm" data-copy={url}>
      <Icon name={icon} class="size-3.5" weight={2} /><span aria-live="polite">{label}</span>
    </button>
  );
}

export function Notice({ children, error }: PropsWithChildren<{ error?: boolean }>) {
  return (
    <p role="status" class={`mb-6 rounded-lg border px-3 py-2.5 ${error ? "border-red-200 bg-red-50 text-red-700" : "border-zinc-200 bg-zinc-50"}`}>
      {children}
    </p>
  );
}
