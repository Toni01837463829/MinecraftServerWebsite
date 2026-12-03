// Farms page: every farm on the server (iron farm, creeper farm, ...) with up to 5 pictures, coordinates,
// what it makes ("Ertrag") and who built it, plus a free text how to use it. Everyone can add, change and
// delete farms, without logging in.
//
//   #/farms          all farms as cards, the last card (+) adds a new farm
//   #/farms/new      add a farm
//   #/farm/12        one farm: title, pictures on the left, Ertrag/Koordinaten/Gebaut von on the right, text below
//   #/farm/12/edit   change a farm
//
// Reading: the tables farms and farm_images in Supabase (publishable key, read only).
// Writing: the functions save_farm and delete_farm in Supabase (supabase/schema.sql). They check everything
// again, so nothing broken can be saved even if someone changes this file in their browser.
// Pictures are made small in the browser before uploading: WebP (JPEG on Safari), at most 1600 pixels,
// about 100-300 KB, plus a small copy (at most 640 pixels) for the cards.
//
// Uses helpers from app.js: state, esc, head, clanTag, notices.
"use strict";

window.Farms = (() => {
  const MAX_IMAGES = 5;
  const PICTURE = { side: 1600, budget: 300 * 1024, qualities: [0.82, 0.74, 0.66] };
  const THUMB = { side: 640, budget: 60 * 1024, qualities: [0.72, 0.6] };
  const DIMENSIONS = {
    overworld: { name: "Oberwelt", icon: "textures/grass_block.png" },
    nether: { name: "Nether", icon: "textures/items/netherrack.png" },
    end: { name: "End", icon: "textures/items/end_stone.png" },
  };
  // short (cards, farm page) and long (form) names
  const PER = { minute: ["Min.", "/ Minute"], hour: ["Std.", "/ Stunde"], day: ["Tag", "/ Tag"] };
  const FARM_ICON = "hopper";

  // Items for "Ertrag": German name, texture in textures/items/, other words to find it (and to show the
  // picture when someone types one of them). Other items can be typed in too, they just have no picture.
  const ITEMS = [
    ["Eisenbarren", "iron_ingot", "eisen iron ingot"],
    ["Smaragd", "emerald", "smaragde emerald emeralds"],
    ["Totem der Unsterblichkeit", "totem_of_undying", "totem totems undying"],
    ["Schwarzpulver", "gunpowder", "gunpowder pulver creeper"],
    ["Goldbarren", "gold_ingot", "gold ingot"],
    ["Goldklumpen", "gold_nugget", "gold nugget nuggets"],
    ["Erfahrung (XP)", "experience_bottle", "xp exp erfahrung level"],
    ["Knochen", "bone", "bone bones"],
    ["Knochenmehl", "bone_meal", "bonemeal bone_meal dünger"],
    ["Pfeil", "arrow", "pfeile arrow arrows"],
    ["Faden", "string", "fäden string"],
    ["Spinnenauge", "spider_eye", "spinnenaugen spider eye"],
    ["Verrottetes Fleisch", "rotten_flesh", "fleisch rotten flesh zombie"],
    ["Enderperle", "ender_pearl", "enderperlen ender pearl pearls"],
    ["Lohenrute", "blaze_rod", "lohenruten blaze rod"],
    ["Böenrute", "breeze_rod", "böenruten breeze rod"],
    ["Schleimball", "slime_ball", "schleimbälle schleim slime slimeball"],
    ["Magmacreme", "magma_cream", "magma cream"],
    ["Redstone", "redstone", "redstone-staub"],
    ["Glowstonestaub", "glowstone_dust", "glowstone"],
    ["Glasflasche", "glass_bottle", "glasflaschen bottle"],
    ["Stock", "stick", "stöcke stick sticks"],
    ["Zucker", "sugar", "sugar"],
    ["Zuckerrohr", "sugar_cane", "sugar cane"],
    ["Bambus", "bamboo", "bamboo"],
    ["Kaktus", "cactus_side", "kakteen cactus"],
    ["Kürbis", "pumpkin_side", "kürbisse pumpkin pumpkins"],
    ["Melone", "melon_side", "melonen melon"],
    ["Melonenscheibe", "melon_slice", "melonenscheiben melon slice"],
    ["Weizen", "wheat", "wheat"],
    ["Karotte", "carrot", "karotten möhre carrot carrots"],
    ["Kartoffel", "potato", "kartoffeln potato potatoes"],
    ["Rote Bete", "beetroot", "beetroot"],
    ["Seetang", "kelp", "kelp"],
    ["Getrockneter Seetang", "dried_kelp", "dried kelp"],
    ["Kakaobohnen", "cocoa_beans", "kakao cocoa"],
    ["Süßbeeren", "sweet_berries", "beeren sweet berries"],
    ["Leuchtbeeren", "glow_berries", "glow berries"],
    ["Honigflasche", "honey_bottle", "honigflaschen honig honey"],
    ["Honigwabe", "honeycomb", "honigwaben honeycomb"],
    ["Wolle", "white_wool", "wool schaf"],
    ["Leder", "leather", "leather kuh"],
    ["Feder", "feather", "federn feather feathers huhn"],
    ["Ei", "egg", "eier egg eggs"],
    ["Gebratenes Hühnchen", "cooked_chicken", "hühnchen chicken"],
    ["Rohes Rindfleisch", "beef", "rindfleisch beef"],
    ["Rohes Schweinefleisch", "porkchop", "schweinefleisch porkchop"],
    ["Roher Kabeljau", "cod", "kabeljau fisch fish cod"],
    ["Roher Lachs", "salmon", "lachs salmon"],
    ["Tintenbeutel", "ink_sac", "tinte ink sac"],
    ["Leuchttintenbeutel", "glow_ink_sac", "glow ink"],
    ["Prismarinscherbe", "prismarine_shard", "prismarinscherben prismarine shard"],
    ["Prismarinkristalle", "prismarine_crystals", "prismarine crystals"],
    ["Netherwarze", "nether_wart", "netherwarzen nether wart"],
    ["Netherquarz", "quartz", "quarz quartz"],
    ["Ghastträne", "ghast_tear", "ghasttränen ghast tear"],
    ["Phantomhaut", "phantom_membrane", "phantomhäute phantom membrane"],
    ["Shulkerschale", "shulker_shell", "shulkerschalen shulker shell"],
    ["Wither-Rose", "wither_rose", "witherrose wither rose"],
    ["Mohn", "poppy", "poppy blume"],
    ["Kaninchenfell", "rabbit_hide", "rabbit hide"],
    ["Hasenpfote", "rabbit_foot", "rabbit foot"],
    ["Verzaubertes Buch", "enchanted_book", "bücher buch enchanted book"],
    ["Namensschild", "name_tag", "name tag"],
    ["Sattel", "saddle", "saddle"],
    ["Nautilusschale", "nautilus_shell", "nautilus shell"],
    ["Dreizack", "trident", "trident"],
    ["Schneeball", "snowball", "schneebälle schnee snowball"],
    ["Eis", "ice", "ice"],
    ["Obsidian", "obsidian", "obsidian"],
    ["Bruchstein", "cobblestone", "cobblestone cobble"],
    ["Stein", "stone", "stone"],
    ["Basalt", "basalt_side", "basalt"],
    ["Schwarzstein", "blackstone", "blackstone"],
    ["Sand", "sand", "sand"],
    ["Kies", "gravel", "gravel"],
    ["Feuerstein", "flint", "flint"],
    ["Tonklumpen", "clay_ball", "ton clay"],
    ["Eichenstamm", "oak_log", "holz baum log wood"],
    ["Kohle", "coal", "coal"],
    ["Holzkohle", "charcoal", "charcoal"],
    ["Kupferbarren", "copper_ingot", "kupfer copper"],
    ["Lapislazuli", "lapis_lazuli", "lapis"],
    ["Diamant", "diamond", "diamanten diamond diamonds"],
    ["Amethystscherbe", "amethyst_shard", "amethyst"],
    ["Spitzer Tropfstein", "pointed_dripstone", "tropfstein dripstone"],
    ["Moosblock", "moss_block", "moos moss"],
    ["Heuballen", "hay_block_side", "heu hay"],
    ["Chorusfrucht", "chorus_fruit", "chorus"],
    ["Harzklumpen", "resin_clump", "harz resin"],
    ["Roter Pilz", "red_mushroom", "pilz pilze mushroom"],
    ["Brauner Pilz", "brown_mushroom", "pilz pilze mushroom"],
    ["Feuerwerksrakete", "firework_rocket", "rakete raketen firework rocket"],
    ["TNT", "tnt_side", "tnt"],
  ].map(([name, file, words]) => ({ name, file, words: words.split(" "), find: (name + " " + words).toLowerCase() }));

  /** Item picture for a name like "Smaragd", "Smaragde" or "emerald", or null. */
  function itemFile(name) {
    const n = String(name || "").trim().toLowerCase();
    if (!n) return null;
    const hit = ITEMS.find(i => i.name.toLowerCase() === n || i.words.includes(n));
    return hit ? hit.file : null;
  }
  function itemIcon(name, cls = "icon") {
    const file = itemFile(name);
    return file ? `<img class="${cls}" src="textures/items/${file}.png" width="16" height="16" alt="">` : "";
  }
  const farmIcon = (cls = "icon") => `<img class="${cls}" src="textures/items/${FARM_ICON}.png" width="16" height="16" alt="">`;

  const st = {
    farms: null,           // all farms (without picture data); null = not read yet
    signature: "",
    loading: null,         // the running read, so it never runs twice
    missing: false,        // the tables don't exist in Supabase yet
    failed: false,
    thumbs: new Map(),     // picture id -> object URL of the small copy
    full: new Map(),       // picture id -> object URL of the picture
    busy: new Set(),
    query: "",
    shown: "",             // the #route that is on the screen
    gallery: 0,            // which picture of the farm is shown
    lightbox: null,
    editor: null,          // the form while adding/changing a farm
  };

  // ---------------------------------------------------------------- talking to Supabase

  function config() { return window.SITE_CONFIG || {}; }
  function base() { return (config().supabaseUrl || location.origin).replace(/\/+$/, ""); }
  function headers(extra = {}) {
    const key = config().supabaseKey || "";
    const h = { apikey: key, ...extra };
    // Old-style keys (start with "eyJ") must also be sent as Bearer. New sb_publishable_ keys must not.
    if (key.startsWith("eyJ")) h.Authorization = "Bearer " + key;
    return h;
  }

  function problem(status, text) {
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    const e = new Error((json && json.message) || `${status} ${text}`);
    e.status = status;
    // P0001 = a message from save_farm/delete_farm, written for the website ("Der Titel muss ...").
    e.userMessage = json && json.code === "P0001" ? json.message : "";
    e.missing = /PGRST20[25]|42P01|42883|does not exist|Could not find the/.test(text);
    return e;
  }

  async function get(path) {
    const r = await fetch(`${base()}/rest/v1/${path}`, { headers: headers(), cache: "no-store" });
    if (!r.ok) throw problem(r.status, await r.text().catch(() => ""));
    return r.json();
  }

  /** Calls save_farm or delete_farm. With XMLHttpRequest, so the button can show how much is uploaded. */
  function rpc(name, body, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${base()}/rest/v1/rpc/${name}`);
      for (const [k, v] of Object.entries(headers({ "Content-Type": "application/json" }))) xhr.setRequestHeader(k, v);
      if (onProgress) xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try { resolve(xhr.responseText ? JSON.parse(xhr.responseText) : null); } catch { resolve(null); }
        } else {
          reject(problem(xhr.status, xhr.responseText));
        }
      };
      xhr.onerror = () => reject(Object.assign(new Error("network"), { network: true }));
      xhr.send(JSON.stringify(body));
    });
  }

  const LIST = "id,title,description,dimension,x,y,z,outputs,builders,created_at,updated_at,farm_images(id,position,mime,width,height)";

  function toFarm(r) {
    const n = v => (v === null || v === undefined ? null : Number(v));
    return {
      id: Number(r.id),
      title: String(r.title || ""),
      description: String(r.description || ""),
      dimension: DIMENSIONS[r.dimension] ? r.dimension : "overworld",
      x: n(r.x), y: n(r.y), z: n(r.z),
      outputs: (Array.isArray(r.outputs) ? r.outputs : [])
        .map(o => ({ amount: Number(o.amount) || 0, item: String(o.item || ""), per: PER[o.per] ? o.per : "hour" })),
      builders: Array.isArray(r.builders) ? r.builders : [],
      created: Number(r.created_at) || 0,
      updated: Number(r.updated_at) || 0,
      images: (r.farm_images || []).slice().sort((a, b) => a.position - b.position)
        .map(i => ({ id: Number(i.id), mime: i.mime, width: i.width, height: i.height })),
    };
  }

  async function readFarms() {
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await get(`farms?select=${LIST}&farm_images.order=position&order=id&limit=1000&offset=${offset}`);
      rows.push(...page);
      if (page.length < 1000) return rows.map(toFarm);
    }
  }

  /** Reads all farms again. Answers true when something changed (so the page should be drawn again). */
  function refresh() {
    if (st.loading) return st.loading;
    st.loading = readFarms().then(list => {
      const signature = JSON.stringify(list);
      const changed = signature !== st.signature || st.missing || st.failed;
      st.farms = list;
      st.signature = signature;
      st.missing = st.failed = false;
      return changed;
    }).catch(e => {
      console.warn("Could not read the farms:", e);
      if (st.farms !== null) return false;  // keep showing what we have
      st.missing = !!e.missing;
      st.failed = !e.missing;
      return true;
    }).finally(() => { st.loading = null; });
    return st.loading;
  }

  function toUrl(mime, b64) {
    const bin = atob(b64 || "");
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mime === "image/jpeg" ? "image/jpeg" : "image/webp" }));
  }

  /** Reads the small copies of these pictures (only the ones not read yet). */
  async function loadThumbs(ids) {
    const need = [...new Set(ids)].filter(id => !st.thumbs.has(id) && !st.busy.has("t" + id));
    if (!need.length) return;
    need.forEach(id => st.busy.add("t" + id));
    try {
      for (let i = 0; i < need.length; i += 12) {
        const rows = await get(`farm_images?select=id,mime,thumb_base64&id=in.(${need.slice(i, i + 12).join(",")})`);
        for (const r of rows) st.thumbs.set(Number(r.id), toUrl(r.mime, r.thumb_base64));
        paint();
      }
    } catch (e) {
      console.warn("Could not read farm pictures:", e);
    } finally {
      need.forEach(id => st.busy.delete("t" + id));
    }
  }

  /** Reads one big picture. */
  async function loadFull(id) {
    if (!id || st.full.has(id) || st.busy.has("f" + id)) return;
    st.busy.add("f" + id);
    try {
      const [r] = await get(`farm_images?select=id,mime,data_base64&id=eq.${id}`);
      if (r) st.full.set(id, toUrl(r.mime, r.data_base64));
      paint();
    } catch (e) {
      console.warn("Could not read a farm picture:", e);
    } finally {
      st.busy.delete("f" + id);
    }
  }

  /** Puts the pictures that are read by now into every <img data-img="id">. Big ones show the small copy first. */
  function paint() {
    document.querySelectorAll("img[data-img]").forEach(img => {
      const id = Number(img.dataset.img);
      const full = img.dataset.size === "full";
      const src = full ? st.full.get(id) || st.thumbs.get(id) : st.thumbs.get(id);
      if (src && img.getAttribute("src") !== src) img.src = src;
      img.classList.toggle("ready", !!src);
      img.classList.toggle("blurry", full && !st.full.has(id));
    });
  }

  // ---------------------------------------------------------------- small helpers

  const find = id => (st.farms || []).find(f => f.id === Number(id));
  const playerMap = () => new Map(state.players.map(p => [p.uuid, p]));
  const amount = a => Number(a).toLocaleString("de-DE", { maximumFractionDigits: 2 });
  const kb = bytes => `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("de-DE")} KB`;
  const hasCoords = f => f.x !== null && f.y !== null && f.z !== null;

  function stamp(ms) {
    return new Date(ms).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " Uhr";
  }

  /**
   * The farm text, with a small part of Markdown:
   *   # Überschrift   **fett**   *kursiv*   __unterstrichen__   - Liste   1. Liste
   * Everything is escaped first, so no HTML from the text gets onto the page. Web links become clickable.
   * Old texts without Markdown look like before (lines and empty lines stay).
   */
  function richText(text) {
    const links = [];
    const inline = line => esc(line)
      // links first, so * and _ inside an address are left alone
      .replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)"'\]]/g, url => {
        links.push(`<a href="${url}" target="_blank" rel="noopener noreferrer nofollow">${url}</a>`);
        return `\u0000${links.length - 1}\u0000`;
      })
      .replace(/\*\*(?=\S)(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/__(?=\S)(.+?)__/g, "<u>$1</u>")
      .replace(/(^|[^*\w])\*(?=\S)(.+?)\*(?![*\w])/g, "$1<em>$2</em>")
      .replace(/(^|[^_\w])_(?=\S)(.+?)_(?![_\w])/g, "$1<em>$2</em>")
      .replace(/\u0000(\d+)\u0000/g, (_, i) => links[Number(i)]);
    const out = [];
    let para = [];
    let list = null;   // { tag: "ul" | "ol", items: [] }
    const flushPara = () => { if (para.length) out.push(`<p>${para.join("<br>")}</p>`); para = []; };
    const flushList = () => { if (list) out.push(`<${list.tag}>${list.items.map(i => `<li>${i}</li>`).join("")}</${list.tag}>`); list = null; };
    for (const raw of String(text || "").replace(/\r\n?/g, "\n").split("\n")) {
      const line = raw.replace(/\s+$/, "");
      let m;
      if (!line.trim()) { flushPara(); flushList(); continue; }
      if ((m = line.match(/^\s*(#{1,3})\s+(.*)$/))) {
        flushPara(); flushList();
        const tag = ["h3", "h4", "h5"][m[1].length - 1];   // # big, ## middle, ### small headline
        out.push(`<${tag}>${inline(m[2])}</${tag}>`);
      } else if ((m = line.match(/^\s*([-*•])\s+(.*)$/)) || (m = line.match(/^\s*(\d{1,3})[.)]\s+(.*)$/))) {
        flushPara();
        const tag = /\d/.test(m[1]) ? "ol" : "ul";
        if (!list || list.tag !== tag) { flushList(); list = { tag, items: [] }; }
        list.items.push(inline(m[2]));
      } else {
        flushList();
        para.push(inline(line));
      }
    }
    flushPara(); flushList();
    return out.join("");
  }

  // ---------------------------------------------------------------- text toolbar (Markdown)

  const MD_TOOLS = [
    { tool: "h1", title: "Große Überschrift", label: "<b>H1</b>" },
    { tool: "h2", title: "Mittlere Überschrift", label: "<b>H2</b>" },
    { tool: "h3", title: "Kleine Überschrift", label: "<b>H3</b>" },
    { tool: "b", title: "Fett (Strg+B)", label: "<b>B</b>" },
    { tool: "i", title: "Kursiv (Strg+I)", label: "<i>I</i>" },
    { tool: "u", title: "Unterstrichen (Strg+U)", label: "<u>U</u>" },
    { tool: "ul", title: "Liste", label: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/></svg>' },
    { tool: "ol", title: "Nummerierte Liste", label: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6h10M10 12h10M10 18h10"/><path class="num" d="M4 4.5h1.5V9M3.5 14.2c.4-.6 2.4-.9 2.4.4 0 1-2.4 2-2.4 3.4h2.6"/></svg>' },
  ];
  const WRAP = { b: "**", i: "*", u: "__" };

  /** Puts text into the textarea so that Strg+Z still works, and tells the form about it. */
  function typeInto(ta, start, end, text, selStart, selEnd) {
    ta.focus();
    ta.setSelectionRange(start, end);
    let done = false;
    try { done = document.execCommand("insertText", false, text); } catch { /* old browser */ }
    if (!done || ta.value.slice(start, start + text.length) !== text) {
      ta.setRangeText(text, start, end, "end");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
    ta.setSelectionRange(selStart, selEnd);
  }

  function applyTool(ta, tool) {
    const v = ta.value;
    let a = ta.selectionStart;
    let b = ta.selectionEnd;
    if (WRAP[tool]) {
      const mark = WRAP[tool];
      // no selection: take the word the cursor is in
      if (a === b) {
        while (a > 0 && /\S/.test(v[a - 1])) a--;
        while (b < v.length && /\S/.test(v[b])) b++;
      }
      // keep spaces out of the marks
      while (a < b && /\s/.test(v[a])) a++;
      while (b > a && /\s/.test(v[b - 1])) b--;
      const inner = v.slice(a, b);
      const len = mark.length;
      // already marked (inside or just around the selection): remove the marks again
      if (inner.length >= 2 * len && inner.startsWith(mark) && inner.endsWith(mark) && !(tool === "i" && inner.startsWith("**") && !inner.startsWith("***"))) {
        const plain = inner.slice(len, -len);
        return typeInto(ta, a, b, plain, a, a + plain.length);
      }
      if (v.slice(a - len, a) === mark && v.slice(b, b + len) === mark && !(tool === "i" && (v[a - 2] === "*" || v[b + 1] === "*"))) {
        return typeInto(ta, a - len, b + len, inner, a - len, b - len);
      }
      const word = inner || "Text";
      return typeInto(ta, a, b, mark + word + mark, a + len, a + len + word.length);
    }
    // line tools work on every line of the selection
    const lineStart = v.lastIndexOf("\n", a - 1) + 1;
    let lineEnd = v.indexOf("\n", b > a && v[b - 1] === "\n" ? b - 1 : b);
    if (lineEnd < 0) lineEnd = v.length;
    const lines = v.slice(lineStart, lineEnd).split("\n");
    const pattern = { h1: /^#\s+/, h2: /^##\s+/, h3: /^###\s+/, ul: /^\s*[-*•]\s+/, ol: /^\s*\d{1,3}[.)]\s+/ }[tool];
    const any = /^(\s*#{1,3}\s+|\s*[-*•]\s+|\s*\d{1,3}[.)]\s+)/;
    const filled = lines.filter(l => l.trim());
    const allHave = filled.length > 0 && filled.every(l => pattern.test(l));
    let n = 0;
    const changed = lines.map(l => {
      if (!l.trim() && lines.length > 1) return l;
      if (allHave) return l.replace(pattern, "");
      const bare = l.replace(any, "");
      if (tool[0] === "h") return "#".repeat(Number(tool[1])) + " " + bare;
      if (tool === "ul") return "- " + bare;
      return `${++n}. ` + bare;
    }).join("\n");
    const single = lines.length === 1;
    const caret = single ? lineStart + changed.length : lineStart;
    return typeInto(ta, lineStart, lineEnd, changed, single ? caret : lineStart, single ? caret : lineStart + changed.length);
  }

  function mdToolbar(preview) {
    return `<div class="md-bar" role="toolbar" aria-label="Text formatieren">
        <div class="md-tools">${MD_TOOLS.map(t => `<button type="button" class="md-btn" data-action="md" data-tool="${t.tool}" title="${t.title}" aria-label="${t.title}"${preview ? " disabled" : ""}>${t.label}</button>`).join("")}</div>
        <div class="seg md-mode">
          <button type="button" data-action="md-mode" data-mode="write" class="${preview ? "" : "active"}">Schreiben</button>
          <button type="button" data-action="md-mode" data-mode="preview" class="${preview ? "active" : ""}">Vorschau</button>
        </div>
      </div>`;
  }

  function drawPreview() {
    const ed = st.editor;
    const ta = document.getElementById("f-text");
    const box = document.getElementById("f-preview");
    const bar = document.getElementById("f-mdbar");
    if (!ta || !box || !bar) return;
    bar.innerHTML = mdToolbar(ed.preview);
    ta.hidden = !!ed.preview;
    box.hidden = !ed.preview;
    if (ed.preview) {
      box.innerHTML = ed.description.trim() ? richText(ed.description) : `<p class="empty">Noch nichts geschrieben.</p>`;
    }
  }

  function dimPill(dimension) {
    const d = DIMENSIONS[dimension] || DIMENSIONS.overworld;
    return `<span class="dim ${dimension}"><img src="${d.icon}" alt="" width="16" height="16">${d.name}</span>`;
  }

  function sortedFarms() {
    return [...(st.farms || [])].sort((a, b) => a.title.localeCompare(b.title, "de", { sensitivity: "base" }));
  }

  function toast(text) {
    document.querySelector(".toast")?.remove();
    const el = document.createElement("div");
    el.className = "toast";
    el.setAttribute("role", "status");
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => el.classList.add("gone"), 2600);
    setTimeout(() => el.remove(), 3200);
  }

  const ICON = {
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>',
    expand: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>',
    left: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    right: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
    photo: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-9 8"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  };

  // ---------------------------------------------------------------- overview (#/farms)

  function listPage() {
    const count = st.farms ? st.farms.length : 0;
    const intro = count
      ? "Alle Farms auf dem Server: wo sie stehen, was sie bringen und wie man sie benutzt."
      : "Hier kommen alle Farms vom Server hin: wo sie stehen, was sie bringen und wie man sie benutzt.";
    return `
      <div class="page-head farms-head">
        <div><h1>Farms</h1><p>${intro}</p></div>
        ${count > 3 ? `<input class="search" id="farm-search" type="search" placeholder="Farm, Item oder Spieler suchen" value="${esc(st.query)}" aria-label="Farms suchen">` : ""}
      </div>
      <div class="grid farms" id="farm-grid">${gridHtml()}</div>`;
  }

  function gridHtml() {
    if (st.farms === null) {
      if (st.missing) return `<div class="notice wide">Die Tabellen für die Farms fehlen noch in der Datenbank. Führe <b>supabase/schema.sql</b> nochmal im Supabase SQL Editor aus (das löscht nichts).</div>`;
      if (st.failed) return `<div class="card loading wide">Die Farms können gerade nicht geladen werden. Versuche es in einer Minute nochmal.</div>`;
      return `<div class="card loading wide">Lädt...</div>`;
    }
    const players = playerMap();
    const q = st.query.trim().toLowerCase();
    const list = sortedFarms().filter(f => !q || [f.title, ...f.outputs.map(o => o.item),
      ...f.builders.map(u => players.get(u)?.name || "")].join(" ").toLowerCase().includes(q));
    const none = q && !list.length ? `<p class="empty wide">Keine Farm passt zu deiner Suche.</p>` : "";
    return none + list.map(f => card(f, players)).join("") + `
      <a class="card farm-add" href="#/farms/new">
        <span class="plus">${ICON.plus}</span>
        <b>Farm hinzufügen</b>
        <small>Bilder, Koordinaten, Output und Anleitung</small>
      </a>`;
  }

  function card(f, players) {
    const cover = f.images[0];
    const pic = cover
      ? `<img class="farm-pic" data-img="${cover.id}" data-size="thumb" alt="">`
      : `<span class="farm-pic none">${itemIcon(f.outputs[0]?.item, "icon-big") || farmIcon("icon-big")}</span>`;
    const outs = f.outputs.slice(0, 3).map(o => `<li>${itemIcon(o.item) || farmIcon("icon faded")}
        <span class="name">${esc(o.item)}</span><span class="amount">${amount(o.amount)}<small> / ${PER[o.per][0]}</small></span></li>`).join("");
    const more = f.outputs.length > 3 ? `<li class="more">und ${f.outputs.length - 3} weitere</li>` : "";
    const builders = f.builders.map(u => players.get(u)).filter(Boolean);
    const heads = builders.slice(0, 4).map(p => head(p.uuid, "head", 64, p.name)).join("");
    const names = builders.map(p => p.name).join(", ");
    return `
      <a class="card farm-card" href="#/farm/${f.id}">
        <div class="farm-media">${pic}
          ${dimPill(f.dimension)}
          ${f.images.length > 1 ? `<span class="pics">${ICON.photo}${f.images.length}</span>` : ""}
        </div>
        <div class="farm-body">
          <h2><span class="title">${itemIcon(f.outputs[0]?.item) || farmIcon()}<span class="t">${esc(f.title)}</span></span></h2>
          ${outs ? `<ul class="yields">${outs}${more}</ul>` : `<span class="empty">Noch kein Output eingetragen.</span>`}
          <div class="farm-foot">
            ${builders.length ? `<span class="by" title="Gebaut von ${esc(names)}"><span class="stack">${heads}</span><span class="names">${esc(names)}</span></span>` : `<span class="by none">Erbauer unbekannt</span>`}
            ${hasCoords(f) ? `<span class="xyz">${f.x} / ${f.y} / ${f.z}</span>` : ""}
          </div>
        </div>
      </a>`;
  }

  // ---------------------------------------------------------------- one farm (#/farm/12)

  function detailPage(f) {
    const players = playerMap();
    const builders = f.builders.map(u => players.get(u)).filter(Boolean);
    const yields = f.outputs.length
      ? `<ul class="yields big">${f.outputs.map(o => `<li>${itemIcon(o.item) || farmIcon("icon faded")}
          <span class="name">${esc(o.item)}</span>
          <span class="amount"><b>${amount(o.amount)}</b><small> / ${PER[o.per][0]}</small></span></li>`).join("")}</ul>`
      : `<p class="empty">Noch nicht eingetragen.</p>`;
    const coords = hasCoords(f)
      ? `<div class="xyz-grid">${["x", "y", "z"].map(k => `<div><span>${k.toUpperCase()}</span><b>${f[k]}</b></div>`).join("")}</div>
         <button type="button" class="btn ghost small" data-action="copy" data-copy="${f.x} ${f.y} ${f.z}">${ICON.copy}<span>Koordinaten kopieren</span></button>`
      : `<p class="empty">Noch nicht eingetragen.</p>`;
    const people = builders.length
      ? `<div class="members">${builders.map(p => `<a class="member" href="#/player/${esc(p.uuid)}">${head(p.uuid, "head", 64, p.name)}${clanTag(p.clan)}${esc(p.name)}</a>`).join("")}</div>`
      : `<p class="empty">Unbekannt.</p>`;
    const changed = f.updated && f.updated - f.created > 60000 ? ` · Zuletzt geändert: ${esc(stamp(f.updated))}` : "";
    return `
      <a class="back" href="#/farms">← Alle Farms</a>
      <div class="farm-layout detail">
        <div class="farm-title area-title">
          <div class="tt">
            <h1>${esc(f.title)}</h1>
            <p class="farm-meta">${dimPill(f.dimension)}<span>Eingetragen am ${esc(stamp(f.created))}${changed}</span></p>
          </div>
          <a class="btn" href="#/farm/${f.id}/edit">${ICON.edit}<span>Bearbeiten</span></a>
        </div>
        <section class="card gallery area-gallery" id="gallery">${galleryHtml(f)}</section>
        <aside class="card farm-panel area-side">
          <div class="panel-sec"><h3>Output</h3>${yields}</div>
          <div class="panel-sec"><h3>Koordinaten ${dimPill(f.dimension)}</h3>${coords}</div>
          <div class="panel-sec"><h3>Gebaut von</h3>${people}</div>
        </aside>
        <section class="card farm-text area-text">
          <h2>Anleitung</h2>
          ${f.description ? `<div class="prose">${richText(f.description)}</div>`
            : `<p class="empty">Noch keine Anleitung. <a href="#/farm/${f.id}/edit">Jetzt ergänzen</a></p>`}
        </section>
      </div>`;
  }

  function galleryHtml(f) {
    if (!f.images.length) {
      return `<div class="stage empty-stage">
          ${itemIcon(f.outputs[0]?.item, "icon-big") || farmIcon("icon-big")}
          <p>Noch keine Bilder.</p>
          <a class="btn ghost small" href="#/farm/${f.id}/edit">${ICON.plus}<span>Bilder hinzufügen</span></a>
        </div>`;
    }
    const i = Math.min(st.gallery, f.images.length - 1);
    const img = f.images[i];
    const many = f.images.length > 1;
    return `
      <div class="stage" data-action="zoom" style="--ratio:${img.width && img.height ? img.width / img.height : 16 / 9}">
        <img data-img="${img.id}" data-size="full" draggable="false" alt="Bild ${i + 1} von ${f.images.length}: ${esc(f.title)}">
        <span class="counter">${i + 1} / ${f.images.length}</span>
        <button type="button" class="round zoom" data-action="zoom" aria-label="Bild groß anzeigen" title="Groß anzeigen">${ICON.expand}</button>
        ${many ? `<button type="button" class="round prev" data-action="prev" aria-label="Vorheriges Bild">${ICON.left}</button>
                  <button type="button" class="round next" data-action="next" aria-label="Nächstes Bild">${ICON.right}</button>` : ""}
      </div>
      ${many ? `<div class="strip">${f.images.map((m, k) => `<button type="button" class="${k === i ? "active" : ""}" data-action="show" data-index="${k}" aria-label="Bild ${k + 1}">
          <img data-img="${m.id}" data-size="thumb" alt=""></button>`).join("")}</div>` : ""}`;
  }

  function showImage(f, index) {
    if (!f || !f.images.length) return;
    st.gallery = (index + f.images.length) % f.images.length;
    const el = document.getElementById("gallery");
    if (el) el.innerHTML = galleryHtml(f);
    loadThumbs(f.images.map(m => m.id));
    paint();
    loadFull(f.images[st.gallery].id);
    if (st.lightbox) drawLightbox(f);
  }

  // Big picture over the whole page. Esc or the X closes it, arrows and swiping change the picture.
  function openLightbox(f) {
    if (!f.images.length) return;
    closeLightbox();
    const el = document.createElement("div");
    el.className = "lightbox";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", f.title);
    document.body.appendChild(el);
    document.body.classList.add("no-scroll");
    st.lightbox = { el, farm: f.id, opener: document.activeElement };
    drawLightbox(f);
    el.querySelector(".lb-close").focus();
  }

  function drawLightbox(f) {
    const lb = st.lightbox;
    if (!lb) return;
    const img = f.images[st.gallery];
    const many = f.images.length > 1;
    lb.el.innerHTML = `
      <img data-img="${img.id}" data-size="full" alt="Bild ${st.gallery + 1} von ${f.images.length}">
      <div class="lb-bar"><span>${esc(f.title)}</span><span>${st.gallery + 1} / ${f.images.length}</span></div>
      <button type="button" class="round lb-close" data-lb="close" aria-label="Schließen">${ICON.close}</button>
      ${many ? `<button type="button" class="round prev" data-lb="prev" aria-label="Vorheriges Bild">${ICON.left}</button>
                <button type="button" class="round next" data-lb="next" aria-label="Nächstes Bild">${ICON.right}</button>` : ""}`;
    paint();
    loadFull(img.id);
  }

  function closeLightbox() {
    if (!st.lightbox) return;
    const opener = st.lightbox.opener;
    st.lightbox.el.remove();
    st.lightbox = null;
    document.body.classList.remove("no-scroll");
    if (opener && document.contains(opener)) opener.focus();
  }

  // ---------------------------------------------------------------- add / change (#/farms/new, #/farm/12/edit)

  let imageKey = 0;

  function startEditor(f) {
    st.editor = {
      hash: location.hash,
      id: f ? f.id : null,
      expected: f ? f.updated : null,
      title: f ? f.title : "",
      description: f ? f.description : "",
      preview: false,
      dimension: f ? f.dimension : "overworld",
      x: f && f.x !== null ? String(f.x) : "",
      y: f && f.y !== null ? String(f.y) : "",
      z: f && f.z !== null ? String(f.z) : "",
      outputs: f && f.outputs.length
        ? f.outputs.map(o => ({ amount: amount(o.amount).replace(/\./g, ""), item: o.item, per: o.per }))
        : [{ amount: "", item: "", per: "hour" }],
      builders: f ? f.builders.filter(u => state.players.some(p => p.uuid === u)) : [],
      images: f ? f.images.map(m => ({ key: ++imageKey, id: m.id, width: m.width, height: m.height })) : [],
      dirty: false,
      saving: false,
      progress: 0,
      errors: {},
      message: "",
      confirmDelete: false,
    };
  }

  function editorPage() {
    const ed = st.editor;
    const back = ed.id ? `#/farm/${ed.id}` : "#/farms";
    return `
      <a class="back" href="${back}">← ${ed.id ? "Zurück zur Farm" : "Alle Farms"}</a>
      <form class="farm-layout editor" id="farm-form" novalidate autocomplete="off">
        <div class="farm-title area-title">
          <div class="tt">
            <h1>${ed.id ? "Farm bearbeiten" : "Neue Farm"}</h1>
            <p class="farm-meta"><span>Nur der Titel muss sein, alles andere kannst du auch später ergänzen.</span></p>
          </div>
        </div>
        <section class="card area-name">
          <label class="f-label" for="f-title">Titel</label>
          <input class="input big" id="f-title" data-field="title" maxlength="60" value="${esc(ed.title)}" placeholder="z. B. Eisenfarm beim Dorf" required>
          <div class="f-error" data-error="title"></div>
        </section>
        <section class="card area-gallery f-pictures" id="f-drop">
          <h2><span>Bilder</span><span class="hint" id="f-img-count"></span></h2>
          <div class="f-images" id="f-images"></div>
          <p class="f-help">Am besten Screenshots aus dem Spiel (F2). Das erste Bild ist das Titelbild auf der Übersicht.
            Bilder werden vor dem Hochladen automatisch verkleinert.</p>
          <div class="f-error" data-error="images"></div>
          <input type="file" id="f-file" accept="image/*" multiple hidden>
        </section>
        <aside class="card farm-panel area-side">
          <div class="panel-sec">
            <h3>Output</h3>
            <p class="f-help top">Was die Farm ungefähr bringt, z. B. 64 Smaragde pro Minute.</p>
            <div id="f-outputs" class="f-outputs"></div>
            <button type="button" class="btn-link" data-action="add-output">${ICON.plus}<span>Weiteres Item</span></button>
            <div class="f-error" data-error="outputs"></div>
          </div>
          <div class="panel-sec">
            <h3>Koordinaten</h3>
            <div class="seg" role="radiogroup" aria-label="Dimension">${Object.entries(DIMENSIONS).map(([key, d]) =>
              `<button type="button" role="radio" aria-checked="${ed.dimension === key}" class="${ed.dimension === key ? "active" : ""}" data-action="dimension" data-dimension="${key}">
                <img src="${d.icon}" alt="" width="16" height="16">${d.name}</button>`).join("")}</div>
            <div class="f-xyz">${["x", "y", "z"].map(k => `<label><span>${k.toUpperCase()}</span>
              <input class="input" data-field="${k}" inputmode="numeric" value="${esc(ed[k])}" aria-label="${k.toUpperCase()}-Koordinate"></label>`).join("")}</div>
            <p class="f-help">Tipp: Im Spiel <b>F3 + C</b> drücken und hier mit Strg+V einfügen, dann wird alles ausgefüllt.</p>
            <div class="f-error" data-error="coords"></div>
          </div>
          <div class="panel-sec">
            <h3>Gebaut von</h3>
            <div class="combo picker" id="f-builders">
              <div class="chips" data-action="focus-picker"><span id="f-chips" class="chip-list"></span>
                <input class="chip-input" data-combo="player" placeholder="Spieler suchen …" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-label="Spieler suchen"></div>
              <ul class="menu" role="listbox" hidden></ul>
            </div>
            <p class="f-help">Nur Spieler, die schon auf dem Server gespielt haben.</p>
          </div>
        </aside>
        <section class="card area-text">
          <label class="f-label" for="f-text">Anleitung</label>
          <div class="md-box">
            <div id="f-mdbar">${mdToolbar(ed.preview)}</div>
            <textarea class="input" id="f-text" data-field="description" maxlength="5000" rows="7"${ed.preview ? " hidden" : ""}
              placeholder="Wie benutzt man die Farm? Wo stellt man sich hin, wie weit weg muss man sein, wo kommen die Items raus, was muss man beachten?">${esc(ed.description)}</textarea>
            <div class="prose md-preview" id="f-preview"${ed.preview ? "" : " hidden"}></div>
          </div>
          <div class="f-foot"><span class="f-help">Mit den Knöpfen oben formatieren. Links zu Videos werden anklickbar.</span><span class="f-count" id="f-count"></span></div>
          <div class="f-error" data-error="description"></div>
        </section>
        <div class="f-actions area-actions" id="f-actions"></div>
      </form>`;
  }

  function drawEditor() {
    drawImages();
    drawOutputs();
    drawBuilders();
    drawActions();
    drawErrors();
    const count = document.getElementById("f-count");
    if (count) count.textContent = `${st.editor.description.length} / 5000`;
    const text = document.getElementById("f-text");
    if (text) grow(text);
  }

  function grow(textarea) {
    textarea.style.height = "auto";
    textarea.style.height = Math.max(textarea.scrollHeight + 2, 160) + "px";
  }

  function drawImages() {
    const ed = st.editor;
    const box = document.getElementById("f-images");
    if (!box) return;
    const tiles = ed.images.map((m, i) => {
      const src = m.thumbUrl || st.thumbs.get(m.id);
      return `
        <div class="f-img${m.busy ? " busy" : ""}">
          ${m.busy ? `<span class="spinner" aria-hidden="true"></span><small>Wird verkleinert …</small>`
            : src ? `<img src="${src}" alt="Bild ${i + 1}">` : `<img data-img="${m.id}" data-size="thumb" alt="Bild ${i + 1}">`}
          ${i === 0 && !m.busy ? `<span class="badge">Titelbild</span>` : ""}
          ${m.bytes ? `<span class="size">${kb(m.bytes)}</span>` : ""}
          <span class="tools">
            ${i > 0 && !m.busy ? `<button type="button" data-action="img-left" data-index="${i}" aria-label="Nach vorne" title="Nach vorne">${ICON.left}</button>` : ""}
            ${i < ed.images.length - 1 && !m.busy ? `<button type="button" data-action="img-right" data-index="${i}" aria-label="Nach hinten" title="Nach hinten">${ICON.right}</button>` : ""}
            <button type="button" data-action="img-remove" data-index="${i}" aria-label="Bild entfernen" title="Entfernen">${ICON.close}</button>
          </span>
        </div>`;
    }).join("");
    const add = ed.images.length < MAX_IMAGES ? `
      <button type="button" class="f-add" data-action="pick-image">
        <span class="plus">${ICON.plus}</span>
        <b>Bild hinzufügen</b>
        <small>oder hierher ziehen oder mit Strg+V einfügen</small>
      </button>` : "";
    box.innerHTML = tiles + add;
    box.classList.toggle("empty", !ed.images.length);
    document.getElementById("f-img-count").textContent = `${ed.images.length} / ${MAX_IMAGES}`;
    loadThumbs(ed.images.filter(m => m.id && !m.thumbUrl).map(m => m.id));
    paint();
  }

  function drawOutputs() {
    const box = document.getElementById("f-outputs");
    if (!box) return;
    box.innerHTML = st.editor.outputs.map((o, i) => `
      <div class="f-out" data-row="${i}">
        <input class="input amount" data-field="amount" inputmode="decimal" value="${esc(o.amount)}" placeholder="Menge" aria-label="Menge">
        <div class="combo item-combo">
          <span class="combo-icon">${itemIcon(o.item) || farmIcon("icon faded")}</span>
          <input class="input" data-field="item" data-combo="item" value="${esc(o.item)}" maxlength="40" placeholder="Item" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-label="Item">
          <ul class="menu" role="listbox" hidden></ul>
        </div>
        <select class="input per" data-field="per" aria-label="Zeitraum">${Object.entries(PER).map(([k, [, label]]) =>
          `<option value="${k}"${o.per === k ? " selected" : ""}>${label}</option>`).join("")}</select>
        <button type="button" class="f-x" data-action="remove-output" data-row="${i}" aria-label="Item entfernen" title="Entfernen">${ICON.close}</button>
      </div>`).join("");
  }

  function drawBuilders() {
    const box = document.getElementById("f-chips");
    if (!box) return;
    const players = playerMap();
    box.innerHTML = st.editor.builders.map(u => players.get(u)).filter(Boolean).map(p => `
      <span class="chip">${head(p.uuid, "head", 64, p.name)}${esc(p.name)}
        <button type="button" data-action="unbuild" data-uuid="${esc(p.uuid)}" aria-label="${esc(p.name)} entfernen">${ICON.close}</button></span>`).join("");
    const input = document.querySelector("#f-builders .chip-input");
    if (input) input.placeholder = st.editor.builders.length ? "Noch jemand …" : "Spieler suchen …";
  }

  function drawActions() {
    const ed = st.editor;
    const box = document.getElementById("f-actions");
    if (!box) return;
    const busy = ed.images.some(m => m.busy);
    const label = ed.saving
      ? (ed.progress > 0 && ed.progress < 1 ? `Lädt hoch … ${Math.round(ed.progress * 100)} %` : "Speichert …")
      : ed.id ? "Änderungen speichern" : "Farm speichern";
    const del = !ed.id ? "" : ed.confirmDelete
      ? `<span class="f-confirm">Wirklich löschen? Das geht nicht rückgängig.
           <button type="button" class="btn danger small" data-action="delete-yes">Ja, löschen</button>
           <button type="button" class="btn ghost small" data-action="delete-no">Nein</button></span>`
      : `<button type="button" class="btn-link danger" data-action="delete">${ICON.trash}<span>Farm löschen</span></button>`;
    box.innerHTML = `
      <div class="f-left">${del}</div>
      <div class="f-right">
        ${ed.message ? `<span class="f-message" role="alert">${esc(ed.message)}</span>` : busy ? `<span class="f-message soft">Bilder werden noch verkleinert …</span>` : ""}
        <a class="btn ghost" href="${ed.id ? `#/farm/${ed.id}` : "#/farms"}">Abbrechen</a>
        <button type="button" class="btn primary" data-action="save"${ed.saving ? " disabled" : ""}>${label}</button>
      </div>`;
  }

  function drawErrors() {
    document.querySelectorAll("#farm-form [data-error]").forEach(el => {
      const text = st.editor.errors[el.dataset.error] || "";
      el.textContent = text;
      el.closest(".card, .panel-sec")?.classList.toggle("has-error", !!text);
    });
  }

  function markDirty() {
    const ed = st.editor;
    ed.dirty = true;
    if (ed.message || ed.confirmDelete) {
      ed.message = "";
      ed.confirmDelete = false;
      drawActions();
    }
  }

  // ---- pictures: read, make small, encode

  async function decode(file) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { /* try <img> */ }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  function toBlob(canvas, type, quality) {
    return new Promise(resolve => canvas.toBlob(resolve, type, quality));
  }

  /** Makes the picture at most `side` pixels big and small enough in bytes. WebP, or JPEG where WebP can't be made (Safari). */
  async function encode(source, { side, budget, qualities }) {
    const w0 = source.width || source.naturalWidth;
    const h0 = source.height || source.naturalHeight;
    let max = Math.min(side, Math.max(w0, h0));
    for (let attempt = 0; attempt < 6; attempt++) {
      const scale = max / Math.max(w0, h0);
      const w = Math.max(1, Math.round(w0 * scale));
      const h = Math.max(1, Math.round(h0 * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";  // transparent parts become white, not black
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source, 0, 0, w, h);
      for (const q of qualities) {
        let blob = await toBlob(canvas, "image/webp", q);
        if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", q);
        if (blob && blob.size <= budget) return { blob, width: w, height: h };
      }
      max = Math.round(max * 0.8);
    }
    throw new Error("could not make the picture small enough");
  }

  function base64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  async function addFiles(files) {
    const ed = st.editor;
    if (!ed) return;
    const pictures = [...files].filter(f => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i.test(f.name));
    if (!pictures.length) {
      ed.errors.images = "Das ist kein Bild. Nimm PNG, JPG oder WebP, am besten einen Screenshot.";
      drawErrors();
      return;
    }
    const free = MAX_IMAGES - ed.images.length;
    ed.errors.images = pictures.length > free
      ? (free ? `Pro Farm gehen höchstens ${MAX_IMAGES} Bilder, ${pictures.length - free} ${pictures.length - free === 1 ? "wurde" : "wurden"} weggelassen.` : `Pro Farm gehen höchstens ${MAX_IMAGES} Bilder. Entferne zuerst eins.`)
      : "";
    const jobs = pictures.slice(0, Math.max(0, free)).map(file => {
      const entry = { key: ++imageKey, busy: true };
      ed.images.push(entry);
      return { file, entry };
    });
    if (jobs.length) markDirty();
    drawImages();
    drawErrors();
    drawActions();
    for (const { file, entry } of jobs) {
      try {
        const source = await decode(file);
        const big = await encode(source, PICTURE);
        const small = await encode(source, THUMB);
        if (source.close) source.close();
        Object.assign(entry, {
          busy: false,
          data: await base64(big.blob),
          thumb: await base64(small.blob),
          width: big.width,
          height: big.height,
          bytes: big.blob.size,
          url: URL.createObjectURL(big.blob),
          thumbUrl: URL.createObjectURL(small.blob),
        });
      } catch (e) {
        console.warn("Could not read the picture:", e);
        const i = ed.images.indexOf(entry);
        if (i >= 0) ed.images.splice(i, 1);
        ed.errors.images = `„${file.name}“ konnte nicht gelesen werden. Nimm am besten einen Screenshot (PNG oder JPG).`;
      }
      if (st.editor === ed) { drawImages(); drawErrors(); drawActions(); }
    }
  }

  // ---- coordinates from F3 + C ("/execute in minecraft:the_nether run tp @s 123.50 64.00 -456.70 0.0 0.0")

  function parseCoords(text) {
    const t = String(text || "");
    const dim = /the_nether/.test(t) ? "nether" : /the_end/.test(t) ? "end" : /overworld/.test(t) ? "overworld" : null;
    const after = t.includes("@s") ? t.slice(t.indexOf("@s") + 2) : t;
    const nums = after.match(/-?\d+(?:[.,]\d+)?/g);
    if (!nums || nums.length < 3) return null;
    const [x, y, z] = nums.slice(0, 3).map(n => String(Math.floor(Number(n.replace(",", ".")))));
    return { x, y, z, dimension: dim };
  }

  /** "1.200" = 1200, "1,5" = 1.5, "64" = 64. */
  function parseAmount(text) {
    let t = String(text || "").replace(/\s/g, "");
    if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
    const n = Number(t);
    return t && Number.isFinite(n) ? n : NaN;
  }

  function validate() {
    const ed = st.editor;
    const errors = {};
    const title = ed.title.trim();
    if (title.length < 3) errors.title = "Gib der Farm einen Titel (mindestens 3 Zeichen).";
    const xyz = ["x", "y", "z"].map(k => ed[k].trim());
    const filled = xyz.filter(Boolean).length;
    if (filled && filled < 3) errors.coords = "Gib alle drei Koordinaten an (X, Y und Z) oder lass sie leer.";
    else if (filled && xyz.some(v => !/^-?\d+$/.test(v))) errors.coords = "Koordinaten sind ganze Zahlen, z. B. -120.";
    else if (filled && (Math.abs(xyz[0]) > 30000000 || Math.abs(xyz[2]) > 30000000 || xyz[1] < -64 || xyz[1] > 320)) {
      errors.coords = "Diese Koordinaten gibt es in Minecraft nicht (Y geht von -64 bis 320).";
    }
    for (const o of ed.outputs) {
      if (!o.amount.trim() && !o.item.trim()) continue;
      const n = parseAmount(o.amount);
      if (!o.item.trim()) errors.outputs = "Bei einer Menge fehlt noch das Item.";
      else if (!(n > 0) || n > 10000000) errors.outputs = `Bei „${o.item.trim()}“ fehlt eine Menge (eine Zahl über 0).`;
    }
    if (ed.images.some(m => m.busy)) errors.images = "Warte kurz, die Bilder werden noch verkleinert.";
    return errors;
  }

  async function save() {
    const ed = st.editor;
    if (!ed || ed.saving) return;
    ed.errors = validate();
    ed.message = "";
    drawErrors();
    if (Object.keys(ed.errors).length) {
      ed.message = "Bitte prüfe die rot markierten Felder.";
      drawActions();
      document.querySelector("#farm-form .has-error")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const coords = ["x", "y", "z"].map(k => ed[k].trim());
    const farm = {
      title: ed.title.trim(),
      description: ed.description.trim(),
      dimension: ed.dimension,
      x: coords[0] ? Number(coords[0]) : null,
      y: coords[1] ? Number(coords[1]) : null,
      z: coords[2] ? Number(coords[2]) : null,
      outputs: ed.outputs.filter(o => o.amount.trim() || o.item.trim())
        .map(o => ({ amount: parseAmount(o.amount), item: o.item.trim(), per: o.per })),
      builders: ed.builders,
      images: ed.images.map(m => (m.id ? { id: m.id } : { data: m.data, thumb: m.thumb, width: m.width, height: m.height })),
    };
    if (ed.id) {
      farm.id = ed.id;
      farm.expected_updated_at = ed.expected;
    }
    ed.saving = true;
    ed.progress = 0;
    drawActions();
    try {
      const result = await rpc("save_farm", { farm }, p => { ed.progress = p; drawActions(); });
      // The new pictures are already here, no need to download them again.
      (result.images || []).forEach((id, i) => {
        const m = ed.images[i];
        if (m && !m.id && m.url) { st.full.set(id, m.url); st.thumbs.set(id, m.thumbUrl); }
      });
      ed.dirty = false;
      st.gallery = 0;
      await refresh();
      st.editor = null;
      toast(ed.id ? "Änderungen gespeichert" : "Farm gespeichert");
      location.hash = `#/farm/${result.id}`;
    } catch (e) {
      console.warn("Could not save the farm:", e);
      ed.saving = false;
      ed.message = e.userMessage
        || (e.network ? "Keine Verbindung. Versuche es gleich nochmal."
          : e.missing ? "Die Tabellen für die Farms fehlen noch (supabase/schema.sql ausführen)."
            : e.status === 413 ? "Die Bilder sind zu groß zum Hochladen."
              : "Speichern hat nicht geklappt. Versuche es gleich nochmal.");
      drawActions();
    }
  }

  async function removeFarm() {
    const ed = st.editor;
    if (!ed || !ed.id || ed.saving) return;
    ed.saving = true;
    drawActions();
    try {
      await rpc("delete_farm", { farm_id: ed.id });
      ed.dirty = false;
      st.editor = null;
      await refresh();
      toast("Farm gelöscht");
      location.hash = "#/farms";
    } catch (e) {
      ed.saving = false;
      ed.confirmDelete = false;
      ed.message = e.userMessage || "Löschen hat nicht geklappt. Versuche es gleich nochmal.";
      drawActions();
    }
  }

  // ---- drop-down lists (items for Ertrag, players for Gebaut von)

  let menu = null;  // { input, list, options, active }

  function options(input) {
    const q = input.value.trim().toLowerCase();
    if (input.dataset.combo === "player") {
      const words = q.split(/\s+/).filter(Boolean);
      return state.players
        .filter(p => !st.editor.builders.includes(p.uuid))
        .filter(p => words.every(w => (p.name + " " + (p.clan ? p.clan.tag + " " + p.clan.name : "")).toLowerCase().includes(w)))
        .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
        .map(p => ({ value: p.uuid, html: `${head(p.uuid, "head", 64, p.name)}${clanTag(p.clan)}<span class="opt-name">${esc(p.name)}</span>` }));
    }
    const hits = q ? ITEMS.filter(i => i.find.includes(q)) : ITEMS.slice(0, 12);
    // Exact name first, then names that start with the text.
    hits.sort((a, b) => (b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q)));
    if (hits.length === 1 && hits[0].name.toLowerCase() === q) return [];
    return hits.slice(0, 8).map(i => ({ value: i.name, html: `<img class="icon" src="textures/items/${i.file}.png" width="16" height="16" alt=""><span class="opt-name">${esc(i.name)}</span>` }));
  }

  function openMenu(input) {
    const list = input.closest(".combo").querySelector(".menu");
    const opts = options(input);
    if (menu && menu.input !== input) closeMenu();
    menu = { input, list, options: opts, active: 0 };
    if (!opts.length && input.dataset.combo !== "player") return closeMenu();
    list.innerHTML = opts.length
      ? opts.map((o, i) => `<li role="option" data-option="${i}" class="${i === 0 ? "active" : ""}" aria-selected="${i === 0}">${o.html}</li>`).join("")
      : `<li class="none">${state.players.length ? "Kein Spieler gefunden." : "Es hat noch niemand gespielt."}</li>`;
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }

  function moveMenu(step) {
    if (!menu || !menu.options.length) return;
    menu.active = (menu.active + step + menu.options.length) % menu.options.length;
    menu.list.querySelectorAll("li[data-option]").forEach((li, i) => {
      li.classList.toggle("active", i === menu.active);
      li.setAttribute("aria-selected", String(i === menu.active));
      if (i === menu.active) li.scrollIntoView({ block: "nearest" });
    });
  }

  function closeMenu() {
    if (!menu) return;
    menu.list.hidden = true;
    menu.list.innerHTML = "";
    menu.input.setAttribute("aria-expanded", "false");
    menu = null;
  }

  function pick(index) {
    if (!menu || !menu.options[index]) return;
    const { input } = menu;
    const value = menu.options[index].value;
    const ed = st.editor;
    if (input.dataset.combo === "player") {
      ed.builders.push(value);
      input.value = "";
      markDirty();
      drawBuilders();
      openMenu(input);
    } else {
      const row = Number(input.closest(".f-out").dataset.row);
      ed.outputs[row].item = value;
      input.value = value;
      input.closest(".combo").querySelector(".combo-icon").innerHTML = itemIcon(value) || farmIcon("icon faded");
      markDirty();
      closeMenu();
      const amountInput = input.closest(".f-out").querySelector("[data-field=amount]");
      if (!amountInput.value.trim()) amountInput.focus();
    }
  }

  // ---------------------------------------------------------------- drawing the right page

  /**
   * Called by app.js for #/farms, #/farms/new, #/farm/12 and #/farm/12/edit. navigated = the page was
   * opened (not only the 60-second refresh). The form is never drawn again while someone types in it.
   */
  function render(app, { page, id, sub }, navigated) {
    const hash = location.hash;
    const fresh = navigated || st.shown !== hash;
    const isNew = page === "farms" && id === "new";
    const isEdit = page === "farm" && sub === "edit";
    if (!state.data.configured) {
      app.innerHTML = notices();
      st.shown = hash;
      return;
    }
    if (isNew || isEdit) {
      if (!fresh && st.editor) return;
      if (st.editor && st.editor.hash !== hash) st.editor = null;
      if (isEdit && st.farms === null) {
        st.shown = hash;
        app.innerHTML = `<section class="card loading">Lädt...</section>`;
        refresh().then(() => { if (location.hash === hash) render(app, { page, id, sub }, true); });
        return;
      }
      const f = isEdit ? find(id) : null;
      if (isEdit && !f) {
        app.innerHTML = notFound();
        st.shown = hash;
        return;
      }
      if (!st.editor) startEditor(f);
      st.shown = hash;
      app.innerHTML = editorPage();
      drawEditor();
      if (isNew && navigated) document.getElementById("f-title")?.focus({ preventScroll: true });
      return;
    }
    if (st.editor && st.editor.hash !== hash) st.editor = null;
    if (fresh) {
      if (page === "farm" && st.shown.split("/")[2] !== String(id)) st.gallery = 0;
      st.shown = hash;
      draw(app, page, id);
    }
    refresh().then(changed => {
      if (changed && location.hash === hash && !st.editor) draw(app, page, id, true);
    });
  }

  function notFound() {
    return `<a class="back" href="#/farms">← Alle Farms</a><section class="card"><h2>Farm nicht gefunden</h2>
      <p class="empty">Vielleicht wurde sie gelöscht.</p></section>`;
  }

  function draw(app, page, id, update = false) {
    if (page === "farms") {
      const grid = document.getElementById("farm-grid");
      // On a refresh only the cards are drawn again, so typing in the search box isn't interrupted.
      if (update && grid && Boolean(document.getElementById("farm-search")) === (st.farms || []).length > 3) {
        grid.innerHTML = gridHtml();
      } else {
        app.innerHTML = notices() + listPage();
      }
      loadThumbs((st.farms || []).filter(f => f.images.length).map(f => f.images[0].id));
      paint();
      return;
    }
    const f = find(id);
    if (!f) {
      app.innerHTML = st.farms === null
        ? (st.missing || st.failed ? notices() + listPage() : `<section class="card loading">Lädt...</section>`)
        : notFound();
      return;
    }
    if (st.gallery >= f.images.length) st.gallery = 0;
    app.innerHTML = detailPage(f);
    loadThumbs(f.images.map(m => m.id));
    paint();
    if (f.images.length) {
      loadFull(f.images[st.gallery].id);
      // the others are read after the first one, so switching is fast
      f.images.forEach(m => loadFull(m.id));
    }
    if (st.lightbox) drawLightbox(f);
  }

  /** app.js asks before leaving a page. Answers false to stay on the form with unsaved changes. */
  function allowLeave() {
    const ed = st.editor;
    if (!ed || !ed.dirty || ed.saving || location.hash === ed.hash) return true;
    if (window.confirm("Du hast Änderungen an der Farm, die noch nicht gespeichert sind. Wirklich verlassen?")) {
      st.editor = null;
      return true;
    }
    history.replaceState(null, "", ed.hash);
    return false;
  }

  // ---------------------------------------------------------------- events

  const app = document.getElementById("app");
  const current = () => find(route().id);
  const onEditor = () => !!st.editor && !!document.getElementById("farm-form");

  app.addEventListener("click", e => {
    const el = e.target.closest("[data-action]");
    if (!el || !app.contains(el)) return;
    const action = el.dataset.action;
    const ed = st.editor;
    switch (action) {
      case "zoom": { e.preventDefault(); const f = current(); if (f) openLightbox(f); return; }
      case "prev": e.stopPropagation(); return showImage(current(), st.gallery - 1);
      case "next": e.stopPropagation(); return showImage(current(), st.gallery + 1);
      case "show": return showImage(current(), Number(el.dataset.index));
      case "copy": {
        const text = el.dataset.copy;
        const done = () => {
          const label = el.querySelector("span");
          label.textContent = "Kopiert!";
          el.classList.add("done");
          setTimeout(() => { label.textContent = "Koordinaten kopieren"; el.classList.remove("done"); }, 1800);
        };
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, () => window.prompt("Koordinaten:", text));
        else window.prompt("Koordinaten:", text);
        return;
      }
    }
    if (!ed) return;
    switch (action) {
      case "pick-image": document.getElementById("f-file").click(); break;
      case "img-left":
      case "img-right": {
        const i = Number(el.dataset.index);
        const j = action === "img-left" ? i - 1 : i + 1;
        [ed.images[i], ed.images[j]] = [ed.images[j], ed.images[i]];
        markDirty();
        drawImages();
        break;
      }
      case "img-remove": ed.images.splice(Number(el.dataset.index), 1); ed.errors.images = ""; markDirty(); drawImages(); drawErrors(); drawActions(); break;
      case "add-output": {
        if (ed.outputs.length >= 10) { ed.errors.outputs = "Höchstens 10 Items."; drawErrors(); break; }
        ed.outputs.push({ amount: "", item: "", per: ed.outputs[ed.outputs.length - 1]?.per || "hour" });
        drawOutputs();
        document.querySelector(`.f-out[data-row="${ed.outputs.length - 1}"] [data-field=amount]`)?.focus();
        break;
      }
      case "remove-output": {
        ed.outputs.splice(Number(el.dataset.row), 1);
        if (!ed.outputs.length) ed.outputs.push({ amount: "", item: "", per: "hour" });
        markDirty();
        drawOutputs();
        break;
      }
      case "dimension":
        ed.dimension = el.dataset.dimension;
        el.parentElement.querySelectorAll("button").forEach(b => {
          b.classList.toggle("active", b === el);
          b.setAttribute("aria-checked", String(b === el));
        });
        markDirty();
        break;
      case "unbuild": ed.builders = ed.builders.filter(u => u !== el.dataset.uuid); markDirty(); drawBuilders(); break;
      case "focus-picker": if (e.target === el || e.target.id === "f-chips") el.querySelector("input").focus(); break;
      case "md": {
        const ta = document.getElementById("f-text");
        if (ta && !ed.preview) applyTool(ta, el.dataset.tool);
        break;
      }
      case "md-mode": {
        ed.preview = el.dataset.mode === "preview";
        drawPreview();
        if (!ed.preview) document.getElementById("f-text")?.focus();
        break;
      }
      case "save": save(); break;
      case "delete": ed.confirmDelete = true; drawActions(); break;
      case "delete-no": ed.confirmDelete = false; drawActions(); break;
      case "delete-yes": removeFarm(); break;
    }
  });

  app.addEventListener("input", e => {
    const t = e.target;
    if (t.id === "farm-search") {
      st.query = t.value;
      document.getElementById("farm-grid").innerHTML = gridHtml();
      paint();
      return;
    }
    const ed = st.editor;
    if (!ed) return;
    if (t.dataset.combo === "player") { openMenu(t); return; }
    if (!t.dataset.field) return;
    const row = t.closest(".f-out");
    if (row) {
      ed.outputs[Number(row.dataset.row)][t.dataset.field] = t.value;
      if (t.dataset.field === "item") t.closest(".combo").querySelector(".combo-icon").innerHTML = itemIcon(t.value) || farmIcon("icon faded");
    } else {
      ed[t.dataset.field] = t.value;
    }
    if (t.dataset.field === "description") {
      document.getElementById("f-count").textContent = `${t.value.length} / 5000`;
      grow(t);
    }
    if (ed.errors[errorOf(t.dataset.field)]) { ed.errors[errorOf(t.dataset.field)] = ""; drawErrors(); }
    markDirty();
    if (t.dataset.combo) openMenu(t);
  });

  const errorOf = field => ({ x: "coords", y: "coords", z: "coords", amount: "outputs", item: "outputs", per: "outputs" }[field] || field);

  app.addEventListener("change", e => {
    const t = e.target;
    if (t.id === "f-file") {
      addFiles(t.files);
      t.value = "";
      return;
    }
    if (st.editor && t.dataset.field === "per") {
      st.editor.outputs[Number(t.closest(".f-out").dataset.row)].per = t.value;
      markDirty();
    }
  });

  app.addEventListener("focusin", e => {
    if (e.target.dataset && e.target.dataset.combo && st.editor) openMenu(e.target);
  });
  app.addEventListener("focusout", e => {
    if (menu && e.target === menu.input) setTimeout(() => { if (menu && document.activeElement !== menu.input) closeMenu(); }, 120);
  });
  app.addEventListener("mousedown", e => {
    const li = e.target.closest(".menu li[data-option]");
    if (li) { e.preventDefault(); pick(Number(li.dataset.option)); }
  });

  app.addEventListener("keydown", e => {
    const t = e.target;
    if (t.dataset && t.dataset.combo) {
      if (e.key === "ArrowDown") { e.preventDefault(); if (!menu) openMenu(t); else moveMenu(1); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); moveMenu(-1); return; }
      if (e.key === "Enter") {
        e.preventDefault();
        if (menu && menu.options.length) pick(menu.active);
        return;
      }
      if (e.key === "Escape" && menu) { e.preventDefault(); closeMenu(); return; }
      if (e.key === "Backspace" && t.dataset.combo === "player" && !t.value && st.editor.builders.length) {
        st.editor.builders.pop();
        markDirty();
        drawBuilders();
        openMenu(t);
        return;
      }
    }
    // Strg+B / I / U in the farm text
    if (t.id === "f-text" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && WRAP[e.key.toLowerCase()]) {
      e.preventDefault();
      applyTool(t, e.key.toLowerCase());
      return;
    }
    // Enter on a list line: the next line gets "- " or the next number. Enter on an empty list line ends the list.
    if (t.id === "f-text" && e.key === "Enter" && !e.shiftKey && !e.isComposing && t.selectionStart === t.selectionEnd) {
      const v = t.value;
      const pos = t.selectionStart;
      const start = v.lastIndexOf("\n", pos - 1) + 1;
      const line = v.slice(start, pos);
      const m = line.match(/^(\s*)([-*•]|\d{1,3}[.)])\s+(.*)$/);
      if (m) {
        e.preventDefault();
        if (!m[3].trim()) return typeInto(t, start, pos, "", start, start);
        const next = /\d/.test(m[2]) ? `${parseInt(m[2], 10) + 1}${m[2].slice(-1)}` : m[2];
        const add = `\n${m[1]}${next} `;
        return typeInto(t, pos, pos, add, pos + add.length, pos + add.length);
      }
    }
    // Enter in a text field must not send the form.
    if (e.key === "Enter" && t.tagName === "INPUT" && t.closest("#farm-form")) e.preventDefault();
  });

  document.addEventListener("keydown", e => {
    if (st.lightbox) {
      const f = find(st.lightbox.farm);
      if (e.key === "Escape") closeLightbox();
      else if (e.key === "ArrowLeft") showImage(f, st.gallery - 1);
      else if (e.key === "ArrowRight") showImage(f, st.gallery + 1);
      else if (e.key === "Tab") {
        // keep the keyboard inside the big picture
        const buttons = [...st.lightbox.el.querySelectorAll("button")];
        const i = buttons.indexOf(document.activeElement);
        e.preventDefault();
        buttons[(i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
      }
      return;
    }
    if (onEditor() && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      save();
      return;
    }
    const tag = (e.target.tagName || "").toLowerCase();
    if (document.getElementById("gallery") && !["input", "textarea", "select"].includes(tag)) {
      if (e.key === "ArrowLeft") showImage(current(), st.gallery - 1);
      if (e.key === "ArrowRight") showImage(current(), st.gallery + 1);
    }
  });

  // Lightbox: buttons, click next to the picture closes it, swipe left/right changes the picture.
  let swipe = null;
  document.addEventListener("click", e => {
    if (!st.lightbox || !st.lightbox.el.contains(e.target)) return;
    const f = find(st.lightbox.farm);
    const b = e.target.closest("[data-lb]");
    if (b) {
      if (b.dataset.lb === "close") closeLightbox();
      if (b.dataset.lb === "prev") showImage(f, st.gallery - 1);
      if (b.dataset.lb === "next") showImage(f, st.gallery + 1);
    } else if (e.target === st.lightbox.el && !swipe?.moved) {
      closeLightbox();
    }
  });
  document.addEventListener("pointerdown", e => {
    const stage = e.target.closest(".lightbox, .stage");
    swipe = stage ? { x: e.clientX, y: e.clientY, moved: false } : null;
  });
  document.addEventListener("pointerup", e => {
    if (!swipe) return;
    const dx = e.clientX - swipe.x;
    const dy = e.clientY - swipe.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      swipe.moved = true;
      const f = st.lightbox ? find(st.lightbox.farm) : current();
      showImage(f, st.gallery + (dx < 0 ? 1 : -1));
      // the click that follows a swipe must not open or close the big picture
      const stop = ev => { ev.stopPropagation(); ev.preventDefault(); };
      document.addEventListener("click", stop, { capture: true, once: true });
      setTimeout(() => document.removeEventListener("click", stop, { capture: true }), 300);
    }
    setTimeout(() => { swipe = null; }, 0);
  });

  // Pictures: drag & drop anywhere on the form, paste with Ctrl+V. Coordinates: paste F3 + C.
  window.addEventListener("dragover", e => {
    if (!onEditor() || !e.dataTransfer || ![...e.dataTransfer.types].includes("Files")) return;
    e.preventDefault();  // otherwise the browser opens the picture and the form is gone
    document.getElementById("f-drop")?.classList.add("dragging");
  });
  window.addEventListener("dragleave", e => {
    if (!e.relatedTarget) document.getElementById("f-drop")?.classList.remove("dragging");
  });
  window.addEventListener("drop", e => {
    if (!onEditor()) return;
    e.preventDefault();
    document.getElementById("f-drop")?.classList.remove("dragging");
    if (e.dataTransfer && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  });
  document.addEventListener("paste", e => {
    if (!onEditor() || !e.clipboardData) return;
    const files = [...e.clipboardData.files].filter(f => /^image\//.test(f.type));
    if (files.length) {
      e.preventDefault();
      addFiles(files);
      return;
    }
    const t = e.target;
    const text = e.clipboardData.getData("text");
    if (t.dataset && ["x", "y", "z"].includes(t.dataset.field)) {
      const c = parseCoords(text);
      if (!c) return;
      e.preventDefault();
      const ed = st.editor;
      Object.assign(ed, { x: c.x, y: c.y, z: c.z });
      if (c.dimension) ed.dimension = c.dimension;
      document.querySelectorAll(".f-xyz input").forEach(input => { input.value = ed[input.dataset.field]; });
      document.querySelectorAll(".seg button").forEach(b => {
        b.classList.toggle("active", b.dataset.dimension === ed.dimension);
        b.setAttribute("aria-checked", String(b.dataset.dimension === ed.dimension));
      });
      ed.errors.coords = "";
      drawErrors();
      markDirty();
    }
  });

  window.addEventListener("beforeunload", e => {
    if (st.editor && st.editor.dirty) { e.preventDefault(); e.returnValue = ""; }
  });

  return { render, allowLeave };
})();
