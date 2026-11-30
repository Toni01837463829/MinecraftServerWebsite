// Online timeline on the Übersicht page: how many players were online, as a green line with one point
// every 5 minutes (when zoomed far out: one point per hour or day). Scroll through time by dragging (or the
// arrow buttons), zoom with the mouse wheel, two fingers or the + / - buttons. Hovering (or tapping) a point
// shows who was online then.
//
// The data comes from the table online_history in Supabase. The plugin (version 2.6 and newer) writes one
// row every 5 minutes: { time, online_count, players: [{ uuid, name, afk }] }.
"use strict";

window.Timeline = (() => {
  const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
  const STEP = 5 * MIN;                  // the plugin notes who is online every 5 minutes
  const FIRST_LOAD = 8 * DAY;            // read at the start
  const MORE = 30 * DAY;                 // read when scrolling further back
  const MIN_SPAN = 2 * HOUR, MAX_SPAN = 400 * DAY;
  const PRESETS = [["6 Std", 6 * HOUR], ["24 Std", DAY], ["7 Tage", 7 * DAY], ["30 Tage", 30 * DAY]];
  const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
  const PAD = { left: 34, right: 8, top: 10, bottom: 38 };

  const st = {
    samples: new Map(),  // time -> { count, players }
    sorted: [],          // sample times, oldest first
    loadedFrom: Infinity, loadedTo: 0,
    earliest: null,      // oldest row in Supabase (null = none yet)
    started: false, loading: false, missing: false, failed: false,
    view: null,          // { start, end } in millis
    hover: null, pinned: false,
  };
  let pinnedAt = 0;
  let root = null, canvas, ctx, tip, info, buckets = [], layout = null;

  // ---------------------------------------------------------------- reading

  async function rows(query) {
    const cfg = window.SITE_CONFIG || {};
    const base = (cfg.supabaseUrl || location.origin).replace(/\/+$/, "");
    const headers = { apikey: cfg.supabaseKey };
    if ((cfg.supabaseKey || "").startsWith("eyJ")) headers.Authorization = "Bearer " + cfg.supabaseKey;
    const all = [];
    for (let offset = 0; ; offset += 1000) {
      const r = await fetch(`${base}/rest/v1/online_history?${query}&limit=1000&offset=${offset}`, { headers, cache: "no-store" });
      if (!r.ok) {
        const body = await r.text().catch(() => "");
        const e = new Error(`online_history: ${r.status} ${body}`);
        e.missing = /PGRST205|42P01|does not exist/.test(body);
        throw e;
      }
      const page = await r.json();
      all.push(...page);
      if (page.length < 1000) return all;
    }
  }

  function add(list) {
    for (const r of list) {
      const players = Array.isArray(r.players) ? r.players : [];
      st.samples.set(Number(r.time), { count: Number(r.online_count ?? players.length), players });
    }
    st.sorted = [...st.samples.keys()].sort((a, b) => a - b);
  }

  /** Reads [from, to) unless it is already there. */
  async function load(from, to) {
    add(await rows(`select=*&time=gte.${Math.floor(from)}&time=lt.${Math.ceil(to)}&order=time`));
    st.loadedFrom = Math.min(st.loadedFrom, from);
    st.loadedTo = Math.max(st.loadedTo, to);
  }

  async function start() {
    st.started = true;
    st.loading = true;
    try {
      const first = await rows("select=time&order=time.asc&limit=1");
      st.earliest = first.length ? Number(first[0].time) : null;
      const now = Date.now();
      if (st.earliest !== null) await load(Math.max(st.earliest, now - FIRST_LOAD), now + STEP);
      st.missing = st.failed = false;
    } catch (e) {
      console.warn("Could not read the online timeline:", e);
      st.missing = !!e.missing;
      st.failed = !e.missing;
      st.started = false; // try again with the next refresh
    }
    st.loading = false;
    draw();
  }

  /** Every minute (with the rest of the page): read the new rows. A view that shows "now" moves along. */
  async function refresh() {
    if (!st.started || st.loading || st.earliest === null) return start();
    const now = Date.now();
    const following = st.view && st.view.end >= st.loadedTo - STEP;
    try {
      await load(st.loadedTo - STEP, now + STEP);
    } catch (e) { return; }
    if (following) {
      const span = st.view.end - st.view.start;
      st.view = { start: now + 2 * STEP - span, end: now + 2 * STEP };
    }
    draw();
  }

  /** Reads older rows when the view goes further back than what was read. */
  async function loadOlder() {
    if (st.loading || st.earliest === null || !st.view) return;
    if (st.view.start >= st.loadedFrom || st.loadedFrom <= st.earliest) return;
    st.loading = true;
    try {
      const from = Math.max(st.earliest, Math.min(st.view.start, st.loadedFrom - MORE));
      await load(from, st.loadedFrom);
    } catch (e) {
      console.warn("Could not read older timeline rows:", e);
    }
    st.loading = false;
    draw();
    loadOlder();
  }

  // ---------------------------------------------------------------- view

  function defaultView() {
    const end = Date.now() + 2 * STEP;
    return { start: end - DAY, end };
  }

  function clampView(v) {
    let span = Math.min(MAX_SPAN, Math.max(MIN_SPAN, v.end - v.start));
    const latest = Date.now() + 2 * STEP;
    const oldest = (st.earliest ?? Date.now()) - span * 0.25;
    let end = Math.min(latest, v.start + span);
    let s = end - span;
    if (s < oldest) { s = oldest; end = Math.min(latest, s + span); }
    return { start: end - span, end };
  }

  function setView(v) {
    st.view = clampView(v);
    st.pinned = false;
    draw();
    loadOlder();
  }

  function zoom(factor, at) {
    const v = st.view;
    const center = at ?? (v.start + v.end) / 2;
    const span = Math.min(MAX_SPAN, Math.max(MIN_SPAN, (v.end - v.start) * factor));
    const ratio = (center - v.start) / (v.end - v.start);
    setView({ start: center - span * ratio, end: center - span * ratio + span });
  }

  function pan(millis) {
    setView({ start: st.view.start + millis, end: st.view.end + millis });
  }

  /**
   * One point per 5 minutes (every note) while they fit, otherwise one point per hour or day
   * (the most players online at the same time in that hour or day).
   */
  function bucketSize(span, width) {
    if (width / (span / STEP) >= 1.2) return STEP;
    return width / (span / HOUR) >= 1.2 ? HOUR : DAY;
  }

  /** Start of the local hour/day that contains t. */
  function floorTo(t, size) {
    const d = new Date(t);
    if (size >= DAY) { d.setHours(0, 0, 0, 0); return d.getTime(); }
    if (size >= HOUR) { d.setMinutes(0, 0, 0); return d.getTime() - (d.getHours() % (size / HOUR)) * HOUR; }
    return t - (t % size);
  }

  function nextTick(t, size) {
    if (size >= DAY) { const d = new Date(t); d.setDate(d.getDate() + size / DAY); d.setHours(0, 0, 0, 0); return d.getTime(); }
    return t + size;
  }

  /** Index of the first sample at or after t. */
  function firstAt(t) {
    let lo = 0, hi = st.sorted.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (st.sorted[mid] < t) lo = mid + 1; else hi = mid; }
    return lo;
  }

  function makeBuckets(size) {
    const out = [];
    for (let t = floorTo(st.view.start, size); t < st.view.end; t = nextTick(t, size)) {
      const end = nextTick(t, size);
      const people = new Map();
      let max = 0, samples = 0;
      for (let i = firstAt(t); i < st.sorted.length && st.sorted[i] < end; i++) {
        const s = st.samples.get(st.sorted[i]);
        samples++;
        max = Math.max(max, s.count);
        for (const p of s.players) {
          const key = p.uuid || p.name;
          const seen = people.get(key) || { uuid: p.uuid, name: p.name, samples: 0, afk: 0 };
          seen.samples++;
          if (p.afk) seen.afk++;
          seen.name = p.name;
          people.set(key, seen);
        }
      }
      out.push({ start: t, end, max, samples, people: [...people.values()].sort((a, b) => b.samples - a.samples || a.name.localeCompare(b.name)) });
    }
    return out;
  }

  // ---------------------------------------------------------------- drawing

  function css(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function two(n) { return String(n).padStart(2, "0"); }
  function clock(t) { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; }
  function dayLabel(t) { const d = new Date(t); return `${WEEKDAYS[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`; }

  function draw() {
    if (!root || !root.isConnected) return;
    // Without data the empty chart is still drawn, with a short note in the middle.
    const nothing = st.missing || st.earliest === null;
    const note = st.failed ? "Kann gerade nicht geladen werden"
      : nothing && (!st.started || st.loading) ? "Lädt..."
      : nothing ? "Noch keine Daten" : "";
    if (nothing) st.hover = null;
    const since = root.querySelector(".tl-help");
    since.textContent = st.earliest !== null ? `Daten erst ab ${sinceText(st.earliest)}` : "";
    since.hidden = st.earliest === null;

    if (!st.view) st.view = defaultView();
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(200, rect.width), height = Math.max(160, rect.height);
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const plotW = width - PAD.left - PAD.right, plotH = height - PAD.top - PAD.bottom;
    const { start, end } = st.view;
    const x = t => PAD.left + (t - start) / (end - start) * plotW;
    const size = bucketSize(end - start, plotW);
    buckets = makeBuckets(size);
    const top = Math.max(4, ...buckets.map(b => b.max));
    const yStep = top <= 6 ? 1 : top <= 12 ? 2 : top <= 30 ? 5 : 10;
    const yMax = Math.ceil(top / yStep) * yStep;
    const y = v => PAD.top + plotH - v / yMax * plotH;
    layout = { x, y, plotW, plotH, size, width, height };

    const muted = css("--muted"), line = css("--line"), green = css("--green"), soft = css("--bg-deep");
    ctx.font = `500 11px ${css("--sans")}`;

    // Horizontal grid lines with the numbers on the left.
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let v = 0; v <= yMax; v += yStep) {
      ctx.strokeStyle = line;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD.left, Math.round(y(v)) + 0.5);
      ctx.lineTo(width - PAD.right, Math.round(y(v)) + 0.5);
      ctx.stroke();
      ctx.fillStyle = muted;
      ctx.fillText(String(v), PAD.left - 8, y(v));
    }

    // Times without any notes (server off, or before the timeline started) are shaded, in one piece each.
    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD.left, PAD.top - 6, plotW, plotH + 6);
    ctx.clip();
    const now = Date.now();
    const first = st.earliest;
    const offline = b => first !== null && !b.samples && b.end > first && b.start <= now && b.start >= st.loadedFrom;
    ctx.fillStyle = soft;
    ctx.globalAlpha = 0.55;
    for (let i = 0; i < buckets.length; i++) {
      if (!offline(buckets[i])) continue;
      let k = i;
      while (k + 1 < buckets.length && offline(buckets[k + 1])) k++;
      ctx.fillRect(x(buckets[i].start), PAD.top, x(buckets[k].end) - x(buckets[i].start), plotH);
      i = k;
    }
    ctx.globalAlpha = 1;

    // The line, with a soft green shadow below it. It is broken where there are no notes.
    const px = b => size === STEP ? x(b.start) : x((b.start + b.end) / 2);
    const runs = [];
    let run = [];
    for (const b of buckets) {
      if (b.samples) run.push(b);
      else if (run.length) { runs.push(run); run = []; }
    }
    if (run.length) runs.push(run);
    const shade = ctx.createLinearGradient(0, PAD.top, 0, PAD.top + plotH);
    shade.addColorStop(0, "rgba(63, 143, 58, .28)");
    shade.addColorStop(1, "rgba(63, 143, 58, 0)");
    for (const r of runs) {
      ctx.beginPath();
      ctx.moveTo(px(r[0]), y(0));
      for (const b of r) ctx.lineTo(px(b), y(b.max));
      ctx.lineTo(px(r[r.length - 1]), y(0));
      ctx.closePath();
      ctx.fillStyle = shade;
      ctx.fill();
      ctx.beginPath();
      r.forEach((b, n) => n ? ctx.lineTo(px(b), y(b.max)) : ctx.moveTo(px(b), y(b.max)));
      if (r.length === 1) ctx.lineTo(px(r[0]) + 1, y(r[0].max));
      ctx.strokeStyle = green;
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();
    }

    // Hover: a thin line down to the axis and a dot on the point.
    if (st.hover) {
      const hx = px(st.hover);
      ctx.strokeStyle = muted;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(hx) + 0.5, PAD.top);
      ctx.lineTo(Math.round(hx) + 0.5, PAD.top + plotH);
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (st.hover.samples) {
        ctx.beginPath();
        ctx.arc(hx, y(st.hover.max), 5.5, 0, Math.PI * 2);
        ctx.fillStyle = green;
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = css("--card");
        ctx.stroke();
      }
    }
    ctx.restore();

    // Time labels: hours, and the date under each midnight.
    const minGap = 64;
    const tickSizes = [HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY, 14 * DAY, 30 * DAY];
    const tick = tickSizes.find(s => s / (end - start) * plotW >= minGap) || 30 * DAY;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const base = PAD.top + plotH;
    for (let t = floorTo(start, Math.min(tick, DAY)); t < end; t = tick >= DAY ? nextTick(t, tick) : t + tick) {
      if (t < start) continue;
      const d = new Date(t);
      const midnight = d.getHours() === 0 && d.getMinutes() === 0;
      if (tick < DAY && d.getHours() % (tick / HOUR) !== 0) continue;
      const px = x(t);
      if (px < PAD.left + 14 || px > width - PAD.right - 14) continue;
      ctx.strokeStyle = line;
      ctx.beginPath();
      ctx.moveTo(Math.round(px) + 0.5, base);
      ctx.lineTo(Math.round(px) + 0.5, base + 4);
      ctx.stroke();
      if (tick >= DAY) {
        ctx.fillStyle = css("--text");
        ctx.font = `600 11px ${css("--sans")}`;
        const w = ctx.measureText(dayLabel(t)).width / 2;
        ctx.fillText(dayLabel(t), Math.min(Math.max(px, w), width - w), base + 7);
      } else {
        ctx.fillStyle = muted;
        ctx.font = `500 11px ${css("--sans")}`;
        ctx.fillText(clock(t), px, base + 7);
        if (midnight) {
          ctx.fillStyle = css("--text");
          ctx.font = `600 11px ${css("--sans")}`;
          ctx.fillText(dayLabel(t), px, base + 21);
        }
      }
    }
    // Without a midnight on screen, still show which day it is.
    if (tick < DAY && !buckets.some(b => { const d = new Date(b.start); return d.getHours() === 0 && d.getMinutes() === 0 && b.start >= start; })) {
      ctx.textAlign = "left";
      ctx.fillStyle = css("--text");
      ctx.font = `600 11px ${css("--sans")}`;
      ctx.fillText(dayLabel(start), PAD.left, base + 21);
    }

    // Nothing to show here: a note in the middle.
    const centerNote = note || (buckets.some(b => b.samples) ? "" : "Noch keine Daten");
    if (centerNote) {
      ctx.fillStyle = muted;
      ctx.font = `500 14px ${css("--sans")}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(centerNote, PAD.left + plotW / 2, PAD.top + plotH / 2);
    }

    // "now" marker.
    if (now > start && now < end) {
      ctx.strokeStyle = css("--gold");
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(Math.round(x(now)) + 0.5, PAD.top);
      ctx.lineTo(Math.round(x(now)) + 0.5, base);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Summary of what is shown.
    const shown = buckets.filter(b => b.start < now);
    const peak = Math.max(0, ...shown.map(b => b.max));
    const names = new Set(shown.flatMap(b => b.people.map(p => p.uuid || p.name)));
    const unit = size === STEP ? "alle 5 Min." : size === HOUR ? "pro Stunde" : "pro Tag";
    info.textContent = nothing ? "" : `Ein Punkt ${unit} · höchstens ${peak} gleichzeitig · ${names.size} ${names.size === 1 ? "Spieler" : "verschiedene Spieler"}`;
    canvas.setAttribute("aria-label", `Spieler online von ${dayLabel(start)} ${clock(start)} bis ${dayLabel(end)} ${clock(end)}: höchstens ${peak} gleichzeitig, ${names.size} verschiedene Spieler.`);
    root.querySelectorAll(".tl-presets button").forEach(btn => {
      btn.classList.toggle("active", Math.abs((end - start) - Number(btn.dataset.span)) < STEP && end >= Date.now() - STEP);
    });
    root.querySelector(".tl-next").disabled = end >= Date.now();
    drawTip();
  }

  /** Like "30.11.2026, 10:05 Uhr". */
  function sinceText(t) {
    const d = new Date(t);
    return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}, ${clock(t)} Uhr`;
  }

  function rangeText(b) {
    const size = b.end - b.start;
    if (size >= DAY) return dayLabel(b.start);
    if (size >= HOUR) return `${dayLabel(b.start)}, ${new Date(b.start).getHours()}–${new Date(b.start).getHours() + 1} Uhr`;
    return `${dayLabel(b.start)}, ${clock(b.start)} Uhr`;
  }

  function minutes(samples) {
    const m = samples * 5;
    return m >= 60 ? `${Math.floor(m / 60)} Std${m % 60 ? ` ${m % 60} Min` : ""}` : `${m} Min`;
  }

  function drawTip() {
    const b = st.hover;
    if (!b || !layout) { tip.hidden = true; return; }
    const esc = window.esc, head = window.head;
    const shown = b.people.slice(0, 10);
    let body;
    if (!b.samples) {
      body = `<p class="tl-none">${b.start > Date.now() ? "Noch nicht passiert." : "Keine Daten (Server aus)."}</p>`;
    } else if (!b.people.length) {
      body = `<p class="tl-none">Niemand online.</p>`;
    } else {
      body = `<ul>${shown.map(p => `<li><a href="#/player/${esc(p.uuid)}">${head(p.uuid, "head sm", 64, p.name)}<span class="tl-name">${esc(p.name)}</span>
        <span class="tl-time">${[p.afk > p.samples / 2 ? "AFK" : "", b.end - b.start > STEP ? minutes(p.samples) : ""].filter(Boolean).join(" · ")}</span></a></li>`).join("")}</ul>
        ${b.people.length > shown.length ? `<p class="tl-more">und ${b.people.length - shown.length} weitere</p>` : ""}`;
    }
    tip.innerHTML = `<div class="tl-tip-head"><b>${esc(rangeText(b))}</b>${b.max ? `<span>${b.end - b.start > STEP && b.max > 1 ? "bis zu " : ""}${b.max} online</span>` : ""}</div>${body}`;
    tip.hidden = false;
    const wrap = canvas.parentElement.getBoundingClientRect();
    const cx = layout.x(layout.size === STEP ? b.start : (b.start + b.end) / 2);
    const tw = tip.offsetWidth;
    let left = cx + 14;
    if (left + tw > wrap.width) left = cx - 14 - tw;
    tip.style.left = Math.max(0, Math.min(wrap.width - tw, left)) + "px";
    tip.style.top = PAD.top + "px";
  }

  // ---------------------------------------------------------------- input

  function timeAt(clientX) {
    const r = canvas.getBoundingClientRect();
    const px = Math.min(Math.max(clientX - r.left, PAD.left), r.width - PAD.right);
    return st.view.start + (px - PAD.left) / layout.plotW * (st.view.end - st.view.start);
  }

  function hoverAt(clientX) {
    if (!layout) return;
    // 5-minute points sit at the start of their 5 minutes: take the nearest one.
    const t = timeAt(clientX) + (layout.size === STEP ? STEP / 2 : 0);
    const b = buckets.find(k => t >= k.start && t < k.end) || null;
    if (b !== st.hover && (!b || !st.hover || b.start !== st.hover.start)) {
      st.hover = b;
      draw();
    }
  }

  function wire() {
    const pointers = new Map();
    let drag = null;

    canvas.addEventListener("wheel", e => {
      if (!st.view || !layout) return;
      e.preventDefault();
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        pan(e.deltaX / layout.plotW * (st.view.end - st.view.start));
      } else {
        zoom(Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), timeAt(e.clientX));
      }
      hoverAt(e.clientX);
    }, { passive: false });

    canvas.addEventListener("pointerdown", e => {
      if (!st.view || !layout) return;
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, e.clientX);
      drag = { x: e.clientX, view: { ...st.view }, moved: false, type: e.pointerType };
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        drag.pinch = { dist: Math.abs(a - b) || 1, center: timeAt((a + b) / 2), view: { ...st.view } };
      }
    });
    canvas.addEventListener("pointermove", e => {
      if (!drag || !pointers.has(e.pointerId)) {
        if (e.pointerType === "mouse" && !st.pinned) hoverAt(e.clientX);
        return;
      }
      pointers.set(e.pointerId, e.clientX);
      if (drag.pinch && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const factor = drag.pinch.dist / (Math.abs(a - b) || 1);
        const v = drag.pinch.view, span = Math.min(MAX_SPAN, Math.max(MIN_SPAN, (v.end - v.start) * factor));
        const ratio = (drag.pinch.center - v.start) / (v.end - v.start);
        st.hover = null;
        setView({ start: drag.pinch.center - span * ratio, end: drag.pinch.center - span * ratio + span });
        drag.moved = true;
        return;
      }
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 4) drag.moved = true;
      if (drag.moved) {
        const v = drag.view, ms = dx / layout.plotW * (v.end - v.start);
        st.hover = null;
        setView({ start: v.start - ms, end: v.end - ms });
        canvas.classList.add("dragging");
      }
    });
    const up = e => {
      pointers.delete(e.pointerId);
      canvas.classList.remove("dragging");
      if (drag && !drag.moved && !drag.pinch) {
        // A tap or click (without dragging) pins the tooltip, so the names can be clicked.
        const before = st.pinned ? st.hover : null;
        hoverAt(e.clientX);
        // Tapping the same point again closes it.
        if (before && st.hover && before.start === st.hover.start) { st.hover = null; st.pinned = false; }
        else st.pinned = !!st.hover;
        pinnedAt = Date.now();
        draw();
      }
      if (pointers.size === 0) drag = null;
      else if (drag) { const [x0] = [...pointers.values()]; drag = { x: x0, view: { ...st.view }, moved: true }; }
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("pointerleave", e => {
      if (e.pointerType === "mouse" && !st.pinned && !drag) { st.hover = null; draw(); }
    });
    canvas.addEventListener("keydown", e => {
      if (!st.view) return;
      const span = st.view.end - st.view.start;
      if (e.key === "ArrowLeft") pan(-span / 4);
      else if (e.key === "ArrowRight") pan(span / 4);
      else if (e.key === "+" || e.key === "=") zoom(1 / 1.5);
      else if (e.key === "-") zoom(1.5);
      else return;
      e.preventDefault();
    });
    document.addEventListener("pointerdown", e => {
      if (st.pinned && root && !root.contains(e.target)) { st.pinned = false; st.hover = null; draw(); }
    });

    // The tap that opens the tooltip must not also click a name in it (it can appear under the finger).
    tip.addEventListener("click", e => { if (Date.now() - pinnedAt < 500) e.preventDefault(); });
    root.addEventListener("click", e => {
      const btn = e.target.closest("button");
      if (!btn || !st.view) return;
      const span = st.view.end - st.view.start;
      if (btn.dataset.span) { const end = Date.now() + 2 * STEP; setView({ start: end - Number(btn.dataset.span), end }); }
      else if (btn.classList.contains("tl-in")) zoom(1 / 1.5);
      else if (btn.classList.contains("tl-out")) zoom(1.5);
      else if (btn.classList.contains("tl-prev")) pan(-span / 2);
      else if (btn.classList.contains("tl-next")) pan(span / 2);
      st.hover = null;
      draw();
    });
    new ResizeObserver(() => draw()).observe(canvas);
  }

  function build() {
    root = document.createElement("section");
    root.className = "card timeline";
    root.innerHTML = `
      <h2><span class="title"><img class="icon" src="textures/clock.png" width="16" height="16" alt="">Online-Verlauf</span>
        <span class="hint tl-info"></span></h2>
      <div class="tl-body">
        <div class="tl-controls">
          <div class="tl-presets">${PRESETS.map(([label, span]) => `<button type="button" data-span="${span}">${label}</button>`).join("")}</div>
          <div class="tl-nav">
            <button type="button" class="tl-prev" aria-label="Zurück">‹</button>
            <button type="button" class="tl-out" aria-label="Herauszoomen">−</button>
            <button type="button" class="tl-in" aria-label="Hineinzoomen">+</button>
            <button type="button" class="tl-next" aria-label="Weiter">›</button>
          </div>
        </div>
        <div class="tl-plot">
          <canvas tabindex="0" role="img"></canvas>
          <div class="tl-tip" hidden></div>
        </div>
        <p class="tl-help" hidden></p>
      </div>`;
    canvas = root.querySelector("canvas");
    ctx = canvas.getContext("2d");
    tip = root.querySelector(".tl-tip");
    info = root.querySelector(".tl-info");
    wire();
  }

  return {
    /** The place on the page where the timeline goes. */
    slot() {
      return `<div id="timeline-slot"></div>`;
    },
    /** Puts the timeline into its slot (the same element every time, so zoom and position stay). */
    mount() {
      const slot = document.getElementById("timeline-slot");
      if (!slot) return;
      if (!root) build();
      slot.replaceWith(root);
      draw();
      refresh();
    },
  };
})();
