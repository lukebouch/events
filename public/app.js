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
  if (form && e.target.matches("[name=image], [name=remove_image]")) refreshImage(form);
});

/** Previews the chosen picture, or the saved one unless it's being removed. */
function refreshImage(form) {
  const imgs = form.querySelectorAll("[data-preview-image]");
  const file = form.elements.image.files[0];
  const src = file ? URL.createObjectURL(file) : form.elements.remove_image?.checked ? "" : imgs[0].dataset.saved;
  URL.revokeObjectURL(imgs[0].src);
  for (const img of imgs) {
    if (src) img.src = src;
    else img.removeAttribute("src");
    img.hidden = !src;
  }
  form.querySelector("[data-banner]").hidden = !src;
}

/** Lets hosts drag a picture to choose which part its banner shows. */
function setUpBanner(banner) {
  const img = banner.querySelector("img");
  const range = banner.querySelector("input");
  const hint = banner.querySelector("[data-drag-hint]");
  let drag;

  /** How far the picture sticks out of the banner. One side is always 0, give or take rounding. */
  const overflow = () => {
    const { clientWidth: w, clientHeight: h, naturalWidth, naturalHeight } = img;
    const scale = Math.max(w / naturalWidth, h / naturalHeight);
    return { x: naturalWidth * scale - w, y: naturalHeight * scale - h };
  };
  const show = () => {
    for (const el of range.form.querySelectorAll("[data-preview-image]")) el.style.objectPosition = `${range.value}% ${range.value}%`;
  };

  img.addEventListener("load", () => {
    const { x, y } = overflow();
    const crops = Math.max(x, y) >= 1;
    range.hidden = hint.hidden = !crops;
    for (const name of ["cursor-grab", "active:cursor-grabbing", "touch-none"]) banner.classList.toggle(name, crops);
  });
  range.addEventListener("input", show);
  range.form.elements.image.addEventListener("change", () => {
    range.value = range.form.elements.image.files.length ? 50 : range.defaultValue; // A new picture starts in the middle.
    show();
  });
  img.addEventListener("pointerdown", (e) => {
    if (range.hidden || e.button) return;
    const { x, y } = overflow();
    drag = { axis: x > y ? "clientX" : "clientY", size: Math.max(x, y), value: Number(range.value) };
    drag.start = e[drag.axis];
    img.setPointerCapture(e.pointerId);
  });
  img.addEventListener("pointermove", (e) => {
    if (!drag) return;
    range.value = drag.value - ((e[drag.axis] - drag.start) / drag.size) * 100;
    hint.hidden = true;
    show();
  });
  img.addEventListener("lostpointercapture", () => (drag = undefined));
  show();
}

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
  face("end_time", end && fmtTime(end), "End (optional)");

  const place = get("location").split(",").map((p) => p.trim()).filter(Boolean);
  show("name", get("name") || "Untitled event");
  show("when", date ? fmtDate(date, { weekday: "short", month: "short", day: "numeric" }) + (start ? ` · ${fmtTime(start)}` : "") : "Date and time");
  show("location", (place.length > 2 ? [place[0], place.at(-1)] : place).join(", ") || "Location");
  show("capacity", /^[1-9]\d*$/.test(get("capacity")) ? `${get("capacity")} spots` : "");
}

const isoDate = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const today = () => {
  const now = new Date();
  return isoDate(now.getFullYear(), now.getMonth(), now.getDate());
};
const addDays = (value, days) => {
  const [y, m, d] = value.split("-").map(Number);
  return isoDate(y, m - 1, d + days);
};
/** Same day in another month, or that month's last day if it's shorter. */
const addMonths = (value, months) => {
  const [y, m, d] = value.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return isoDate(y, m - 1 + months, Math.min(d, lastDay));
};
const weekday = (value) => new Date(`${value}T00:00:00Z`).getUTCDay();

/** Wires up what both pickers share. `open` draws the popup and `focus` finds what to focus in it. */
function setUpPicker(root, open, focus) {
  const input = root.querySelector("input");
  const popup = root.querySelector("[popover]");
  for (const label of [...input.labels]) label.htmlFor = root.querySelector(".picker-button").id;
  popup.addEventListener("beforetoggle", (e) => e.newState === "open" && open());
  popup.addEventListener("toggle", (e) => e.newState === "open" && focus()?.focus());
  const choose = (value) => {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    popup.hidePopover();
  };
  return { input, popup, choose };
}

function setUpTimePicker(root) {
  const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const { input, popup, choose } = setUpPicker(root, () => {
    const start = root.dataset.after && input.form.elements[root.dataset.after].value;
    const times = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`);
    // Keep a saved time that isn't on a quarter hour.
    if (input.value && !times.includes(input.value)) times.push(input.value);
    // End times begin just after the start and run past midnight.
    const order = (time) => (minutes(time) - (start ? minutes(start) + 1 : 0) + 1440) % 1440;
    times.sort((a, b) => order(a) - order(b));
    popup.replaceChildren(...(root.dataset.after ? ["", ...times] : times).map((time) => {
      const option = document.createElement("button");
      option.type = "button";
      option.role = "option";
      option.tabIndex = -1;
      option.dataset.time = time;
      option.textContent = time ? fmtTime(time) : "No end time";
      option.setAttribute("aria-selected", time === input.value);
      return option;
    }));
  }, () => {
    const option = popup.querySelector(`[data-time="${input.value || (root.dataset.after ? "" : "18:00")}"]`);
    option.scrollIntoView({ block: "center" });
    return option;
  });

  popup.addEventListener("click", (e) => {
    const option = e.target.closest("[data-time]");
    if (option) choose(option.dataset.time);
  });
  popup.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const options = [...popup.children];
    const at = options.indexOf(document.activeElement);
    let next = {
      ArrowUp: options[Math.max(at - 1, 0)], ArrowDown: options[Math.min(at + 1, options.length - 1)],
      Home: options[0], End: options.at(-1),
    }[e.key];
    // Typing a digit jumps to the next hour that starts with it.
    if (/^\d$/.test(e.key)) next = [...options.slice(at + 1), ...options].find((o) => o.textContent.startsWith(e.key) && o.dataset.time.endsWith(":00"));
    if (!next) return;
    e.preventDefault();
    next.focus();
  });
}

function setUpDatePicker(root) {
  const days = root.querySelector("[data-days]");
  let cursor; // The day arrow keys move from. Its month is the one on screen.
  const { input, popup, choose } = setUpPicker(root, () => {
    show(input.value || today());
    root.querySelector("[data-clear]").disabled = !input.value;
  }, () => days.querySelector('[tabindex="0"]'));

  const show = (value, focus) => {
    cursor = value;
    const first = `${cursor.slice(0, 8)}01`;
    const start = addDays(first, -weekday(first));
    root.querySelector("[data-month]").textContent = fmtDate(cursor, { month: "long", year: "numeric" });
    days.replaceChildren(...Array.from({ length: 6 }, (_, week) => {
      const row = document.createElement("tr");
      for (let i = 0; i < 7; i++) {
        const date = addDays(start, week * 7 + i);
        const day = document.createElement("button");
        day.type = "button";
        day.className = "day";
        day.dataset.date = date;
        day.textContent = Number(date.slice(8));
        day.tabIndex = date === cursor ? 0 : -1;
        day.ariaLabel = fmtDate(date, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
        if (date === today()) day.setAttribute("aria-current", "date");
        day.toggleAttribute("data-outside", date.slice(0, 7) !== cursor.slice(0, 7));
        const cell = row.insertCell();
        cell.setAttribute("aria-selected", date === input.value);
        cell.append(day);
      }
      return row;
    }));
    if (focus) days.querySelector('[tabindex="0"]').focus();
  };

  popup.addEventListener("click", (e) => {
    const target = e.target.closest("button");
    if (!target) return;
    if (target.dataset.date) choose(target.dataset.date);
    else if (target.dataset.months) show(addMonths(cursor, Number(target.dataset.months)));
    else choose("today" in target.dataset ? today() : "");
  });

  days.addEventListener("keydown", (e) => {
    const next = {
      ArrowLeft: () => addDays(cursor, -1),
      ArrowRight: () => addDays(cursor, 1),
      ArrowUp: () => addDays(cursor, -7),
      ArrowDown: () => addDays(cursor, 7),
      Home: () => addDays(cursor, -weekday(cursor)),
      End: () => addDays(cursor, 6 - weekday(cursor)),
      PageUp: () => addMonths(cursor, e.shiftKey ? -12 : -1),
      PageDown: () => addMonths(cursor, e.shiftKey ? 12 : 1),
    }[e.key];
    if (!next || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    show(next(), true);
  });
}

document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll("[data-date-picker]").forEach(setUpDatePicker);
  document.querySelectorAll("[data-time-picker]").forEach(setUpTimePicker);
  document.querySelectorAll("[data-banner]").forEach(setUpBanner);
});

// Browsers may restore typed values when you come back to the form.
window.addEventListener("pageshow", () => document.querySelectorAll("[data-event-form]").forEach((form) => {
  refreshEventForm(form);
  refreshImage(form);
}));
