// Progressive enhancement only: every form works without this file.
document.documentElement.classList.add("js");

const fmtDate = (value, opts) => new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
const fmtTime = (value) => {
  const [h, m] = value.split(":");
  return `${h % 12 || 12}:${m} ${h < 12 ? "AM" : "PM"}`;
};

document.addEventListener("click", async (e) => {
  for (const menu of document.querySelectorAll("[data-menu][open]")) {
    if (!menu.contains(e.target) || e.target.closest(".menu button")) menu.open = false;
  }

  const copy = e.target.closest("[data-copy]");
  if (copy) {
    const label = copy.querySelector("span");
    label.dataset.label ??= label.textContent;
    try {
      await navigator.clipboard.writeText(copy.dataset.copy);
      label.textContent = "Copied";
    } catch {
      prompt("Copy this link:", copy.dataset.copy);
    }
    setTimeout(() => (label.textContent = label.dataset.label), 1500);
  }

  const opener = e.target.closest("[data-dialog]");
  if (opener) document.getElementById(opener.dataset.dialog).showModal();
  if (e.target.closest("[data-close]")) e.target.closest("dialog").close();

  const step = e.target.closest("[data-step]");
  if (step) {
    const input = step.parentElement.querySelector("input");
    input.value = Math.min(input.max, Math.max(input.min, Number(input.value) + Number(step.dataset.step)));
  }

  if (e.target.matches(".picker input")) {
    try { e.target.showPicker(); } catch { /* Typing still works. */ }
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  for (const menu of document.querySelectorAll("[data-menu][open]")) {
    menu.open = false;
    menu.querySelector("summary").focus();
  }
});

document.addEventListener("input", (e) => {
  if (e.target.matches("[data-search]")) {
    const q = e.target.value.trim().toLowerCase();
    const rows = [...document.querySelectorAll("[data-guest]")];
    for (const row of rows) row.hidden = !row.dataset.guest.includes(q);
    document.querySelector("[data-no-match]").hidden = !rows.length || rows.some((row) => !row.hidden);
  }
  const form = e.target.closest("[data-event-form]");
  if (form) refreshEventForm(form);
});

function refreshEventForm(form) {
  const get = (name) => form.elements[name].value.trim();
  const face = (name, text, empty) => {
    const el = form.elements[name].parentElement.querySelector("[data-face]");
    el.textContent = text || empty;
    el.classList.toggle("text-zinc-400", !text);
  };
  const show = (name, text) => (form.querySelector(`[data-preview="${name}"]`).textContent = text);

  const [date, start, end, rsvpBy] = ["date", "start_time", "end_time", "rsvp_by"].map(get);
  const long = { weekday: "short", month: "short", day: "numeric", year: "numeric" };
  face("date", date && fmtDate(date, long), "Pick a date");
  face("rsvp_by", rsvpBy && fmtDate(rsvpBy, long), "No deadline");
  face("start_time", start && fmtTime(start), "Start");
  face("end_time", end && fmtTime(end), "End");

  const place = get("location").split(",").map((p) => p.trim()).filter(Boolean);
  show("name", get("name") || "Untitled event");
  show("when", date ? fmtDate(date, { weekday: "short", month: "short", day: "numeric" }) + (start ? ` · ${fmtTime(start)}` : "") : "Date and time");
  show("location", (place.length > 2 ? [place[0], place.at(-1)] : place).join(", ") || "Location");
  show("capacity", /^[1-9]\d*$/.test(get("capacity")) ? `${get("capacity")} spots` : "");
}

// Browsers may restore typed values when you come back to the form.
window.addEventListener("pageshow", () => document.querySelectorAll("[data-event-form]").forEach(refreshEventForm));
