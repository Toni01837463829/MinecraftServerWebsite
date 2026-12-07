// Stats website. Reads the stats live from Supabase (written there by the Minecraft plugin) and draws
// the page for the current #route. It uses the publishable key from config.js, which can only READ
// the stats. No passwords or secret keys here.
"use strict";

const state = { data: null, players: [], clans: [], sort: { key: "playtime", desc: true }, query: "", page: null };
const app = document.getElementById("app");

// ---------------------------------------------------------------- helpers

function esc(text) {
  return String(text ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function duration(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h >= 48) return `${Math.floor(h / 24)} T ${h % 24} h`;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

/**
 * For the leaderboards: hours and minutes like "46:28 h" (also above 48 hours, so the rows are easy to compare).
 * Shorter than "46 h 28 min", so long player names next to it still fit in the card.
 */
function farmCount(n) {
  return `${num(n)}<small> ${n === 1 ? "Farm" : "Farmen"}</small>`;
}

function boardDuration(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}<small> h</small>`;
}

/** 1234567 cm becomes "12,3 km", 85000 cm becomes "850 m". */
function distance(cm) {
  const m = Math.floor((cm || 0) / 100);
  if (m < 1000) return `${m} m`;
  const km = m / 1000;
  return `${km.toLocaleString("de-DE", { maximumFractionDigits: km < 100 ? 1 : 0 })} km`;
}

/** Kills per death, like "3,4". Without deaths there is nothing to divide by. */
function killsPerDeath(p) {
  const kills = p.mobKills + p.playerKills;
  if (!p.deaths) return "–";
  return (kills / p.deaths).toLocaleString("de-DE", { maximumFractionDigits: 1 });
}

/**
 * For the big numbers in the tiles: "1 h 59 min" becomes 1 h 59 min with small units. Each number stays
 * together with its unit, but the parts may go onto two lines when the tile is too narrow.
 */
function units(text) {
  return esc(text).replace(/(\S+) (\S+)/g, '<span class="nb">$1<small> $2</small></span>');
}

function ago(millis) {
  const s = Math.max(0, (Date.now() - millis) / 1000);
  if (s < 60) return "gerade eben";
  if (s < 3600) return `vor ${Math.floor(s / 60)} Min.`;
  if (s < 86400) return `vor ${Math.floor(s / 3600)} Std.`;
  const d = Math.floor(s / 86400);
  return d === 1 ? "gestern" : `vor ${d} Tagen`;
}

function date(millis) {
  return new Date(millis).toLocaleDateString("de-DE", { year: "numeric", month: "short", day: "numeric" });
}

function time(millis) {
  return new Date(millis).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
}

function num(n) {
  return Number(n || 0).toLocaleString("de-DE");
}

// A blocky 8x8 face, shown when mc-heads.net can't be reached.
const FALLBACK_HEAD = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges">' +
  '<rect width="8" height="8" fill="#b4846a"/><rect width="8" height="2" fill="#2f1f0f"/>' +
  '<rect y="2" width="1" height="1" fill="#2f1f0f"/><rect x="7" y="2" width="1" height="1" fill="#2f1f0f"/>' +
  '<rect x="1" y="4" width="2" height="1" fill="#fff"/><rect x="2" y="4" width="1" height="1" fill="#4a3a8c"/>' +
  '<rect x="5" y="4" width="2" height="1" fill="#fff"/><rect x="5" y="4" width="1" height="1" fill="#4a3a8c"/>' +
  '<rect x="3" y="5" width="2" height="1" fill="#8c5a40"/><rect x="2" y="6" width="4" height="1" fill="#6a4030"/></svg>');

function head(uuid, cls = "head", size = 64, name = "") {
  // Player faces come from mc-heads.net. If it can't be reached, a simple face shows instead.
  // Real Minecraft accounts have version-4 UUIDs (the "4" in xxxxxxxx-xxxx-4xxx-...). Servers in offline
  // mode (online-mode=false) make up other UUIDs that mc-heads.net doesn't know, so there the name is used.
  const id = /^[0-9a-f]{8}-[0-9a-f]{4}-4/i.test(uuid) || !name ? uuid : name;
  return `<img class="${cls}" src="https://mc-heads.net/avatar/${encodeURIComponent(id)}/${size}" alt="" loading="lazy"
              onerror="this.onerror=null;this.src=FALLBACK_HEAD">`;
}

function clanTag(clan) {
  return clan ? `<span class="tag" style="--c:${esc(clan.color)}" title="${esc(clan.name)}">${esc(clan.tag)}</span>` : "";
}

function statusPill(p) {
  if (p.online && p.afk) return `<span class="pill afk"><span class="dot"></span>AFK</span>`;
  if (p.online) return `<span class="pill online"><span class="dot"></span>Online</span>`;
  return `<span class="pill offline">${esc(ago(p.lastSeen))}</span>`;
}

/** A real 16x16 Minecraft texture from textures/, or nothing. */
function icon(name) {
  return name ? `<img class="icon" src="textures/${name}.png" width="16" height="16" alt="">` : "";
}

function stat(label, value, color = "", title = "", iconName = "") {
  return `<div class="stat"${title ? ` title="${esc(title)}"` : ""}><div class="label">${icon(iconName)}${esc(label)}</div><div class="value ${color}">${value}</div></div>`;
}

// ---------------------------------------------------------------- data

const CONFIG = window.SITE_CONFIG || {};
// The plugin writes every 30 s. If the server didn't write for this long, it is off.
const SERVER_STALE_MS = 5 * 60 * 1000;
// Supabase sends at most 1000 rows at once; more players are read in parts.
const PAGE_SIZE = 1000;

/** Reads all rows of one table from Supabase. */
async function table(name, select = "*") {
  const base = (CONFIG.supabaseUrl || location.origin).replace(/\/+$/, "");
  const headers = { apikey: CONFIG.supabaseKey };
  // Old-style keys (start with "eyJ") must also be sent as Bearer. New sb_publishable_ keys must not.
  if (CONFIG.supabaseKey.startsWith("eyJ")) headers.Authorization = "Bearer " + CONFIG.supabaseKey;
  const rows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const r = await fetch(`${base}/rest/v1/${name}?select=${select}&limit=${PAGE_SIZE}&offset=${offset}`, { headers, cache: "no-store" });
    if (!r.ok) {
      const body = await r.text().catch(() => "");
      const error = new Error(`${name}: ${r.status} ${body}`);
      error.missingTables = /PGRST205|42P01|does not exist/.test(body);
      error.badKey = r.status === 401 || r.status === 403;
      throw error;
    }
    const page = await r.json();
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

function firstLine(text) {
  return String(text || "").split("\n")[0].trim();
}

/** Turns the Supabase tables into the data the pages use. */
function build({ players, online, servers, clans, clanMembers, farms = [] }) {
  const now = Date.now();
  const server = servers.find(s => s.id === 1);
  const serverUpdated = server ? Number(server.updated_at) : 0;
  const up = !!server && now - serverUpdated < SERVER_STALE_MS;
  const onlineById = new Map(up ? online.map(o => [o.uuid, o]) : []);
  const clanById = new Map(clans.map(c => [c.id, {
    id: c.id, name: c.name, tag: c.tag, color: c.color, owner: c.owner, created: Number(c.created),
  }]));
  const membership = new Map(clanMembers.map(m => [m.uuid, m]));
  // How many farms each player helped build (for the "Farm Baumeister" board).
  const farmsBuilt = new Map();
  for (const f of farms) for (const u of new Set(f.builders || [])) farmsBuilt.set(u, (farmsBuilt.get(u) || 0) + 1);
  return {
    configured: true,
    generatedAt: serverUpdated,
    server: {
      name: CONFIG.serverName || firstLine(server?.motd) || "Minecraft Server",
      address: CONFIG.serverAddress || "",
      motd: server?.motd || "",
      version: server?.version || "",
      maxPlayers: Number(server?.max_players || 0),
      onlineCount: onlineById.size,
      updatedAt: serverUpdated,
      up,
    },
    clans: [...clanById.values()].map(c => ({
      ...c,
      members: clanMembers.filter(m => m.clan_id === c.id).map(m => ({ uuid: m.uuid, role: m.role })),
    })),
    players: players.map(r => {
      const o = onlineById.get(r.uuid);
      const m = membership.get(r.uuid);
      const clan = m ? clanById.get(m.clan_id) : null;
      return {
        uuid: r.uuid,
        name: r.name,
        firstJoin: Number(r.first_join),
        lastSeen: Number(r.last_seen),
        playtime: Number(r.playtime_seconds),
        activeTime: Number(r.active_seconds),
        blocksPlaced: Number(r.blocks_placed),
        blocksBroken: Number(r.blocks_broken),
        deaths: Number(r.deaths),
        mobKills: Number(r.mob_kills),
        playerKills: Number(r.player_kills),
        advancements: Number(r.advancements),
        // Newer columns: 0 if the database doesn't have them yet (schema.sql not run again).
        longestSession: Number(r.longest_session_seconds || 0),
        sessions: Number(r.sessions || 0),
        distance: Number(r.distance_cm || 0),
        fish: Number(r.fish_caught || 0),
        bred: Number(r.animals_bred || 0),
        trades: Number(r.villager_trades || 0),
        crafted: Number(r.items_crafted || 0),
        diamonds: Number(r.diamonds_mined || 0),
        debris: Number(r.ancient_debris_mined || 0),
        farmsBuilt: farmsBuilt.get(r.uuid) || 0,
        online: !!o,
        afk: !!o && !!o.afk,
        world: o ? o.world : "",
        clan: clan ? { id: clan.id, name: clan.name, tag: clan.tag, color: clan.color } : null,
        clanRole: clan ? m.role : null,
      };
    }),
  };
}

async function readData() {
  if (!CONFIG.supabaseKey) {
    return { configured: false, server: { name: CONFIG.serverName || "Minecraft Server", address: CONFIG.serverAddress || "" }, players: [], clans: [] };
  }
  const [players, online, servers, clans, clanMembers, farms] = await Promise.all([
    ...["players", "online_players", "server_status", "clans", "clan_members"].map(name => table(name)),
    // Only who built each farm. Empty if the farm tables don't exist yet, so the rest still works.
    table("farms", "builders").catch(() => []),
  ]);
  return build({ players, online, servers, clans, clanMembers, farms });
}

async function load() {
  const live = document.getElementById("live");
  const liveText = document.getElementById("live-text");
  try {
    const data = await readData();
    state.data = data;
    state.players = data.players || [];
    state.clans = data.clans || [];
    const server = data.server || {};
    const name = server.name || "Server-Statistiken";
    document.getElementById("server-name").textContent = name;
    document.title = name;
    if (!data.configured) {
      live.classList.add("offline");
      liveText.textContent = "Nicht eingerichtet";
    } else {
      live.classList.toggle("offline", !server.up);
      liveText.textContent = server.up ? `${server.onlineCount} online` : "Server offline";
    }
    document.getElementById("updated").textContent = data.generatedAt ? "Aktualisiert um " + time(data.generatedAt) : "";
    render(false);
  } catch (e) {
    console.warn("Could not read the stats from Supabase:", e);
    live.classList.add("offline");
    liveText.textContent = "Keine Daten";
    if (!state.data) {
      const why = e.missingTables
        ? "Die Datenbank ist noch nicht eingerichtet (supabase/schema.sql im Supabase SQL Editor ausführen)."
        : e.badKey
          ? "Der Schlüssel der Webseite stimmt nicht (SUPABASE_PUBLISHABLE_KEY prüfen)."
          : "Versuche es in einer Minute nochmal.";
      app.innerHTML = `<div class="card loading">Die Statistiken können gerade nicht geladen werden. ${esc(why)}</div>`;
    }
  }
}

// ---------------------------------------------------------------- pages

function route() {
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  return { page: parts[0] || "home", id: parts[1], sub: parts[2] };
}

function render(navigated = true) {
  if (!state.data) return;
  const { page, id, sub } = route();
  const tab = { player: "players", farm: "farms" }[page] || page;
  document.querySelectorAll(".tabs a").forEach(a => a.classList.toggle("active", a.dataset.page === tab));
  // On the players page, a refresh only redraws the table, so typing in the search box isn't interrupted.
  if (page === "players" && !navigated && state.page === "players") {
    drawPlayerRows();
    return;
  }
  const opened = navigated || state.page !== page;
  state.page = page;
  // Farms (farms.js) read their own tables and never redraw the form while someone types in it.
  if (page === "farms" || page === "farm") {
    if (window.Farms) window.Farms.render(app, { page, id, sub }, opened);
    return;
  }
  if (page === "players") { app.innerHTML = notices() + playersPage(); drawPlayerRows(); }
  else if (page === "player") app.innerHTML = playerPage(id);
  else if (page === "rankings") app.innerHTML = notices() + rankingsPage();
  else if (page === "clans") app.innerHTML = notices() + clansPage();
  else if (page === "info") app.innerHTML = infoPage();
  else app.innerHTML = notices() + homePage();
  if (window.Timeline) window.Timeline.mount();
  if (window.Chat) window.Chat.mount();
}

/** Messages for the server owner: not set up yet, or the last update failed. */
function notices() {
  const d = state.data;
  if (!d.configured) {
    return `<div class="notice">Diese Webseite ist noch nicht mit Supabase verbunden. Trage SUPABASE_URL und
      SUPABASE_PUBLISHABLE_KEY als Variablen im GitHub-Repository ein (siehe README.md, "Setup") und starte dann den
      Workflow "Update website".</div>`;
  }
  return "";
}

/** Places 1 to 3 get a pixel-art trophy in gold, silver and bronze, the others their number. */
function rank(place) {
  const trophy = TROPHIES[place - 1];
  return trophy && window.ICONS && window.ICONS[trophy]
    ? `<span class="rank" title="${place}. Platz">${window.ICONS[trophy]}</span>`
    : `<span class="rank">${place}</span>`;
}

const TROPHIES = ["trophy_gold", "trophy_silver", "trophy_bronze"];
// How many players each leaderboard shows.
const TOP = 5;

// All "Meiste ..." leaderboards, in the order of the Rankings page. Places 1 to 3 on each of them are the
// trophies that count for the Ruhmeshalle (Hall of Fame) on the Übersicht page.
const BOARDS = [
  { title: "Meiste Spielzeit", key: "playtime", show: boardDuration, icon: "clock" },
  { title: "Meiste Blöcke platziert", key: "blocksPlaced", show: num, icon: "bricks" },
  { title: "Meiste Blöcke abgebaut", key: "blocksBroken", show: num, icon: "diamond_pickaxe" },
  { title: "Meiste Monster getötet", key: "mobKills", show: num, icon: "zombie_head" },
  { title: "Meiste Achievements", key: "advancements", show: num, icon: "nether_star" },
  { title: "Meiste Strecke gereist", key: "distance", show: distance, icon: "compass" },
  { title: "Meiste Diamanten abgebaut", key: "diamonds", show: num, color: "blue", icon: "diamond" },
  { title: "Meisten Antiken Schutt abgebaut", key: "debris", show: num, icon: "ancient_debris" },
  { title: "Meiste Dorfbewohner-Handel", key: "trades", show: num, icon: "emerald" },
  { title: "Meiste Tiere gezüchtet", key: "bred", show: num, icon: "wheat" },
  { title: "Meiste Items hergestellt", key: "crafted", show: num, icon: "crafting_table" },
  { title: "Farm Baumeister", key: "farmsBuilt", show: farmCount, icon: "spawner" },
  { title: "Meiste Tode", key: "deaths", show: num, color: "red", icon: "totem" },
];

/**
 * Everyone with more than 0 for this stat, best first, each with their place. Players with the same amount
 * share the place (two with the most are both 1st, the next one is 3rd), so equal players get the same trophy.
 */
function ranking(key) {
  const sorted = state.players.filter(p => p[key] > 0)
    .sort((a, b) => b[key] - a[key] || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  let place = 0;
  return sorted.map((player, i) => {
    if (i === 0 || player[key] !== sorted[i - 1][key]) place = i + 1;
    return { player, place };
  });
}

function board({ title, key, show, color = "", icon: iconName = "" }) {
  const top = ranking(key).slice(0, TOP);
  const max = top.length ? top[0].player[key] : 1;
  const rows = top.map(({ player: p, place }) => `<li>
      <a href="#/player/${esc(p.uuid)}">${rank(place)}${head(p.uuid, "head sm", 64, p.name)}
        <span class="name">${clanTag(p.clan)}${esc(p.name)}</span><span class="amount">${show(p[key])}</span></a>
      <div class="bar"><span style="width:${Math.max(4, Math.round(p[key] / max * 100))}%"></span></div></li>`).join("");
  return `<section class="card"><h2><span class="title">${icon(iconName)}${esc(title)}</span></h2>${rows ? `<ol class="board ${color}">${rows}</ol>` : `<p class="empty">Noch niemand.</p>`}</section>`;
}

/**
 * Ruhmeshalle: every player with at least one trophy (place 1, 2 or 3 on any leaderboard).
 * Order: more trophies first. Same number: more 1st places, then more 2nd places, then more 3rd places.
 * Still the same: more 4th places, then more 5th places, and so on (the whole ranking counts, not only
 * the top 5 that the boards show). Players who are still equal share the place.
 */
function hallOfFame() {
  const byUuid = new Map();
  for (const b of BOARDS) {
    for (const { player, place } of ranking(b.key)) {
      if (!byUuid.has(player.uuid)) byUuid.set(player.uuid, { player, places: [], trophies: [] });
      const entry = byUuid.get(player.uuid);
      entry.places[place] = (entry.places[place] || 0) + 1;
      if (place <= 3) entry.trophies.push({ place, board: b });
    }
  }
  const compare = (a, b) => {
    if (b.trophies.length !== a.trophies.length) return b.trophies.length - a.trophies.length;
    for (let i = 1; i < Math.max(a.places.length, b.places.length); i++) {
      const diff = (b.places[i] || 0) - (a.places[i] || 0);
      if (diff) return diff;
    }
    return 0;
  };
  const list = [...byUuid.values()].filter(e => e.trophies.length)
    .sort((a, b) => compare(a, b) || a.player.name.toLowerCase().localeCompare(b.player.name.toLowerCase()));
  list.forEach((e, i) => { e.place = i > 0 && compare(list[i - 1], e) === 0 ? list[i - 1].place : i + 1; });
  return list;
}

function fameRow({ player: p, place, trophies }) {
  const count = n => trophies.filter(t => t.place === n).length;
  const medals = [1, 2, 3].map(n => `<span class="medal${count(n) ? "" : " none"}" title="${count(n)}× ${n}. Platz">${window.ICONS?.[TROPHIES[n - 1]] || ""}${count(n)}</span>`).join("");
  const shelf = [...trophies].sort((a, b) => a.place - b.place).map(t =>
    `<span class="won p${t.place}" title="${t.place}. Platz: ${esc(t.board.title)}">${icon(t.board.icon)}</span>`).join("");
  return `<li><a href="#/player/${esc(p.uuid)}">
      ${rank(place)}${head(p.uuid, "head", 64, p.name)}
      <span class="who"><span class="name">${clanTag(p.clan)}${esc(p.name)}</span><span class="shelf">${shelf}</span></span>
      <span class="medals">${medals}</span>
      <span class="total"><b>${trophies.length}</b><small>${trophies.length === 1 ? "Pokal" : "Pokale"}</small></span></a></li>`;
}

function homePage() {
  const s = state.data.server || {};
  const players = state.players;
  const online = players.filter(p => p.online).sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  const sum = key => players.reduce((total, p) => total + (p[key] || 0), 0);
  const onlineList = online.map(p => `<li><a href="#/player/${esc(p.uuid)}">${head(p.uuid, "head", 64, p.name)}
      <span class="name">${clanTag(p.clan)}${esc(p.name)}</span>
      <span class="meta">${p.afk ? `<span class="pill afk"><span class="dot"></span>AFK</span>` : esc(p.world)}</span></a></li>`).join("");
  const fame = hallOfFame();
  const join = s.address ? `<p>Spiel mit: <span class="join">${esc(s.address)}</span></p>` : `<p>Was gerade auf dem Server los ist.</p>`;
  return `
    <div class="page-head"><h1>Übersicht</h1>${join}</div>
    <div class="stats home">
      ${stat("Online", `${s.up ? online.length : 0}<small> / ${s.maxPlayers || 0}</small>`, "green", "", "lime_dye")}
      ${stat("Spieler", num(players.length), "", "", "player_head")}
      ${stat("Clans", num(state.clans.length), "", "", "white_banner")}
      ${stat("Gespielte Zeit", units(duration(sum("playtime"))), "", "", "clock")}
      ${stat("Blöcke gesetzt", num(sum("blocksPlaced")), "", "", "grass_block")}
      ${stat("Zurückgelegt", units(distance(sum("distance"))), "", "Zu Fuß, schwimmend, mit Elytra, Boot, Pferd und mehr", "leather_boots")}
      ${stat("Mob-Kills", num(sum("mobKills")), "", "", "iron_sword")}
      ${stat("Tode", num(sum("deaths")), "red", "", "skeleton_skull")}
    </div>
    <section class="card">
      <h2><span class="title">${icon("ender_eye")}Online</span> <span class="hint">${s.up ? "um " + time(s.updatedAt) : "Server offline"}</span></h2>
      ${onlineList ? `<ul class="people wide">${onlineList}</ul>` : `<p class="empty">${s.up ? "Gerade ist niemand online." : "Der Server ist offline."}</p>`}
    </section>
    ${window.Timeline ? window.Timeline.slot() : ""}
    <section class="card">
      <h2><span class="title">${window.ICONS?.trophy_gold || ""}Ruhmeshalle</span> <a class="hint" href="#/rankings">Pokale aus allen Rankings →</a></h2>
      <p class="fame-intro">Platz 1, 2 und 3 in jedem Ranking gibt einen Pokal. Wer die meisten Pokale hat, steht oben.</p>
      ${fame.length ? `<ol class="fame">${fame.map(fameRow).join("")}</ol>` : `<p class="empty">Noch hat niemand einen Pokal.</p>`}
    </section>
    ${window.Chat ? window.Chat.slot() : ""}`;
}

function rankingsPage() {
  return `
    <div class="page-head"><h1>Rankings</h1><p>Die Top ${TOP} in jeder Kategorie. Platz 1 bis 3 gibt einen Pokal für die <a href="#/">Ruhmeshalle</a>.</p></div>
    <div class="grid">${BOARDS.map(board).join("")}</div>`;
}

const columns = [
  { key: "name", label: "Spieler", cell: p => `<a href="#/player/${esc(p.uuid)}">${head(p.uuid, "head sm", 64, p.name)}${clanTag(p.clan)}<span class="pname">${esc(p.name)}</span></a>`, text: true },
  { key: "lastSeen", label: "Status", cell: p => statusPill(p), sortValue: p => p.online ? Number.MAX_SAFE_INTEGER - (p.afk ? 1 : 0) : p.lastSeen },
  { key: "playtime", label: "Spielzeit", cell: p => duration(p.playtime), num: true },
  { key: "activeTime", label: "Aktiv", cell: p => duration(p.activeTime), num: true },
  { key: "blocksPlaced", label: "Gesetzt", cell: p => num(p.blocksPlaced), num: true },
  { key: "blocksBroken", label: "Abgebaut", cell: p => num(p.blocksBroken), num: true },
  { key: "mobKills", label: "Mob-Kills", cell: p => num(p.mobKills), num: true },
  { key: "deaths", label: "Tode", cell: p => num(p.deaths), num: true },
  { key: "distance", label: "Strecke", cell: p => distance(p.distance), num: true },
  { key: "advancements", label: "Achievements", cell: p => num(p.advancements), num: true },
];

function playersPage() {
  return `
    <div class="page-head"><h1>Spieler</h1><p>Alle, die schon mal da waren. Klicke auf eine Spalte zum Sortieren.</p></div>
    <section class="card">
      <h2><span id="player-count">Alle Spieler</span>
        <input class="search" id="search" type="search" placeholder="Spieler oder Clans suchen" value="${esc(state.query)}" aria-label="Suchen"></h2>
      <div id="rows"></div>
    </section>`;
}

function drawPlayerRows() {
  const target = document.getElementById("rows");
  if (!target) return;
  const col = columns.find(c => c.key === state.sort.key) || columns[2];
  const value = col.sortValue || (p => col.text ? String(p[col.key]).toLowerCase() : p[col.key]);
  const q = state.query.trim().toLowerCase();
  const list = state.players
    .filter(p => !q || p.name.toLowerCase().includes(q) || (p.clan && (p.clan.name + " " + p.clan.tag).toLowerCase().includes(q)))
    .sort((a, b) => {
      const x = value(a), y = value(b);
      const r = x < y ? -1 : x > y ? 1 : 0;
      return state.sort.desc ? -r : r;
    });
  document.getElementById("player-count").textContent = `${list.length} von ${state.players.length} Spielern`;
  const headers = columns.map(c => `<th class="${c.num ? "num" : ""} ${c.key === state.sort.key ? "sorted" : ""}" data-sort="${c.key}" tabindex="0">
      ${esc(c.label)}${c.key === state.sort.key ? `<span class="arrow">${state.sort.desc ? "▼" : "▲"}</span>` : ""}</th>`).join("");
  const rows = list.map(p => `<tr>${columns.map(c => `<td class="${c.num ? "num" : ""}">${c.cell(p)}</td>`).join("")}</tr>`).join("");
  target.innerHTML = rows
    ? `<div class="table-wrap"><table><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table></div>`
    : `<p class="empty">${state.players.length ? "Kein Spieler passt zu deiner Suche." : "Es war noch niemand da."}</p>`;
}

function playerPage(uuid) {
  const p = state.players.find(x => x.uuid === uuid);
  if (!p) return `<a class="back" href="#/players">← Alle Spieler</a><section class="card"><h2>Spieler nicht gefunden</h2></section>`;
  const afkTime = Math.max(0, p.playtime - p.activeTime);
  return `
    <a class="back" href="#/players">← Alle Spieler</a>
    <section class="card">
      <div class="profile">
        ${head(p.uuid, "head xl", 128, p.name)}
        <div>
          <h1>${esc(p.name)}</h1>
          <div class="sub">
            ${statusPill(p)}
            ${p.clan ? `<a href="#/clans">${clanTag(p.clan)}${esc(p.clan.name)}${p.clanRole && p.clanRole !== "member" ? ` · ${esc(roleName(p.clanRole))}` : ""}</a>` : ""}
            <span>Dabei seit ${esc(date(p.firstJoin))}</span>
            ${p.online && p.world ? `<span>Welt: ${esc(p.world)}</span>` : ""}
          </div>
        </div>
      </div>
    </section>
    <section class="card">
      <h2>Statistiken</h2>
      ${statGroup("Zeit", [
        stat("Spielzeit", units(duration(p.playtime))),
        stat("Aktive Zeit", units(duration(p.activeTime)), "green", "Spielzeit ohne AFK"),
        stat("AFK-Zeit", units(duration(afkTime)), "muted"),
        stat("Längste Sitzung", units(duration(p.longestSession)), "", "Am längsten am Stück online"),
        stat("Logins", num(p.sessions)),
      ])}
      ${statGroup("Bauen & Abbauen", [
        stat("Blöcke gesetzt", num(p.blocksPlaced)),
        stat("Blöcke abgebaut", num(p.blocksBroken)),
        stat("Diamanten abgebaut", num(p.diamonds), "blue"),
        stat("Antiker Schutt abgebaut", num(p.debris)),
        stat("Items gecraftet", num(p.crafted)),
      ])}
      ${statGroup("Kampf", [
        stat("Mob-Kills", num(p.mobKills)),
        stat("Spieler-Kills", num(p.playerKills)),
        stat("Tode", num(p.deaths), "red"),
        stat("Kills pro Tod", esc(killsPerDeath(p)), "", p.deaths ? "Mob- und Spieler-Kills geteilt durch Tode" : "Noch nie gestorben"),
      ])}
      ${statGroup("Abenteuer", [
        stat("Zurückgelegt", units(distance(p.distance)), "", "Zu Fuß, schwimmend, mit Elytra, Boot, Pferd und mehr"),
        stat("Fische gefangen", num(p.fish)),
        stat("Tiere gezüchtet", num(p.bred)),
        stat("Dorfbewohner-Handel", num(p.trades)),
        stat("Achievements", num(p.advancements), "gold"),
      ])}
    </section>`;
}

function statGroup(title, tiles) {
  return `<h3 class="group">${esc(title)}</h3><div class="stats flat">${tiles.join("")}</div>`;
}

const ROLE_ORDER = { owner: 0, officer: 1, member: 2 };
const ROLE_NAMES = { owner: "Besitzer", officer: "Offizier", member: "Mitglied" };
const roleName = role => ROLE_NAMES[role] || role;

function clansPage() {
  const top = `<div class="page-head"><h1>Clans</h1><p>Gründe im Spiel deinen eigenen mit <b>/clan create &lt;Name&gt; &lt;Tag&gt;</b>. Alle Befehle: <a href="#/info">Befehle</a>.</p></div>`;
  if (!state.clans.length) return top + `<section class="card"><p class="empty">Noch keine Clans.</p></section>`;
  const byId = new Map(state.players.map(p => [p.uuid, p]));
  const clans = state.clans.map(c => {
    const members = c.members.map(m => ({ ...m, player: byId.get(m.uuid) })).filter(m => m.player);
    return {
      ...c, members,
      playtime: members.reduce((t, m) => t + m.player.playtime, 0),
      blocks: members.reduce((t, m) => t + m.player.blocksPlaced, 0),
      mobKills: members.reduce((t, m) => t + m.player.mobKills, 0),
      fish: members.reduce((t, m) => t + m.player.fish, 0),
      distance: members.reduce((t, m) => t + m.player.distance, 0),
      online: members.filter(m => m.player.online).length,
    };
  }).sort((a, b) => b.members.length - a.members.length || b.playtime - a.playtime);
  return top + `<div class="grid">${clans.map(c => `
    <section class="card">
      <div class="clan-top">${clanTag(c)}<span class="cname">${esc(c.name)}</span></div>
      <p class="clan-sub">Seit ${esc(date(c.created))}${c.online ? ` · <span class="on">${c.online} online</span>` : ""}</p>
      <div class="clan-figures">
        <div><b>${c.members.length}</b><span>Mitglieder</span></div>
        <div><b>${duration(c.playtime)}</b><span>gespielt</span></div>
        <div><b>${num(c.blocks)}</b><span>Blöcke gesetzt</span></div>
        <div><b>${num(c.mobKills)}</b><span>Mob-Kills</span></div>
        <div><b>${num(c.fish)}</b><span>Fische</span></div>
        <div><b>${distance(c.distance)}</b><span>zurückgelegt</span></div>
      </div>
      <div class="members">${[...c.members].sort((a, b) => (ROLE_ORDER[a.role] ?? 3) - (ROLE_ORDER[b.role] ?? 3) || a.player.name.localeCompare(b.player.name)).map(m => `<a class="member" href="#/player/${esc(m.uuid)}">${head(m.uuid, "head", 64, m.player.name)}
          ${esc(m.player.name)}${m.role !== "member" ? `<span class="role">${esc(roleName(m.role))}</span>` : ""}
          ${m.player.online ? `<span class="dot" title="online"></span>` : ""}</a>`).join("")}</div>
    </section>`).join("")}</div>`;
}

// ---------------------------------------------------------------- info page (commands)

const COMMANDS = [
  { title: "Clans", intro: "Gründe mit Freunden einen Clan. Euer Clan-Tag steht in der Tab-Liste und im Chat vor eurem Namen, ihr habt einen eigenen Chat und eine gemeinsame Truhe. Geld gibt es keins.", list: [
    ["/clan create <Name> <Tag>", "Gründet einen neuen Clan. Name: 3 bis 16 Zeichen (Buchstaben, Zahlen, _ oder -). Tag: 2 bis 5 Buchstaben oder Zahlen, zum Beispiel BFX.", "Alle"],
    ["/clan invite <Spieler>", "Lädt einen Spieler in deinen Clan ein. Die Einladung gilt 5 Minuten.", "Besitzer, Offiziere"],
    ["/clan accept", "Nimmt eine Clan-Einladung an.", "Alle"],
    ["/clan deny", "Lehnt eine Clan-Einladung ab.", "Alle"],
    ["/cc <Nachricht>", "Clan-Chat: nur die Mitglieder deines Clans sehen die Nachricht.", "Mitglieder"],
    ["/clan chest", "Öffnet die gemeinsame Clan-Truhe. Sie ist so groß wie eine Doppeltruhe (54 Plätze) und alle Mitglieder sehen dieselbe Truhe.", "Mitglieder"],
    ["/clan info [Clan]", "Zeigt die Mitglieder, das Gründungsdatum und ob Friendly Fire an ist. Ohne Namen: dein eigener Clan.", "Alle"],
    ["/clan list", "Zeigt alle Clans auf dem Server.", "Alle"],
    ["/clan leave", "Verlässt deinen Clan. Der Besitzer muss den Clan vorher abgeben oder auflösen.", "Mitglieder"],
    ["/clan kick <Spieler>", "Wirft ein Mitglied aus dem Clan. Offiziere können nur normale Mitglieder rauswerfen.", "Besitzer, Offiziere"],
    ["/clan promote <Spieler>", "Macht ein Mitglied zum Offizier.", "Besitzer"],
    ["/clan demote <Spieler>", "Macht einen Offizier wieder zum normalen Mitglied.", "Besitzer"],
    ["/clan transfer <Spieler>", "Gibt den Clan an ein anderes Mitglied ab. Du wirst dann Offizier.", "Besitzer"],
    ["/clan rename <Name>", "Gibt dem Clan einen neuen Namen.", "Besitzer"],
    ["/clan tag <Tag>", "Ändert den Clan-Tag.", "Besitzer"],
    ["/clan color <Farbe>", "Ändert die Farbe des Clan-Tags. Farben: gold, gelb, rot, dunkelrot, gruen, dunkelgruen, tuerkis, dunkeltuerkis, blau, dunkelblau, pink, lila, weiss, grau, dunkelgrau, schwarz.", "Besitzer"],
    ["/clan friendlyfire on|off", "Ob sich Clan-Mitglieder gegenseitig Schaden machen können. Standard: aus.", "Besitzer, Offiziere"],
    ["/clan disband", "Löst den Clan für alle auf (mit /clan disband confirm bestätigen). Die Clan-Truhe muss dafür leer sein, damit nichts verloren geht.", "Besitzer"],
  ]},
  { title: "Mobs", intro: "Damit dein Haustier, dein Dorfbewohner oder dein Farmtier nicht einfach verschwindet.", list: [
    ["/lockmob", "Schau einen Mob an (bis 6 Blöcke entfernt): er verschwindet nie mehr (despawnt nicht). Sonst ändert sich nichts, er kann weiter Schaden nehmen und sterben.", "Alle"],
    ["/unlockmob", "Schau einen gesperrten Mob an: er kann wieder ganz normal verschwinden. Geht nur bei Mobs, die du selbst gesperrt hast (Admins dürfen alle entsperren).", "Alle"],
  ]},
  { title: "Statistiken", intro: "Alles, was du im Spiel siehst, steht auch hier auf der Webseite.", list: [
    ["/stats", "Zeigt deine Spielzeit (und davon aktive Zeit), längste Sitzung, Logins, gesetzte und abgebaute Blöcke, gecraftete Items, abgebaute Diamanten und Antiken Schutt, getötete Mobs, Tode, Achievements, zurückgelegte Strecke, gefangene Fische, gezüchtete Tiere und Handel mit Dorfbewohnern. Auch als /playtime.", "Alle"],
    ["/clyro", "Zeigt alle Befehle mit kurzer Erklärung im Chat. Auch als /cl.", "Alle"],
  ]},
  { title: "Admins", intro: "Nur für Admins (Operatoren) des Servers.", list: [
    ["/clanadmin rename <Clan> <Name>", "Benennt jeden Clan um, zum Beispiel bei einem unpassenden Namen.", "Admins"],
    ["/clanadmin tag <Clan> <Tag>", "Ändert den Tag jedes Clans.", "Admins"],
    ["/clanadmin disband <Clan>", "Löst jeden Clan auf.", "Admins"],
    ["/unlockallmobs", "Entsperrt alle gesperrten Mobs in allen Welten (kurz: /unlockall). Mobs in Gebieten, in denen gerade niemand ist, werden entsperrt, sobald jemand in die Nähe kommt.", "Admins"],
  ]},
];

function infoPage() {
  const s = state.data.server || {};
  const sections = COMMANDS.map(group => `
    <section class="card">
      <h2>${esc(group.title)}</h2>
      <p class="info-intro">${esc(group.intro)}</p>
      <dl class="commands">${group.list.map(([cmd, text, who]) => `
        <div class="command"><dt><code>${esc(cmd)}</code><span class="who">${esc(who)}</span></dt><dd>${esc(text)}</dd></div>`).join("")}
      </dl>
    </section>`).join("");
  return `
    <div class="page-head"><h1>Befehle</h1><p>Alle Befehle auf dem Server. Im Spiel zeigt <b>/clyro</b> dieselbe Liste.${s.address ? ` Server-Adresse: <span class="join">${esc(s.address)}</span>` : ""}</p></div>
    <div class="info-grid">${sections}</div>`;
}

// ---------------------------------------------------------------- events

function sortBy(key) {
  state.sort = { key, desc: state.sort.key === key ? !state.sort.desc : key !== "name" };
  drawPlayerRows();
}

app.addEventListener("click", e => {
  const th = e.target.closest("th[data-sort]");
  if (th) sortBy(th.dataset.sort);
});
app.addEventListener("keydown", e => {
  const th = e.target.closest("th[data-sort]");
  if (th && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); sortBy(th.dataset.sort); }
});
app.addEventListener("input", e => {
  if (e.target.id === "search") { state.query = e.target.value; drawPlayerRows(); }
});

window.addEventListener("hashchange", () => {
  // A farm form with unsaved changes asks first (farms.js).
  if (window.Farms && !window.Farms.allowLeave()) return;
  render(true);
  window.scrollTo(0, 0);
});
load();
// The plugin writes every 30 s. Read again every 60 s, but only while the page is visible (less load).
setInterval(() => { if (!document.hidden) load(); }, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
