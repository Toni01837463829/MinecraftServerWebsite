-- Tables for the Minecraft stats website.
--
-- Run this ONCE in Supabase: open your project, click "SQL Editor" on the left, paste this whole file,
-- click "Run". Running it again is safe: it never deletes data.
--
-- Who can do what:
--   * The Minecraft plugin writes with the SECRET key (role service_role). Only your server has that key.
--   * The website reads with the PUBLISHABLE key (role anon). It can only read these tables, never change them.
--
-- Times are stored as milliseconds since 1970 (like Java and JavaScript use them).

create table if not exists public.players (
  uuid uuid primary key,
  name text not null,
  first_join bigint not null default 0,
  last_seen bigint not null default 0,
  playtime_seconds bigint not null default 0,
  active_seconds bigint not null default 0,
  blocks_placed bigint not null default 0,
  blocks_broken bigint not null default 0,
  deaths bigint not null default 0,
  mob_kills bigint not null default 0,
  player_kills bigint not null default 0,
  advancements bigint not null default 0,
  updated_at bigint not null default 0
);

-- More stats (plugin version 2.1). Added like this, so running this file again on an older database adds them.
alter table public.players add column if not exists longest_session_seconds bigint not null default 0;
alter table public.players add column if not exists sessions bigint not null default 0;
alter table public.players add column if not exists distance_cm bigint not null default 0;
alter table public.players add column if not exists fish_caught bigint not null default 0;
alter table public.players add column if not exists animals_bred bigint not null default 0;
alter table public.players add column if not exists villager_trades bigint not null default 0;
alter table public.players add column if not exists items_crafted bigint not null default 0;
-- Diamond ores mined (plugin version 2.4, from Minecraft's own statistics).
alter table public.players add column if not exists diamonds_mined bigint not null default 0;
-- Ancient debris mined (plugin version 2.5, from Minecraft's own statistics).
alter table public.players add column if not exists ancient_debris_mined bigint not null default 0;

-- Who is online right now.
create table if not exists public.online_players (
  uuid uuid primary key,
  name text not null,
  afk boolean not null default false,
  world text not null default '',
  updated_at bigint not null default 0
);

-- All clans and who is in them (the clan chest contents are not copied).
create table if not exists public.clans (
  id integer primary key,
  name text not null,
  tag text not null,
  color text not null default '#ffaa00',
  owner uuid not null,
  created bigint not null default 0,
  member_count integer not null default 0,
  updated_at bigint not null default 0
);

create table if not exists public.clan_members (
  uuid uuid primary key,
  clan_id integer not null,
  role text not null
);

-- One row (id = 1). updated_at changes every 30 seconds while the server runs,
-- so the website knows the server is online.
create table if not exists public.server_status (
  id integer primary key check (id = 1),
  motd text not null default '',
  version text not null default '',
  max_players integer not null default 0,
  online_count integer not null default 0,
  updated_at bigint not null default 0
);

-- Timeline: who was online, one row every 5 minutes (plugin version 2.6). time = the 5-minute mark in
-- milliseconds, players = a list like [{"uuid": "...", "name": "Sasuge", "afk": false}].
-- The plugin deletes rows older than one year by itself.
create table if not exists public.online_history (
  time bigint primary key,
  online_count integer not null default 0,
  players jsonb not null default '[]'::jsonb
);

-- Chat box on the Übersicht page (plugin version 2.7): the public chat and who joined, left or died.
-- kind: chat, join, first_join, quit or death. message is only filled for chat (at most 256 characters).
-- Clan chat (/cc) and /msg are never saved. The plugin deletes lines older than supabase.chat-keep-days
-- (default 30 days). One line uses about 200 bytes in the database (with its indexes).
create table if not exists public.chat_messages (
  id uuid primary key,
  time bigint not null,
  uuid uuid,
  name text not null default '',
  kind text not null default 'chat',
  message text not null default ''
);
create index if not exists chat_messages_time on public.chat_messages (time desc);

-- Access rights. New Supabase projects don't open new tables to the API automatically, so this is needed.
grant usage on schema public to anon, authenticated, service_role;
grant select on public.players, public.online_players, public.clans, public.clan_members, public.server_status,
  public.online_history, public.chat_messages to anon, authenticated;
grant all on public.players, public.online_players, public.clans, public.clan_members, public.server_status,
  public.online_history, public.chat_messages to service_role;

-- Row Level Security: everyone may read, nobody may write with the publishable key.
-- (The secret key skips these rules, that's how the plugin can write.)
alter table public.players enable row level security;
alter table public.online_players enable row level security;
alter table public.clans enable row level security;
alter table public.clan_members enable row level security;
alter table public.server_status enable row level security;
alter table public.online_history enable row level security;
alter table public.chat_messages enable row level security;

drop policy if exists "Everyone can read" on public.players;
create policy "Everyone can read" on public.players for select to anon, authenticated using (true);
drop policy if exists "Everyone can read" on public.online_players;
create policy "Everyone can read" on public.online_players for select to anon, authenticated using (true);
drop policy if exists "Everyone can read" on public.clans;
create policy "Everyone can read" on public.clans for select to anon, authenticated using (true);
drop policy if exists "Everyone can read" on public.clan_members;
create policy "Everyone can read" on public.clan_members for select to anon, authenticated using (true);
drop policy if exists "Everyone can read" on public.server_status;
create policy "Everyone can read" on public.server_status for select to anon, authenticated using (true);
drop policy if exists "Everyone can read" on public.online_history;
create policy "Everyone can read" on public.online_history for select to anon, authenticated using (true);
drop policy if exists "Everyone can read" on public.chat_messages;
create policy "Everyone can read" on public.chat_messages for select to anon, authenticated using (true);

-- ---------------------------------------------------------------- Farms (the "Farms" page of the website)
--
-- Everyone on the website can add, change and delete farms (no login). The website never writes into
-- these tables itself: it calls the functions save_farm and delete_farm below, and they check everything
-- first (title, at most 5 pictures, size of each picture, builders must be in the players table, ...).
--
-- Pictures are stored in the database (farm_images). The website makes them small before uploading:
-- WebP (JPEG on Safari), at most 1600 pixels, about 100-300 KB, plus a small copy for the overview.
-- All pictures together may use at most 350 MB, so the 500 MB of the free Supabase plan are never full.

create table if not exists public.farms (
  id bigint generated by default as identity primary key,
  title text not null,
  description text not null default '',
  dimension text not null default 'overworld',   -- overworld, nether or end
  x integer,
  y integer,
  z integer,
  -- What the farm makes, like [{"amount": 64, "item": "Smaragd", "per": "minute"}]. per: minute, hour or day.
  outputs jsonb not null default '[]'::jsonb,
  -- Who built it: uuids from the players table.
  builders uuid[] not null default '{}',
  created_at bigint not null default 0,
  updated_at bigint not null default 0
);

create table if not exists public.farm_images (
  id bigint generated by default as identity primary key,
  farm_id bigint not null references public.farms (id) on delete cascade,
  position smallint not null default 0,          -- 0 = first picture, shown on the overview
  mime text not null default 'image/webp',
  width integer not null default 0,
  height integer not null default 0,
  bytes integer not null default 0,              -- size of data + thumb
  data bytea not null,                           -- the picture, at most 1600 pixels
  thumb bytea not null,                          -- small copy for the overview, at most 640 pixels
  created_at bigint not null default 0
);
create index if not exists farm_images_farm_id on public.farm_images (farm_id, position);

-- The website reads the pictures as text: farm_images?select=id,data_base64 (or thumb_base64).
create or replace function public.data_base64(public.farm_images) returns text
  language sql immutable as $$ select translate(encode($1.data, 'base64'), E'\n', '') $$;
create or replace function public.thumb_base64(public.farm_images) returns text
  language sql immutable as $$ select translate(encode($1.thumb, 'base64'), E'\n', '') $$;

-- 'image/webp' or 'image/jpeg' when the bytes really are such a picture, otherwise null.
create or replace function public.farm_image_type(picture bytea) returns text
  language sql immutable as $$
    select case
      when substring(picture from 1 for 4) = '\x52494646'::bytea
       and substring(picture from 9 for 4) = '\x57454250'::bytea then 'image/webp'
      when substring(picture from 1 for 3) = '\xffd8ff'::bytea then 'image/jpeg'
    end
  $$;

-- Saves a new farm (no "id") or changes one ("id"). The website sends:
--   { "id": 12, "expected_updated_at": 1764000000000, "title": "...", "description": "...",
--     "dimension": "overworld", "x": 100, "y": 64, "z": -200,
--     "outputs": [{"amount": 64, "item": "Smaragd", "per": "minute"}],
--     "builders": ["uuid", ...],
--     "images": [{"id": 5}, {"data": "<base64>", "thumb": "<base64>", "width": 1600, "height": 900}] }
-- "images" is the full list in the right order: pictures that are missing from it are deleted.
-- Answers { "id": 12, "updated_at": ..., "images": [5, 6] }. The messages are shown on the website.
create or replace function public.save_farm(farm jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  max_picture_bytes constant integer := 450 * 1024;
  max_thumb_bytes constant integer := 80 * 1024;
  max_all_pictures_bytes constant bigint := 350 * 1024 * 1024;
  max_farms constant integer := 1000;
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_id bigint;
  v_current bigint;
  v_title text;
  v_description text;
  v_dimension text;
  v_x integer;
  v_y integer;
  v_z integer;
  v_outputs jsonb := '[]'::jsonb;
  v_builders uuid[];
  v_images jsonb;
  v_keep bigint[] := '{}';
  v_new_bytes bigint := 0;
  v_saved bigint[] := '{}';
  v_out jsonb;
  v_amount numeric;
  v_item text;
  v_per text;
  v_img jsonb;
  v_img_id bigint;
  v_data bytea;
  v_thumb bytea;
  v_pos integer := 0;
begin
  if jsonb_typeof(farm) is distinct from 'object' then
    raise exception 'Ungültige Daten.';
  end if;
  if jsonb_typeof(farm -> 'id') = 'number' then
    v_id := (farm ->> 'id')::bigint;
  end if;

  v_title := btrim(coalesce(farm ->> 'title', ''));
  if char_length(v_title) < 3 or char_length(v_title) > 60 then
    raise exception 'Der Titel muss 3 bis 60 Zeichen lang sein.';
  end if;
  v_description := btrim(coalesce(farm ->> 'description', ''));
  if char_length(v_description) > 5000 then
    raise exception 'Die Anleitung ist zu lang (höchstens 5000 Zeichen).';
  end if;
  v_dimension := coalesce(nullif(farm ->> 'dimension', ''), 'overworld');
  if v_dimension not in ('overworld', 'nether', 'end') then
    raise exception 'Unbekannte Dimension.';
  end if;

  -- Coordinates: all three or none.
  begin
    v_x := (farm ->> 'x')::integer;
    v_y := (farm ->> 'y')::integer;
    v_z := (farm ->> 'z')::integer;
  exception when others then
    raise exception 'Die Koordinaten müssen ganze Zahlen sein.';
  end;
  if num_nulls(v_x, v_y, v_z) not in (0, 3) then
    raise exception 'Gib alle drei Koordinaten an (X, Y und Z) oder keine.';
  end if;
  if v_x is not null and (v_x not between -30000000 and 30000000 or v_z not between -30000000 and 30000000
                          or v_y not between -64 and 320) then
    raise exception 'Diese Koordinaten gibt es in Minecraft nicht (Y geht von -64 bis 320).';
  end if;

  -- What the farm makes.
  if jsonb_typeof(coalesce(farm -> 'outputs', '[]'::jsonb)) <> 'array' then
    raise exception 'Ungültiger Output.';
  end if;
  if jsonb_array_length(coalesce(farm -> 'outputs', '[]'::jsonb)) > 10 then
    raise exception 'Höchstens 10 Items beim Output.';
  end if;
  for v_out in select value from jsonb_array_elements(coalesce(farm -> 'outputs', '[]'::jsonb)) loop
    begin
      v_amount := (v_out ->> 'amount')::numeric;
    exception when others then
      v_amount := null;
    end;
    v_item := btrim(coalesce(v_out ->> 'item', ''));
    v_per := coalesce(v_out ->> 'per', '');
    if v_amount is null or v_amount <= 0 or v_amount > 10000000 then
      raise exception 'Beim Output muss die Menge eine Zahl über 0 sein.';
    end if;
    if char_length(v_item) < 1 or char_length(v_item) > 60 then
      raise exception 'Beim Output fehlt der Name eines Items (höchstens 60 Zeichen).';
    end if;
    if v_per not in ('minute', 'hour', 'day') then
      raise exception 'Beim Output fehlt "pro Minute", "pro Stunde" oder "pro Tag".';
    end if;
    v_outputs := v_outputs || jsonb_build_array(jsonb_build_object(
      'amount', trim_scale(round(v_amount, 2)), 'item', v_item, 'per', v_per));
  end loop;

  -- Who built it: only players who have played on the server. Same order as sent, no doubles.
  if jsonb_typeof(coalesce(farm -> 'builders', '[]'::jsonb)) <> 'array' then
    raise exception 'Ungültige Spieler bei "Gebaut von".';
  end if;
  begin
    select coalesce(array_agg(b.player order by b.pos), '{}') into v_builders
    from (select value::uuid as player, min(ordinality) as pos
          from jsonb_array_elements_text(coalesce(farm -> 'builders', '[]'::jsonb)) with ordinality
          group by 1) b;
  exception when others then
    raise exception 'Ungültige Spieler bei "Gebaut von".';
  end;
  if cardinality(v_builders) > 20 then
    raise exception 'Höchstens 20 Spieler bei "Gebaut von".';
  end if;
  if exists (select 1 from unnest(v_builders) b(uuid) where not exists (select 1 from players p where p.uuid = b.uuid)) then
    raise exception 'Bei "Gebaut von" geht nur, wer schon auf dem Server gespielt hat.';
  end if;

  -- The farm must still be there and nobody else may have changed it in the meantime.
  if v_id is not null then
    select updated_at into v_current from farms where id = v_id for update;
    if not found then
      raise exception 'Diese Farm gibt es nicht mehr. Vielleicht hat sie gerade jemand gelöscht.';
    end if;
    if jsonb_typeof(farm -> 'expected_updated_at') = 'number'
       and (farm ->> 'expected_updated_at')::bigint <> v_current then
      raise exception 'Jemand anderes hat diese Farm gerade geändert. Öffne sie nochmal neu und trag deine Änderungen dann ein.';
    end if;
  elsif (select count(*) from farms) >= max_farms then
    raise exception 'Es gibt schon % Farms, mehr gehen nicht.', max_farms;
  end if;

  -- Pictures: check them all before anything is saved.
  v_images := coalesce(farm -> 'images', '[]'::jsonb);
  if jsonb_typeof(v_images) <> 'array' then
    raise exception 'Ungültige Bilder.';
  end if;
  if jsonb_array_length(v_images) > 5 then
    raise exception 'Höchstens 5 Bilder pro Farm.';
  end if;
  for v_img in select value from jsonb_array_elements(v_images) loop
    if v_img ? 'id' then
      v_img_id := (v_img ->> 'id')::bigint;
      if v_id is null or v_img_id = any (v_keep)
         or not exists (select 1 from farm_images where id = v_img_id and farm_id = v_id) then
        raise exception 'Ein Bild gehört nicht zu dieser Farm. Öffne sie nochmal neu.';
      end if;
      v_keep := v_keep || v_img_id;
    else
      begin
        v_data := decode(v_img ->> 'data', 'base64');
        v_thumb := decode(v_img ->> 'thumb', 'base64');
      exception when others then
        raise exception 'Ein Bild ist kaputt. Füge es nochmal hinzu.';
      end;
      if v_data is null or v_thumb is null then
        raise exception 'Ein Bild ist kaputt. Füge es nochmal hinzu.';
      end if;
      if octet_length(v_data) > max_picture_bytes or octet_length(v_thumb) > max_thumb_bytes then
        raise exception 'Ein Bild ist zu groß (höchstens % KB).', max_picture_bytes / 1024;
      end if;
      if farm_image_type(v_data) is null or farm_image_type(v_thumb) is null then
        raise exception 'Nur Bilder im Format WebP oder JPEG gehen.';
      end if;
      v_new_bytes := v_new_bytes + octet_length(v_data) + octet_length(v_thumb);
    end if;
  end loop;
  if v_new_bytes > 0 and v_new_bytes + (select coalesce(sum(bytes), 0) from farm_images
                                       where farm_id is distinct from v_id or id = any (v_keep)) > max_all_pictures_bytes then
    raise exception 'Der Speicher für Farm-Bilder ist voll (% MB). Speichere ohne neue Bilder oder lösche alte.',
      max_all_pictures_bytes / 1024 / 1024;
  end if;

  -- Everything is fine: save.
  if v_id is null then
    insert into farms (title, description, dimension, x, y, z, outputs, builders, created_at, updated_at)
    values (v_title, v_description, v_dimension, v_x, v_y, v_z, v_outputs, v_builders, now_ms, now_ms)
    returning id into v_id;
  else
    update farms set title = v_title, description = v_description, dimension = v_dimension,
                     x = v_x, y = v_y, z = v_z, outputs = v_outputs, builders = v_builders, updated_at = now_ms
    where id = v_id;
    delete from farm_images where farm_id = v_id and not (id = any (v_keep));
  end if;

  for v_img in select value from jsonb_array_elements(v_images) loop
    if v_img ? 'id' then
      v_img_id := (v_img ->> 'id')::bigint;
      update farm_images set position = v_pos where id = v_img_id;
    else
      v_data := decode(v_img ->> 'data', 'base64');
      v_thumb := decode(v_img ->> 'thumb', 'base64');
      insert into farm_images (farm_id, position, mime, width, height, bytes, data, thumb, created_at)
      values (v_id, v_pos, farm_image_type(v_data),
              case when jsonb_typeof(v_img -> 'width') = 'number' then least(greatest((v_img ->> 'width')::numeric, 0), 10000)::integer else 0 end,
              case when jsonb_typeof(v_img -> 'height') = 'number' then least(greatest((v_img ->> 'height')::numeric, 0), 10000)::integer else 0 end,
              octet_length(v_data) + octet_length(v_thumb), v_data, v_thumb, now_ms)
      returning id into v_img_id;
    end if;
    v_saved := v_saved || v_img_id;
    v_pos := v_pos + 1;
  end loop;

  return jsonb_build_object('id', v_id, 'updated_at', now_ms, 'images', to_jsonb(v_saved));
end
$$;

-- Deletes a farm with its pictures. The website asks "Wirklich löschen?" first.
create or replace function public.delete_farm(farm_id bigint) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from farms where id = farm_id;
  if not found then
    raise exception 'Diese Farm gibt es nicht mehr.';
  end if;
end
$$;

-- Only for the Docker test: after the import from Supabase, new farms must get new numbers.
create or replace function public.sync_farm_ids() returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform setval(pg_get_serial_sequence('public.farms', 'id'), coalesce((select max(id) from farms), 0) + 1, false);
  perform setval(pg_get_serial_sequence('public.farm_images', 'id'), coalesce((select max(id) from farm_images), 0) + 1, false);
end
$$;

-- Everyone may read the farms. Writing only works through save_farm and delete_farm.
grant select on public.farms, public.farm_images to anon, authenticated;
grant all on public.farms, public.farm_images to service_role;
revoke insert, update, delete, truncate on public.farms, public.farm_images from anon, authenticated;
revoke all on function public.save_farm(jsonb), public.delete_farm(bigint), public.sync_farm_ids() from public;
revoke all on function public.sync_farm_ids() from anon, authenticated;
grant execute on function public.save_farm(jsonb), public.delete_farm(bigint) to anon, authenticated, service_role;
grant execute on function public.sync_farm_ids() to service_role;

alter table public.farms enable row level security;
alter table public.farm_images enable row level security;
drop policy if exists "Everyone can read" on public.farms;
create policy "Everyone can read" on public.farms for select to anon, authenticated using (true);
drop policy if exists "Everyone can read" on public.farm_images;
create policy "Everyone can read" on public.farm_images for select to anon, authenticated using (true);

-- Tell the API about the new tables right away.
notify pgrst, 'reload schema';
