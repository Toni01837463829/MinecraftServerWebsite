// Chat box at the bottom of the Übersicht page: the public chat of the server, and who joined, left or died.
// Newest at the bottom, like in the game. "Ältere Nachrichten laden" reads further back.
//
// The data comes from the table chat_messages in Supabase. The plugin (version 2.7 and newer) sends the
// chat every 30 seconds and deletes lines older than 30 days. Clan chat (/cc) and /msg are never in there.
"use strict";

window.Chat = (() => {
  const PAGE = 100;                       // lines read at once
  const GROUP_MS = 5 * 60 * 1000;         // messages of one player within 5 minutes form one group
  const MIN_REFRESH_MS = 15 * 1000;       // the plugin sends every 30 s, so reading more often is useless
  const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
  const MONTHS = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sep.", "Okt.", "Nov.", "Dez."];

  const st = {
    lines: new Map(),      // id -> line
    sorted: [],            // oldest first
    started: false, loading: false, missing: false, failed: false,
    more: true,            // there may be older lines
    lastRefresh: 0,
  };
  let root = null, log, foot;
  // Where the reader is in the chat. Kept here, because the box is taken off the page and put back on every redraw.
  let stick = true, fromBottom = 0, players = new Map();

  // ---------------------------------------------------------------- reading

  async function rows(query) {
    const cfg = window.SITE_CONFIG || {};
    const base = (cfg.supabaseUrl || location.origin).replace(/\/+$/, "");
    const headers = { apikey: cfg.supabaseKey };
    if ((cfg.supabaseKey || "").startsWith("eyJ")) headers.Authorization = "Bearer " + cfg.supabaseKey;
    const r = await fetch(`${base}/rest/v1/chat_messages?select=id,time,uuid,name,kind,message&${query}`, { headers, cache: "no-store" });
    if (!r.ok) {
      const body = await r.text().catch(() => "");
      const e = new Error(`chat_messages: ${r.status} ${body}`);
      e.missing = /PGRST205|42P01|does not exist/.test(body);
      throw e;
    }
    return r.json();
  }

  function add(list) {
    for (const r of list) st.lines.set(r.id, { ...r, time: Number(r.time) });
    st.sorted = [...st.lines.values()].sort((a, b) => a.time - b.time || (a.id < b.id ? -1 : 1));
  }

  /** First time: the newest lines. Later: only what is new. */
  async function refresh(force = false) {
    if (!window.SITE_CONFIG?.supabaseKey || st.loading) return;
    if (!force && Date.now() - st.lastRefresh < MIN_REFRESH_MS) return;
    st.loading = true;
    st.lastRefresh = Date.now();
    try {
      const newest = st.sorted.length ? st.sorted[st.sorted.length - 1].time : null;
      if (newest === null) {
        const list = await rows(`order=time.desc&limit=${PAGE}`);
        st.more = list.length === PAGE;
        add(list);
      } else {
        // ">=" so a line in the same millisecond is not missed; lines already there are kept once (by id).
        add(await rows(`time=gte.${newest}&order=time.asc&limit=1000`));
      }
      st.started = true;
      st.missing = st.failed = false;
    } catch (e) {
      console.warn("Could not read the chat:", e);
      st.missing = !!e.missing;
      st.failed = !e.missing;
    } finally {
      st.loading = false;
    }
    draw("keep-bottom");
  }

  async function loadOlder() {
    if (st.loading || !st.sorted.length) return;
    st.loading = true;
    draw("keep-top");
    try {
      const list = await rows(`time=lt.${st.sorted[0].time}&order=time.desc&limit=${PAGE}`);
      st.more = list.length === PAGE;
      add(list);
    } catch (e) {
      console.warn("Could not read older chat lines:", e);
    } finally {
      st.loading = false;
    }
    draw("keep-top");
  }

  // ---------------------------------------------------------------- drawing

  function dayKey(millis) {
    const d = new Date(millis);
    return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate();
  }

  function dayLabel(millis) {
    const today = new Date();
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    if (dayKey(millis) === dayKey(today.getTime())) return "Heute";
    if (dayKey(millis) === dayKey(yesterday.getTime())) return "Gestern";
    const d = new Date(millis);
    return `${WEEKDAYS[d.getDay()]}, ${d.getDate()}. ${MONTHS[d.getMonth()]}${d.getFullYear() === today.getFullYear() ? "" : " " + d.getFullYear()}`;
  }

  const EVENTS = {
    join: { cls: "ev-join", text: "ist beigetreten" },
    first_join: { cls: "ev-first", text: "ist neu da – willkommen!" },
    quit: { cls: "ev-quit", text: "ist gegangen" },
    death: { cls: "ev-death", text: "ist gestorben" },
  };

  function playerInfo(line) {
    return players.get(line.uuid) || null;
  }

  function nameLink(line, player) {
    const label = `${clanTag(player?.clan)}<span class="chat-name">${esc(player?.name || line.name)}</span>`;
    return player ? `<a href="#/player/${esc(line.uuid)}">${label}</a>` : `<span>${label}</span>`;
  }

  function eventHtml(line) {
    const ev = EVENTS[line.kind] || { cls: "ev-quit", text: "" };
    const player = playerInfo(line);
    const mark = line.kind === "death" ? icon("skeleton_skull") : `<span class="chat-dot"></span>`;
    return `<div class="chat-event ${ev.cls}"><span class="chat-pill">${mark}${nameLink(line, player)} ${esc(ev.text)}
      <time datetime="${new Date(line.time).toISOString()}">${esc(time(line.time))}</time></span></div>`;
  }

  function groupHtml(group) {
    const first = group[0];
    const player = playerInfo(first);
    const texts = group.map(l => `<p title="${esc(time(l.time))}">${esc(l.message)}</p>`).join("");
    const face = player ? `<a href="#/player/${esc(first.uuid)}" tabindex="-1">${head(first.uuid, "head", 64, first.name)}</a>`
      : head(first.uuid, "head", 64, first.name);
    return `<div class="chat-msg">${face}
      <div class="chat-body"><div class="chat-meta">${nameLink(first, player)}
        <time datetime="${new Date(first.time).toISOString()}">${esc(time(first.time))}</time></div>${texts}</div></div>`;
  }

  function linesHtml() {
    const out = [];
    let lastDay = null, group = null;
    const flush = () => { if (group) out.push(groupHtml(group)); group = null; };
    for (const line of st.sorted) {
      const day = dayKey(line.time);
      if (day !== lastDay) {
        flush();
        out.push(`<div class="chat-day"><span>${esc(dayLabel(line.time))}</span></div>`);
        lastDay = day;
      }
      if (line.kind === "chat") {
        const prev = group && group[group.length - 1];
        if (prev && prev.uuid === line.uuid && line.time - prev.time < GROUP_MS) group.push(line);
        else { flush(); group = [line]; }
      } else {
        flush();
        out.push(eventHtml(line));
      }
    }
    flush();
    return out.join("");
  }

  /** keep-bottom: stay at the newest line if the reader was there. keep-top: keep what is on screen (older lines added above). */
  function draw(mode = "keep-bottom") {
    if (!root) return;
    // The players of app.js, for the clan tag and the link to the player page.
    players = new Map((typeof state !== "undefined" ? state.players : []).map(p => [p.uuid, p]));
    let html;
    if (!st.sorted.length) {
      const text = st.failed ? "Der Chat kann gerade nicht geladen werden." : st.started || st.missing ? "Noch keine Nachrichten im Chat." : "Lädt...";
      html = `<p class="chat-empty">${esc(text)}</p>`;
    } else {
      const more = st.more
        ? `<div class="chat-more"><button type="button" ${st.loading ? "disabled" : ""}>${st.loading ? "Lädt..." : "Ältere Nachrichten laden"}</button></div>`
        : `<div class="chat-more"><span>Ältere Nachrichten werden nach 30 Tagen gelöscht.</span></div>`;
      html = more + linesHtml();
    }
    log.innerHTML = html;
    restoreScroll(mode);
    const count = st.sorted.filter(l => l.kind === "chat").length;
    foot.textContent = count ? `${num(count)} ${count === 1 ? "Nachricht" : "Nachrichten"} geladen` : "";
  }

  function restoreScroll(mode) {
    if (stick && mode !== "keep-top") log.scrollTop = log.scrollHeight;
    else log.scrollTop = log.scrollHeight - fromBottom;
  }

  function build() {
    root = document.createElement("section");
    root.className = "card chat-card";
    root.innerHTML = `
      <h2><span class="title">${icon("items/writable_book")}Chat</span>
        <span class="hint chat-hint"><span class="chat-live"></span>Live aus dem Spiel</span></h2>
      <div class="chat-log" role="log" aria-live="polite" aria-label="Chat des Servers"></div>
      <p class="chat-foot-row"><span>Nur der öffentliche Chat. Clan-Chat und private Nachrichten bleiben privat.</span>
        <span class="chat-count"></span></p>`;
    log = root.querySelector(".chat-log");
    foot = root.querySelector(".chat-count");
    log.addEventListener("scroll", () => {
      if (!root.isConnected) return;
      stick = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      fromBottom = log.scrollHeight - log.scrollTop;
    }, { passive: true });
    log.addEventListener("click", e => {
      if (e.target.closest(".chat-more button")) loadOlder();
    });
  }

  return {
    /** The place on the page where the chat goes. */
    slot() {
      return `<div id="chat-slot"></div>`;
    },
    /** Puts the chat into its slot (the same element every time, so the scroll position stays). */
    mount() {
      const slot = document.getElementById("chat-slot");
      if (!slot) return;
      if (!root) build();
      slot.replaceWith(root);
      draw();
      refresh();
    },
  };
})();
