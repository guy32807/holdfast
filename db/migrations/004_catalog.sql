-- An invented group. Brands joined it one by one, so each venue still sells itself unless the software helps.
insert into brands (id, name, about) values
  ('assembly', 'Assembly Row', 'Conference floors for company meetings'),
  ('linden',   'The Linden Rooms', 'Training and seminar houses'),
  ('atelier',  'Atelier Nine', 'Studios and galleries for launches and parties');

insert into venues (id, brand_id, name, city, timezone, currency) values
  ('asm-bryant',  'assembly', 'Bryant Floor',     'New York', 'America/New_York', 'USD'),
  ('asm-dearborn','assembly', 'Dearborn Hall',    'Chicago',  'America/Chicago',  'USD'),
  ('lin-pearl',   'linden',   'Pearl Street',     'New York', 'America/New_York', 'USD'),
  ('lin-aldgate', 'linden',   'Aldgate House',    'London',   'Europe/London',    'GBP'),
  ('atl-mercer',  'atelier',  'Mercer Studio',    'New York', 'America/New_York', 'USD'),
  ('atl-clerken', 'atelier',  'Clerkenwell Yard', 'London',   'Europe/London',    'GBP');

insert into rooms (id, venue_id, name, theatre, cabaret, standing, day_rate_cents, catering_cents, features) values
  ('bryant-forum',    'asm-bryant',   'The Forum',      320, 200, 450, 1850000, 9500, '{streaming,step_free,breakout}'),
  ('bryant-gallery',  'asm-bryant',   'Gallery',        120,  80, 160,  780000, 9500, '{streaming,step_free}'),
  ('bryant-cabinet',  'asm-bryant',   'Cabinet Room',    30,  20,  40,  240000, 9500, '{streaming,step_free}'),
  ('dearborn-hall',   'asm-dearborn', 'Main Hall',      260, 160, 380, 1320000, 8500, '{streaming,step_free,breakout}'),
  ('dearborn-loop',   'asm-dearborn', 'Loop Room',       70,  48,  90,  420000, 8500, '{step_free,daylight}'),
  ('pearl-lecture',   'lin-pearl',    'Lecture Room',   140,  90, 170,  640000, 7000, '{streaming,step_free,daylight}'),
  ('pearl-seminar',   'lin-pearl',    'Seminar Two',     50,  36,  60,  260000, 7000, '{step_free,daylight}'),
  ('aldgate-great',   'lin-aldgate',  'Great Room',     220, 140, 280,  720000, 5500, '{streaming,step_free,breakout}'),
  ('aldgate-library', 'lin-aldgate',  'Library',         60,  40,  80,  210000, 5500, '{daylight}'),
  ('mercer-floor',    'atl-mercer',   'Studio Floor',   180, 110, 300, 1150000, 12000, '{streaming,step_free,daylight}'),
  ('mercer-roof',     'atl-mercer',   'Roof Room',       60,  40, 110,  690000, 12000, '{daylight}'),
  ('clerken-yard',    'atl-clerken',  'The Yard',       150,  90, 260,  680000, 8000, '{step_free,daylight}'),
  ('clerken-loft',    'atl-clerken',  'Loft',            40,  28,  70,  230000, 8000, '{daylight}');
