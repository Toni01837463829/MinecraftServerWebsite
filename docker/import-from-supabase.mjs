// Copies the data of your real Supabase project into the Docker test database, so the test website on
// http://localhost:8080 shows your real players, clans, online timeline, chat and farms.
// Supabase is only READ (with the publishable key, which can only read), never changed.
//
//   cd docker
//   docker compose run --rm import
//
// Where it reads from: the address and publishable key in the config.js of your live website
// (https://toni01837463829.github.io/MinecraftServerWebsite/config.js). To read another project instead:
//   docker compose run --rm -e SUPABASE_URL=https://abcd.supabase.co -e SUPABASE_KEY=sb_publishable_... import
//
// The Docker test data is REPLACED by the copy. Tables that don't exist in Supabase yet are left as they are.
// Only for the Docker test on your own PC.

const LIVE_SITE = process.env.SITE_URL || "https://toni01837463829.github.io/MinecraftServerWebsite/";
const LOCAL_API = (process.env.API_URL || "http://api:3000").replace(/\/+$/, "");
const LOCAL_KEY = process.env.LOCAL_SECRET_KEY || "";

// In this order, with the column that is different in every row. Pictures are big, so fewer per request.
const TABLES = [
  { name: "players", key: "uuid" },
  { name: "online_players", key: "uuid" },
  { name: "clans", key: "id" },
  { name: "clan_members", key: "uuid" },
  { name: "server_status", key: "id" },
  { name: "online_history", key: "time" },
  { name: "chat_messages", key: "id" },
  { name: "farms", key: "id" },
  { name: "farm_images", key: "id", page: 10 },
];

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const kb = bytes => `${Math.round(bytes / 1024).toLocaleString("de-DE")} KB`;

async function source() {
  let url = process.env.SUPABASE_URL || "";
  let key = process.env.SUPABASE_KEY || "";
  if (!url || !key) {
    const address = new URL("config.js", LIVE_SITE).href;
    console.log(`Reading the Supabase address from ${address}`);
    const r = await fetch(address, { cache: "no-store", signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`Could not read ${address} (${r.status}). Set SUPABASE_URL and SUPABASE_KEY instead (see the top of this file).`);
    const match = (await r.text()).match(/SITE_CONFIG\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
    if (!match) throw new Error(`${address} doesn't look like the website's config.js.`);
    const config = JSON.parse(match[1]);
    url ||= config.supabaseUrl;
    key ||= config.supabaseKey;
  }
  url = String(url).trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  key = String(key).trim();
  if (!url || !key) throw new Error("No Supabase address or key found. Set SUPABASE_URL and SUPABASE_KEY.");
  if (key.startsWith("sb_secret_")) throw new Error("That is the SECRET key. Use the publishable key (sb_publishable_...), it is enough to read.");
  const headers = { apikey: key };
  if (key.startsWith("eyJ")) headers.Authorization = "Bearer " + key;
  return { url, headers };
}

/** All rows of one table in Supabase, page by page. null if the table doesn't exist there. */
async function* remoteRows(src, table) {
  const size = table.page || 1000;
  for (let offset = 0; ; offset += size) {
    const r = await fetch(`${src.url}/rest/v1/${table.name}?select=*&order=${table.key}&limit=${size}&offset=${offset}`,
      { headers: src.headers, signal: AbortSignal.timeout(120000) });
    if (!r.ok) {
      const body = await r.text();
      if (/PGRST205|42P01|does not exist|Could not find the table/.test(body)) { yield null; return; }
      throw new Error(`Supabase, table ${table.name}: ${r.status} ${body.slice(0, 300)}`);
    }
    const rows = await r.json();
    yield rows;
    if (rows.length < size) return;
  }
}

async function local(method, path, body) {
  const r = await fetch(`${LOCAL_API}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${LOCAL_KEY}`, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  if (!r.ok) throw new Error(`Docker database, ${method} ${path}: ${r.status} ${(await r.text()).slice(0, 300)}`);
}

async function waitForLocalApi() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${LOCAL_API}/`, { headers: { Authorization: `Bearer ${LOCAL_KEY}` } });
      if (r.ok) return;
    } catch { /* not started yet */ }
    await wait(1000);
  }
  throw new Error("The Docker database doesn't answer. Is \"docker compose up\" running?");
}

async function copy(src, table) {
  const pages = remoteRows(src, table);
  const first = await pages.next();
  if (first.value === null) {
    console.log(`  ${table.name.padEnd(15)} not in Supabase yet, Docker data kept`);
    return;
  }
  // Supabase answered, so now the old test data can go. (Pictures of farms go together with the farms.)
  await local("DELETE", `${table.name}?${table.key}=not.is.null`);
  let count = 0;
  let bytes = 0;
  const write = async rows => {
    for (let i = 0; i < rows.length; i += 500) await local("POST", table.name, rows.slice(i, i + 500));
    count += rows.length;
    if (table.name === "farm_images") bytes += rows.reduce((sum, row) => sum + Number(row.bytes || 0), 0);
  };
  if (first.value.length) await write(first.value);
  for await (const rows of pages) if (rows && rows.length) await write(rows);
  console.log(`  ${table.name.padEnd(15)} ${String(count).padStart(6)} rows${bytes ? ` (pictures: ${kb(bytes)})` : ""}`);
}

try {
  if (!LOCAL_KEY) throw new Error("LOCAL_SECRET_KEY is missing. Start this with: docker compose run --rm import");
  const src = await source();
  console.log(`Copying from ${src.url} into the Docker test database ...`);
  await waitForLocalApi();
  for (const table of TABLES) await copy(src, table);
  await local("POST", "rpc/sync_farm_ids", {});
  console.log("Done. Open http://localhost:8080 (the stats show as they were in Supabase just now).");
} catch (e) {
  console.error("Import failed: " + e.message);
  process.exit(1);
}
