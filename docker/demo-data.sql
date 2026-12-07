-- OPTIONAL made-up demo players, clans and farms, only to look at the website without a Minecraft server.
-- Not loaded automatically. Load them (while "docker compose up" is running) with:
--   docker compose exec db psql -U postgres -f /demo-data.sql
-- Remove them again with: docker compose down -v   (deletes ALL test data, also from your test server)
-- The demo server shows as "online" for 5 minutes after loading (a real server updates it every 30 s).

create temp table t as select (extract(epoch from now()) * 1000)::bigint as now, 86400000::bigint as day;

insert into players (uuid, name, first_join, last_seen, playtime_seconds, active_seconds, blocks_placed, blocks_broken,
  deaths, mob_kills, player_kills, advancements, updated_at, longest_session_seconds, sessions, distance_cm, fish_caught,
  animals_bred, villager_trades, items_crafted, diamonds_mined, ancient_debris_mined)
select v.* from t, lateral (values
  ('11111111-1111-4111-8111-111111111111'::uuid, 'Baumeisterin', t.now - 30*t.day, t.now,          312000, 268000, 48210, 21004,  41,  930,  3, 61, t.now, 21400, 96, 21400000, 37, 58, 120, 5230, 41, 9),
  ('22222222-2222-4222-8222-222222222222'::uuid, 'Steinbrecher', t.now - 28*t.day, t.now,          254000, 231000,  9120, 88310,  67, 1840,  8, 54, t.now, 18800, 71, 15800000, 4, 12, 31, 2104, 187, 34),
  ('33333333-3333-4333-8333-333333333333'::uuid, 'Farmerin',     t.now - 21*t.day, t.now,          131000, 102000, 15540,  9020,  12,  210,  0, 33, t.now, 9200, 64, 8900000, 212, 431, 77, 3810, 6, 0),
  ('44444444-4444-4444-8444-444444444444'::uuid, 'Nachtwache',   t.now - 14*t.day, t.now - 7200000, 98000,  90100,  3020,  7710,  29, 2210, 14, 40, t.now, 14400, 30, 17300000, 9, 3, 12, 690, 52, 14),
  ('55555555-5555-4555-8555-555555555555'::uuid, 'Entdecker',    t.now - 9*t.day,  t.now - 3*t.day, 45000,  39000,  1210,  5230,  18,  340,  1, 47, t.now, 7700, 22, 24900000, 61, 7, 45, 440, 23, 3),
  ('66666666-6666-4666-8666-666666666666'::uuid, 'Neuling',      t.now - 1*t.day,  t.now - 18000000, 3600,  3100,   140,   420,   4,   12,  0,  6, t.now, 2100, 3, 2400000, 0, 0, 0, 38, 0, 0)
) v on conflict do nothing;

insert into clans select v.* from t, lateral (values
  (1, 'Baumeister', 'BAU', '#ffaa00', '11111111-1111-4111-8111-111111111111'::uuid, t.now - 25*t.day, 3, t.now),
  (2, 'Nachtfalken', 'NF', '#5555ff', '44444444-4444-4444-8444-444444444444'::uuid, t.now - 10*t.day, 2, t.now)
) v on conflict do nothing;

insert into clan_members values
  ('11111111-1111-4111-8111-111111111111', 1, 'owner'),
  ('22222222-2222-4222-8222-222222222222', 1, 'officer'),
  ('33333333-3333-4333-8333-333333333333', 1, 'member'),
  ('44444444-4444-4444-8444-444444444444', 2, 'owner'),
  ('55555555-5555-4555-8555-555555555555', 2, 'member')
on conflict do nothing;

insert into online_players select v.* from t, lateral (values
  ('11111111-1111-4111-8111-111111111111'::uuid, 'Baumeisterin', false, 'world', t.now),
  ('22222222-2222-4222-8222-222222222222'::uuid, 'Steinbrecher', false, 'world_nether', t.now),
  ('33333333-3333-4333-8333-333333333333'::uuid, 'Farmerin', true, 'world', t.now)
) v on conflict do nothing;

insert into server_status select 1, 'Testserver (Docker)', '26.3', 20, 3, t.now from t
on conflict (id) do update set updated_at = excluded.updated_at;

-- Online timeline: 30 days, one row every 5 minutes. Each demo player plays most days in the
-- evening (some also in the afternoon), at a slightly different time every day.
insert into online_history (time, online_count, players)
select s.time, count(p.uuid), coalesce(jsonb_agg(jsonb_build_object('uuid', p.uuid, 'name', p.name, 'afk', p.afk))
  filter (where p.uuid is not null), '[]'::jsonb)
from (select (t.now / 300000) * 300000 - g * 300000::bigint as time from t, generate_series(0, 30 * 288) g) s
left join lateral (
  select d.uuid, d.name, (abs(hashtext(d.name || (s.time / 3600000)::text)::bigint) % 7 = 0) as afk
  from (values
    ('11111111-1111-4111-8111-111111111111'::uuid, 'Baumeisterin', 17, 5),
    ('22222222-2222-4222-8222-222222222222'::uuid, 'Steinbrecher', 18, 4),
    ('33333333-3333-4333-8333-333333333333'::uuid, 'Farmerin',     14, 3),
    ('44444444-4444-4444-8444-444444444444'::uuid, 'Nachtwache',   21, 4),
    ('55555555-5555-4555-8555-555555555555'::uuid, 'Entdecker',    16, 3),
    ('66666666-6666-4666-8666-666666666666'::uuid, 'Neuling',      19, 2)
  ) d(uuid, name, from_hour, hours)
  -- hour of the day (UTC) and a day number, and a "random" number per player and day
  cross join lateral (select ((s.time / 3600000) % 24)::int as hour, (s.time / 86400000)::bigint as day) h
  cross join lateral (select abs(hashtext(d.name || h.day::text)::bigint) as r) x
  where x.r % 5 <> 0                                                  -- skips about one day in five
    and ((h.hour - d.from_hour - (x.r % 3) + 24) % 24) < d.hours + (x.r % 2)
) p on true
group by s.time
on conflict do nothing;

-- Three farms without pictures (add pictures on the website with "Bearbeiten").
insert into farms (title, description, dimension, x, y, z, outputs, builders, created_at, updated_at)
select v.title, v.description, v.dimension, v.x, v.y, v.z, v.outputs::jsonb, v.builders::uuid[], t.now - v.age * t.day, t.now - v.age * t.day
from t, (values
  ('Eisenfarm beim Spawn',
   E'So benutzt du die Farm:\n\n1. Stell dich auf die Druckplatte bei den Truhen (höchstens 16 Blöcke weit weg).\n2. Die Golems fallen in die Lava, das Eisen landet über die Trichter in den Truhen.\n3. Bitte die Dorfbewohner oben nicht wegnehmen und die Betten lassen.',
   'overworld', 212, 71, -149,
   '[{"amount": 380, "item": "Eisenbarren", "per": "hour"}, {"amount": 15, "item": "Mohn", "per": "hour"}]',
   '{11111111-1111-4111-8111-111111111111,22222222-2222-4222-8222-222222222222}', 6),
  ('Goldfarm im Nether',
   E'Mit dem Schwert auf die Schwein-Zombies hauen, die oben auf der Plattform stehen. Die Beute kommt unten in der Sammelstelle an.\n\nNicht ohne Goldrüstung hingehen!',
   'nether', 26, 200, -18,
   '[{"amount": 3600, "item": "Goldklumpen", "per": "hour"}, {"amount": 25, "item": "Erfahrung (XP)", "per": "minute"}]',
   '{44444444-4444-4444-8444-444444444444}', 3),
  ('Zuckerrohrfarm am Fluss',
   E'Läuft von allein. Einfach die Truhe leeren, wenn sie voll ist.',
   'overworld', 540, 63, 1210,
   '[{"amount": 1800, "item": "Zuckerrohr", "per": "hour"}]',
   '{33333333-3333-4333-8333-333333333333}', 1)
) v(title, description, dimension, x, y, z, outputs, builders, age)
where not exists (select 1 from farms f where f.title = v.title)
order by v.age desc;

-- Chat box on the Übersicht page: made-up chat from yesterday and today. minutes = how long ago.
insert into chat_messages (id, time, uuid, name, kind, message)
select gen_random_uuid(), t.now - v.minutes * 60000, v.uuid::uuid, v.name, v.kind, v.message
from t, (values
  (1500, '44444444-4444-4444-8444-444444444444', 'Nachtwache',   'join',  ''),
  (1497, '44444444-4444-4444-8444-444444444444', 'Nachtwache',   'chat',  'n abend zusammen'),
  (1490, '22222222-2222-4222-8222-222222222222', 'Steinbrecher', 'chat',  'abend! wer kommt mit ins ende?'),
  (1489, '44444444-4444-4444-8444-444444444444', 'Nachtwache',   'chat',  'bin dabei, hab aber nur eisenrüstung'),
  (1470, '44444444-4444-4444-8444-444444444444', 'Nachtwache',   'death', ''),
  (1469, '44444444-4444-4444-8444-444444444444', 'Nachtwache',   'chat',  'okay der enderman war schneller als ich'),
  (1420, '44444444-4444-4444-8444-444444444444', 'Nachtwache',   'quit',  ''),
  (205,  '66666666-6666-4666-8666-666666666666', 'Neuling',      'first_join', ''),
  (204,  '11111111-1111-4111-8111-111111111111', 'Baumeisterin', 'chat',  'willkommen auf dem server! 👋'),
  (203,  '66666666-6666-4666-8666-666666666666', 'Neuling',      'chat',  'danke :) wo ist der spawn?'),
  (202,  '11111111-1111-4111-8111-111111111111', 'Baumeisterin', 'chat',  'einfach dem weg nach norden folgen, bei x 0 z 0'),
  (201,  '11111111-1111-4111-8111-111111111111', 'Baumeisterin', 'chat',  'und schau mal auf die website, da stehen alle farms'),
  (150,  '66666666-6666-4666-8666-666666666666', 'Neuling',      'quit',  ''),
  (64,   '33333333-3333-4333-8333-333333333333', 'Farmerin',     'join',  ''),
  (63,   '33333333-3333-4333-8333-333333333333', 'Farmerin',     'chat',  'hat jemand knochenmehl übrig?'),
  (61,   '22222222-2222-4222-8222-222222222222', 'Steinbrecher', 'join',  ''),
  (60,   '22222222-2222-4222-8222-222222222222', 'Steinbrecher', 'chat',  'in der clan-truhe sind noch 2 stacks'),
  (59,   '33333333-3333-4333-8333-333333333333', 'Farmerin',     'chat',  'perfekt danke!!'),
  (31,   '11111111-1111-4111-8111-111111111111', 'Baumeisterin', 'join',  ''),
  (30,   '11111111-1111-4111-8111-111111111111', 'Baumeisterin', 'chat',  'die eisenfarm ist fertig, 380 barren pro stunde 🎉'),
  (29,   '22222222-2222-4222-8222-222222222222', 'Steinbrecher', 'chat',  'krass, gg'),
  (29,   '33333333-3333-4333-8333-333333333333', 'Farmerin',     'chat',  'wie viele golems sind da drin?'),
  (28,   '11111111-1111-4111-8111-111111111111', 'Baumeisterin', 'chat',  'gerade 6, bitte die dorfbewohner oben nicht wegnehmen'),
  (12,   '22222222-2222-4222-8222-222222222222', 'Steinbrecher', 'death', ''),
  (11,   '22222222-2222-4222-8222-222222222222', 'Steinbrecher', 'chat',  'lava. schon wieder. meine diamantspitzhacke 😭'),
  (10,   '11111111-1111-4111-8111-111111111111', 'Baumeisterin', 'chat',  'f'),
  (4,    '33333333-3333-4333-8333-333333333333', 'Farmerin',     'chat',  'ich geh kurz afk, essen'),
  (1,    '11111111-1111-4111-8111-111111111111', 'Baumeisterin', 'chat',  'wer hilft heute abend beim neuen spawn-bahnhof?')
) v(minutes, uuid, name, kind, message)
where not exists (select 1 from chat_messages);
