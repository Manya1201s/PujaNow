-- ============================================================================
-- REVIEWED COPY of supabase/migrations/20261118120000_marketplace_core.sql
-- Target project: ezadlkpczmbtqjbrjxyc
-- Reviewed against supabase/manual/live_schema_snapshot.json (taken 2026-11-25).
--
-- Only comments differ from the original file; the SQL statements are
-- identical. The obsolete "DO NOT RUN" warning was removed: it was written
-- while the wrong Supabase project was being inspected.
--
-- Live state confirmed by the snapshot: pujanow_safe_schema.sql,
-- 20261115120000_pandit_management.sql and 20261116120000_booking_requests.sql
-- are applied; nothing from this file exists yet.
--
-- Business values in sections 5 and 8 (cancellation refund %, advance %,
-- platform fee, tax) are PROPOSED STARTING DEFAULTS, not confirmed policy.
-- online_payments_enabled defaults to FALSE.
-- ============================================================================
/*
================================================================================
 PujaNow: Marketplace core (cities, catalogue, packages, pricing, booking rules,
 cancellation/refund policy, online payment records). ADDITIVE migration.
================================================================================
 Status: REVIEWED. Run only after a backup and with the owner's approval.
 Run in Supabase Dashboard > SQL Editor, whole file, as role "postgres".
 Requires, in this order:
   1. supabase/pujanow_safe_schema.sql
   2. supabase/migrations/20261115120000_pandit_management.sql
   3. supabase/migrations/20261116120000_booking_requests.sql

 What this adds
   1. cities + pandit_service_cities (which verified pandit serves which city),
      profiles.city_id (the devotee's chosen city). Existing pandits are linked
      to the city named in their own "location" field.
   2. categories.is_active + 7 service categories. Existing pujas that are still
      in one of the original 6 seed categories move to the matching new one; the
      old categories are hidden only once they have no pujas left.
   3. 16 new pujas, inserted INACTIVE with no price. An admin adds packages and
      activates each one (no prices are invented here).
   4. puja_packages (Basic / Standard / Premium) with inclusions/exclusions.
      Every existing puja gets a Basic package equal to its current
      starting_price, so current prices are unchanged.
   5. pricing_settings (platform fee, tax, advance %, payment options) and
      cancellation_rules (refund % per booking stage). Fee and tax start at 0,
      so totals equal today's prices until an admin changes them.
   6. bookings: package, language, ritual preference, gotra, muhurat, price
      breakdown, payment plan, amounts paid, cancellation and refund columns.
   7. BEFORE INSERT trigger on bookings: the server validates the puja, package,
      city, pandit (verified, offers the puja, serves the city, speaks the
      language, not blocked, within weekly hours, no overlapping confirmed
      booking) and RECALCULATES every amount. Client-sent prices are ignored.
      This closes the gap where a devotee could insert any "amount".
   8. Booking guard (same function/trigger as before) also: records the
      cancellation reason, computes refund eligibility from cancellation_rules,
      and stops a pandit accepting a booking whose required online payment has
      not been received.
   9. payments table, written only by the server (Edge Functions with the
      service-role key) through pujanow_record_payment(). Devotees can read
      their own payment rows; nobody can write them from the browser.
  10. Read-only helper functions: pujanow_quote (price breakdown),
      pujanow_pandit_busy_slots (start/end times only, no personal data).
  11. Admin notifications (new trigger pn_bookings_notify_admins) when a
      "match me" booking needs a pandit, or a pandit declines or cancels.

 What this does NOT do
   - no DROP / TRUNCATE / DELETE, no table recreation, no column type change
   - no existing pn_* policy is removed or widened
   - no existing booking, price or payment status is modified

 Idempotent: safe to run more than once. One transaction: if any statement
 fails, nothing is changed.
================================================================================
*/

begin;

-- ============================================================================
-- 0. PRE-FLIGHT
-- ============================================================================
do $$
declare v_missing text;
begin
  select string_agg(x, ', ') into v_missing from (
    select 'table public.' || t as x
      from unnest(array['profiles','categories','pujas','pandits','puja_pandits','bookings','notifications',
                        'pandit_weekly_availability','pandit_blocked_dates']) t
     where to_regclass('public.' || t) is null
    union all
    select 'column bookings.rejection_reason (run 20261116120000_booking_requests.sql first)'
     where not exists (select 1 from information_schema.columns
                        where table_schema = 'public' and table_name = 'bookings' and column_name = 'rejection_reason')
    union all
    select 'function public.' || f
      from unnest(array['pujanow_is_admin','pujanow_is_pandit_owner','pujanow_set_updated_at','pujanow_bookings_guard_update']) f
     where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                        where n.nspname = 'public' and p.proname = f)
  ) s;
  if v_missing is not null then
    raise exception 'Marketplace migration aborted, missing: %. Nothing was changed.', v_missing;
  end if;

  if to_regclass('public.cities') is not null and not exists (
       select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cities' and column_name = 'is_popular') then
    raise exception 'public.cities exists but is not the PujaNow table. Nothing was changed.';
  end if;
  if to_regclass('public.payments') is not null and not exists (
       select 1 from information_schema.columns where table_schema = 'public' and table_name = 'payments' and column_name = 'razorpay_order_id') then
    raise exception 'public.payments exists but is not the PujaNow table. Nothing was changed.';
  end if;
end $$;


-- ============================================================================
-- 1. CITIES
-- ============================================================================
create table if not exists public.cities (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (char_length(name) between 2 and 80),
  slug        text not null unique,
  state       text,
  latitude    numeric(8,5),
  longitude   numeric(8,5),
  is_popular  boolean not null default false,
  is_active   boolean not null default true,
  sort_order  int not null default 100,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

insert into public.cities (name, slug, state, latitude, longitude, is_popular, sort_order) values
  ('Delhi',      'delhi',      'Delhi',          28.61390, 77.20900, true, 1),
  ('Mumbai',     'mumbai',     'Maharashtra',    19.07600, 72.87770, true, 2),
  ('Bengaluru',  'bengaluru',  'Karnataka',      12.97160, 77.59460, true, 3),
  ('Hyderabad',  'hyderabad',  'Telangana',      17.38500, 78.48670, true, 4),
  ('Chennai',    'chennai',    'Tamil Nadu',     13.08270, 80.27070, true, 5),
  ('Kolkata',    'kolkata',    'West Bengal',    22.57260, 88.36390, true, 6),
  ('Pune',       'pune',       'Maharashtra',    18.52040, 73.85670, true, 7),
  ('Ahmedabad',  'ahmedabad',  'Gujarat',        23.02250, 72.57140, true, 8),
  ('Jaipur',     'jaipur',     'Rajasthan',      26.91240, 75.78730, false, 20),
  ('Lucknow',    'lucknow',    'Uttar Pradesh',  26.84670, 80.94620, false, 20),
  ('Noida',      'noida',      'Uttar Pradesh',  28.53550, 77.39100, false, 20),
  ('Gurugram',   'gurugram',   'Haryana',        28.45950, 77.02660, false, 20),
  ('Varanasi',   'varanasi',   'Uttar Pradesh',  25.31760, 82.97390, false, 20),
  ('Haridwar',   'haridwar',   'Uttarakhand',    29.94570, 78.16420, false, 20),
  ('Chandigarh', 'chandigarh', 'Chandigarh',     30.73330, 76.77940, false, 20),
  ('Indore',     'indore',     'Madhya Pradesh', 22.71960, 75.85770, false, 20),
  ('Bhopal',     'bhopal',     'Madhya Pradesh', 23.25990, 77.41260, false, 20),
  ('Nagpur',     'nagpur',     'Maharashtra',    21.14580, 79.08820, false, 20),
  ('Surat',      'surat',      'Gujarat',        21.17020, 72.83110, false, 20),
  ('Patna',      'patna',      'Bihar',          25.59410, 85.13760, false, 20),
  ('Kochi',      'kochi',      'Kerala',          9.93120, 76.26730, false, 20),
  ('Coimbatore', 'coimbatore', 'Tamil Nadu',     11.01680, 76.95580, false, 20),
  ('Visakhapatnam', 'visakhapatnam', 'Andhra Pradesh', 17.68680, 83.21850, false, 20),
  ('Bhubaneswar',   'bhubaneswar',   'Odisha',         20.29610, 85.82450, false, 20)
on conflict (slug) do nothing;

create table if not exists public.pandit_service_cities (
  id         uuid primary key default gen_random_uuid(),
  pandit_id  uuid not null references public.pandits(id) on delete cascade,
  city_id    uuid not null references public.cities(id)  on delete cascade,
  created_at timestamptz not null default now(),
  constraint pandit_service_cities_unique unique (pandit_id, city_id)
);
create index if not exists idx_pandit_service_cities_city on public.pandit_service_cities(city_id);

-- Link existing pandits to the city in their own "location" text (e.g. "Indiranagar, Bengaluru").
insert into public.pandit_service_cities (pandit_id, city_id)
select p.id, c.id
from public.pandits p
join public.cities c
  on p.location ~* ('(^|[^a-z])' || c.name || '([^a-z]|$)')
  or (c.slug = 'bengaluru' and p.location ~* 'bangalore')
  or (c.slug = 'gurugram'  and p.location ~* 'gurgaon')
  or (c.slug = 'delhi'     and p.location ~* 'new delhi')
on conflict (pandit_id, city_id) do nothing;

alter table public.profiles add column if not exists city_id uuid references public.cities(id) on delete set null;


-- ============================================================================
-- 2. CATEGORIES
-- ============================================================================
alter table public.categories add column if not exists is_active boolean not null default true;

insert into public.categories (name, slug, description, icon, sort_order) values
  ('Daily Puja',                     'daily-puja',            'Regular worship and paths for everyday devotion at home',              'Flame',     11),
  ('Festival Puja',                  'festival-puja',         'Ceremonies for Diwali, Navratri and the festivals of the year',        'PartyPopper', 12),
  ('Griha and Home Ceremonies',      'griha-home',            'House warming, Vastu and blessings for your home and land',            'Home',      13),
  ('Marriage and Life Events',       'marriage-life-events',  'Sanskars from naming and first rice to engagement and marriage',      'HeartHandshake', 14),
  ('Business and Office Puja',       'business-office',       'Openings and blessings for shops, offices and new ventures',           'Briefcase', 15),
  ('Health, Shanti and Dosha Puja',  'health-shanti-dosha',   'Jaap and shanti pujas for wellbeing and planetary doshas',             'Heart',     16),
  ('Online Puja',                    'online-puja',           'Ceremonies performed by a pandit and joined by video',                 'Video',     17)
on conflict (slug) do nothing;

-- Move pujas out of the ORIGINAL seed categories only (an admin's own choices are kept).
update public.pujas pj
   set category_id = c.id
  from (values
    ('lakshmi-puja',          'daily-puja'),
    ('ganesh-puja',           'daily-puja'),
    ('sundarkand-path',       'daily-puja'),
    ('satyanarayan-katha',    'griha-home'),
    ('griha-pravesh-puja',    'griha-home'),
    ('vastu-shanti-puja',     'griha-home'),
    ('rudrabhishek',          'health-shanti-dosha'),
    ('navagraha-shanti-puja', 'health-shanti-dosha'),
    ('maha-mrityunjaya-jaap', 'health-shanti-dosha'),
    ('durga-puja',            'festival-puja'),
    ('saraswati-puja',        'festival-puja'),
    ('diwali-lakshmi-puja',   'festival-puja')
  ) as m(puja_slug, cat_slug)
  join public.categories c on c.slug = m.cat_slug
 where pj.slug = m.puja_slug
   and pj.category_id in (select id from public.categories
                           where slug in ('prosperity','wellbeing','peace-harmony','protection','new-beginnings','festivals'));

-- Hide an original category only when nothing uses it any more (never deleted).
update public.categories c set is_active = false
 where c.slug in ('prosperity','wellbeing','peace-harmony','protection','new-beginnings','festivals')
   and c.is_active
   and not exists (select 1 from public.pujas p where p.category_id = c.id);


-- ============================================================================
-- 3. PACKAGES
-- ============================================================================
create table if not exists public.puja_packages (
  id              uuid primary key default gen_random_uuid(),
  puja_id         uuid not null references public.pujas(id) on delete cascade,
  tier            text not null check (tier in ('basic','standard','premium')),
  name            text not null check (char_length(name) between 2 and 60),
  description     text check (description is null or char_length(description) <= 500),
  dakshina        int  not null check (dakshina >= 0),
  samagri_charge  int  not null default 0 check (samagri_charge >= 0),
  inclusions      text[] not null default '{}',
  exclusions      text[] not null default '{}',
  is_active       boolean not null default true,
  sort_order      int not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint puja_packages_tier_unique unique (puja_id, tier)
);
create index if not exists idx_puja_packages_puja on public.puja_packages(puja_id, sort_order);

-- Existing pujas keep their price as a Basic package (only where none exists yet).
insert into public.puja_packages (puja_id, tier, name, description, dakshina, samagri_charge, inclusions, exclusions, sort_order)
select p.id, 'basic', 'Basic',
       'Pandit dakshina and the core ritual. You arrange the samagri.',
       p.starting_price, 0,
       array['Pandit dakshina', 'Core ritual and mantras', 'Samagri checklist shared before the puja'],
       array['Samagri kit', 'Prasad and flowers', 'Additional rituals or havan'],
       1
  from public.pujas p
 where p.starting_price > 0
   and not exists (select 1 from public.puja_packages k where k.puja_id = p.id);


-- ============================================================================
-- 4. NEW PUJAS (inactive, unpriced: an admin adds packages, then activates)
-- ============================================================================
insert into public.pujas (name, slug, description, short_description, category_id, starting_price, duration_mins,
                          benefits, samagri_items, is_featured, is_active)
select v.name, v.slug, v.description, v.short_description, c.id, 0, v.duration, v.benefits, v.samagri, false, false
from (values
  ('Namakaran Puja', 'namakaran-puja',
   'The naming ceremony for a newborn, traditionally held on the eleventh or twelfth day or on an auspicious date after. The pandit performs Ganesh puja and Punyahavachan, and the child''s name is announced to the family.',
   'Naming ceremony for your newborn', 'marriage-life-events', 90,
   array['Blessings for the child','Family gathers to welcome the baby'], array['Kalash','Rice','Haldi and kumkum','Flowers','Honey','New cloth for the child']),
  ('Annaprashan', 'annaprashan',
   'The first rice ceremony, when a baby is fed solid food for the first time, usually around six months of age. Includes Ganesh puja and a blessing of the first meal.',
   'First rice ceremony for your baby', 'marriage-life-events', 90,
   array['Marks a milestone in the child''s growth'], array['Kheer or rice','Silver spoon or bowl','Flowers','Diya','Haldi and kumkum']),
  ('Mundan Ceremony', 'mundan-ceremony',
   'The first haircut sanskar, performed in the first, third or fifth year. The pandit conducts the puja and mantras while the child''s first hair is removed.',
   'First haircut sanskar', 'marriage-life-events', 90,
   array['Traditional sanskar for the child'], array['Kalash','Haldi and kumkum','Flowers','Diya','Coconut']),
  ('Bhoomi Puja', 'bhoomi-puja',
   'Performed before construction begins on a plot, to honour Bhoomi Devi and the Vastu Purusha and seek permission to build.',
   'Puja before construction begins', 'griha-home', 120,
   array['Auspicious start to construction'], array['Kalash','Coconut','Bricks or stones for the foundation','Flowers','Navadhanya']),
  ('Office and Shop Opening Puja', 'office-shop-opening-puja',
   'Ganesh and Lakshmi puja for the opening of an office, shop or new business premises, often with Vastu blessings.',
   'Opening puja for offices and shops', 'business-office', 120,
   array['Auspicious start for a new business'], array['Ganesh and Lakshmi idols or images','Kalash','Flowers','Sweets','Account book']),
  ('Vehicle Puja', 'vehicle-puja',
   'A short puja for a new car, bike or commercial vehicle, with Ganesh puja and the tying of a sacred thread.',
   'Blessings for a new vehicle', 'griha-home', 45,
   array['Blessings for safe journeys'], array['Coconut','Lemons','Flowers','Haldi and kumkum','Sacred thread']),
  ('Birthday Puja', 'birthday-puja',
   'A puja on the birthday (Janmadin or Ayushya puja), with prayers for health and long life for the person celebrating.',
   'Prayers for health and long life', 'marriage-life-events', 60,
   array['Prayers for wellbeing in the year ahead'], array['Diya','Flowers','Sweets','Haldi and kumkum']),
  ('Engagement Ceremony', 'engagement-ceremony',
   'The Sagai or Mangni ceremony, with Ganesh puja and the exchange of rings and blessings between the two families.',
   'Sagai ceremony for the couple and families', 'marriage-life-events', 120,
   array['Formal blessing of the engagement'], array['Rings','Kalash','Flowers','Sweets','Haldi and kumkum']),
  ('Hindu Marriage Ceremony', 'hindu-marriage-ceremony',
   'The complete Vivah sanskar, including Ganesh puja, Kanyadaan, Mangal Phere around the sacred fire and Saptapadi. Rituals follow the families'' regional tradition.',
   'Complete Vivah sanskar', 'marriage-life-events', 300,
   array['Sacred marriage rites performed in full'], array['Havan kund and samidha','Ghee','Kalash','Garlands','Mangalsutra','Sindoor']),
  ('Godh Bharai', 'godh-bharai',
   'The baby shower ceremony for an expectant mother, with prayers for the health of the mother and child.',
   'Blessings for the expectant mother', 'marriage-life-events', 90,
   array['Prayers for mother and baby'], array['Fruits','Dry fruits','Flowers','Bangles','Haldi and kumkum']),
  ('Pre-Wedding and Haldi Puja', 'pre-wedding-haldi-puja',
   'Ganesh puja and the Haldi ceremony held before the wedding, often with Mehendi and family rituals.',
   'Ganesh puja and Haldi before the wedding', 'marriage-life-events', 90,
   array['Auspicious start to wedding rituals'], array['Haldi paste','Kalash','Flowers','Mango leaves']),
  ('Marriage Anniversary Puja', 'marriage-anniversary-puja',
   'A puja for a couple on their wedding anniversary, often Satyanarayan or Gauri Shankar puja, for harmony and blessings.',
   'Blessings for the couple', 'marriage-life-events', 90,
   array['Prayers for harmony in married life'], array['Kalash','Flowers','Fruits','Sweets','Diya']),
  ('Kaal Sarp Dosh Puja', 'kaal-sarp-dosh-puja',
   'A shanti puja performed when Kaal Sarp Dosh is indicated in a horoscope, traditionally with Rahu Ketu mantras and havan.',
   'Shanti puja for Kaal Sarp Dosh', 'health-shanti-dosha', 150,
   array['Traditional remedy for Kaal Sarp Dosh'], array['Silver naag and naagin','Havan samagri','Black til','Flowers','Milk']),
  ('Shani Shanti Puja', 'shani-shanti-puja',
   'Puja and mantra jaap for Shani Dev, traditionally performed during Sade Sati or Shani Dhaiya.',
   'Shanti puja for Shani Dev', 'health-shanti-dosha', 120,
   array['Traditional remedy during Sade Sati'], array['Mustard oil','Black til','Blue flowers','Iron item','Havan samagri']),
  ('Hanuman Chalisa Path', 'hanuman-chalisa-path',
   'Recitation of the Hanuman Chalisa, often 11 or 108 times, with Hanuman puja and aarti.',
   'Recitation of the Hanuman Chalisa', 'daily-puja', 90,
   array['Strength, courage and protection'], array['Sindoor','Chameli oil','Red flowers','Boondi or laddoo','Diya']),
  ('Aksharabhyasam', 'aksharabhyasam',
   'The Vidyarambham ceremony in which a young child writes their first letters, usually with Saraswati and Ganesh puja.',
   'First letters ceremony for a child', 'marriage-life-events', 60,
   array['Blessings of Saraswati for learning'], array['Rice for writing','Slate or book','Flowers','Saraswati image','Diya'])
) as v(name, slug, description, short_description, cat_slug, duration, benefits, samagri)
join public.categories c on c.slug = v.cat_slug
on conflict (slug) do nothing;


-- ============================================================================
-- 5. PRICING SETTINGS + CANCELLATION RULES
-- ============================================================================
create table if not exists public.pricing_settings (
  id                       boolean primary key default true check (id),   -- single row
  platform_fee_flat        int     not null default 0 check (platform_fee_flat >= 0),
  platform_fee_percent     numeric(5,2) not null default 0 check (platform_fee_percent between 0 and 50),
  tax_percent              numeric(5,2) not null default 0 check (tax_percent between 0 and 50),
  advance_percent          int     not null default 50 check (advance_percent between 10 and 100),
  online_payments_enabled  boolean not null default false,   -- turn on after Razorpay keys are set
  allow_pay_later          boolean not null default true,    -- pay the pandit after the puja
  updated_at               timestamptz not null default now()
);
insert into public.pricing_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.cancellation_rules (
  stage           text primary key check (stage in ('before_assignment','after_assignment','pandit_travelling','after_arrival','after_puja_start')),
  label           text not null,
  refund_percent  int  not null check (refund_percent between 0 and 100),
  description     text,
  sort_order      int  not null default 0,
  updated_at      timestamptz not null default now()
);
-- Starting values only; an admin must confirm or change them.
insert into public.cancellation_rules (stage, label, refund_percent, description, sort_order) values
  ('before_assignment',  'Before a pandit accepts',        100, 'Cancel before any pandit has accepted the booking.', 1),
  ('after_assignment',   'After a pandit accepts',          75, 'Cancel after the pandit has accepted the booking.', 2),
  ('pandit_travelling',  'After the pandit starts travelling', 50, 'Cancel once the pandit is on the way.', 3),
  ('after_arrival',      'After the pandit arrives',          0, 'Cancel after the pandit has arrived.', 4),
  ('after_puja_start',   'After the puja starts',             0, 'Cancel after the ceremony has begun.', 5)
on conflict (stage) do nothing;


-- ============================================================================
-- 6. BOOKING COLUMNS (all nullable or defaulted; existing rows unchanged)
-- ============================================================================
alter table public.bookings
  add column if not exists city_id             uuid references public.cities(id) on delete set null,
  add column if not exists package_id          uuid references public.puja_packages(id) on delete set null,
  add column if not exists package_tier        text check (package_tier is null or package_tier in ('basic','standard','premium')),
  add column if not exists language            text check (language is null or char_length(language) <= 40),
  add column if not exists ritual_preference   text check (ritual_preference is null or char_length(ritual_preference) <= 500),
  add column if not exists gotra               text check (gotra is null or char_length(gotra) <= 80),
  add column if not exists muhurat_preference  text check (muhurat_preference is null or char_length(muhurat_preference) <= 300),
  add column if not exists samagri_option      text check (samagri_option is null or samagri_option in ('included','separate','own')),
  add column if not exists dakshina_amount     int check (dakshina_amount is null or dakshina_amount >= 0),
  add column if not exists samagri_amount      int check (samagri_amount is null or samagri_amount >= 0),
  add column if not exists platform_fee        int check (platform_fee is null or platform_fee >= 0),
  add column if not exists tax_amount          int check (tax_amount is null or tax_amount >= 0),
  add column if not exists discount_amount     int not null default 0 check (discount_amount >= 0),
  add column if not exists payment_plan        text check (payment_plan is null or payment_plan in ('full','advance','pay_later')),
  add column if not exists advance_amount      int check (advance_amount is null or advance_amount >= 0),
  add column if not exists amount_paid         int not null default 0 check (amount_paid >= 0),
  add column if not exists cancellation_reason text check (cancellation_reason is null or char_length(cancellation_reason) <= 500),
  add column if not exists cancelled_by        uuid references public.profiles(id) on delete set null,
  add column if not exists cancelled_at        timestamptz,
  add column if not exists refund_percent      int check (refund_percent is null or refund_percent between 0 and 100),
  add column if not exists refund_amount       int check (refund_amount is null or refund_amount >= 0),
  add column if not exists refund_status       text check (refund_status is null or refund_status in ('not_applicable','pending_review','initiated','completed','rejected')),
  add column if not exists refund_reference    text check (refund_reference is null or char_length(refund_reference) <= 120);

create index if not exists idx_bookings_city_date   on public.bookings(city_id, scheduled_date);
create index if not exists idx_bookings_pandit_date on public.bookings(pandit_id, scheduled_date) where status = 'confirmed';


-- ============================================================================
-- 7. PAYMENTS (written only by the server)
-- ============================================================================
create table if not exists public.payments (
  id                   uuid primary key default gen_random_uuid(),
  booking_id           uuid not null references public.bookings(id) on delete cascade,
  customer_id          uuid not null references public.profiles(id) on delete cascade,
  purpose              text not null check (purpose in ('full','advance','balance')),
  amount               int  not null check (amount > 0),          -- rupees
  currency             text not null default 'INR',
  status               text not null default 'created' check (status in ('created','paid','failed')),
  razorpay_order_id    text not null unique,
  razorpay_payment_id  text unique,
  failure_reason       text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index if not exists idx_payments_booking  on public.payments(booking_id, created_at desc);
create index if not exists idx_payments_customer on public.payments(customer_id, created_at desc);


-- ============================================================================
-- 8. FUNCTIONS
-- ============================================================================

-- '06:00 AM' / '18:30' -> time. Null when it can't be read.
create or replace function public.pujanow_slot_time(p text)
returns time language plpgsql immutable as $$
declare m text[];
begin
  m := regexp_match(coalesce(p, ''), '^\s*(\d{1,2}):(\d{2})\s*([AaPp][Mm])?\s*$');
  if m is null then return null; end if;
  if m[3] is null then
    if m[1]::int > 23 or m[2]::int > 59 then return null; end if;
    return make_time(m[1]::int, m[2]::int, 0);
  end if;
  if m[1]::int not between 1 and 12 or m[2]::int > 59 then return null; end if;
  return make_time((m[1]::int % 12) + case when upper(m[3]) = 'PM' then 12 else 0 end, m[2]::int, 0);
end;
$$;

-- Price breakdown from trusted database values. Used by the booking trigger and
-- by the booking screen (read-only). p_plan: full | advance | pay_later.
create or replace function public.pujanow_quote(p_package_id uuid, p_pandit_id uuid, p_plan text)
returns table (dakshina int, samagri int, platform_fee int, tax int, discount int, total int, due_now int, advance_percent int)
language plpgsql stable security definer set search_path = public
as $$
declare
  v_pkg public.puja_packages%rowtype;
  v_set public.pricing_settings%rowtype;
  v_pandit_price int;
begin
  select k.* into v_pkg from public.puja_packages k join public.pujas p on p.id = k.puja_id
   where k.id = p_package_id and k.is_active and (p.is_active or public.pujanow_is_admin());
  if v_pkg.id is null then
    raise exception 'This package is not available.' using errcode = 'P0002';
  end if;
  select * into v_set from public.pricing_settings where id;

  if p_pandit_id is not null then
    select coalesce(pp.custom_price, pa.base_price) into v_pandit_price
      from public.pandits pa
      left join public.puja_pandits pp on pp.pandit_id = pa.id and pp.puja_id = v_pkg.puja_id
     where pa.id = p_pandit_id and pa.verification_status = 'verified';
  end if;

  dakshina     := greatest(v_pkg.dakshina, coalesce(v_pandit_price, 0));
  samagri      := v_pkg.samagri_charge;
  platform_fee := round(coalesce(v_set.platform_fee_flat, 0) + (dakshina + samagri) * coalesce(v_set.platform_fee_percent, 0) / 100.0);
  tax          := round((platform_fee + samagri) * coalesce(v_set.tax_percent, 0) / 100.0);
  discount     := 0;
  total        := dakshina + samagri + platform_fee + tax - discount;
  advance_percent := coalesce(v_set.advance_percent, 50);
  due_now      := case p_plan when 'full' then total
                              when 'advance' then ceil(total * advance_percent / 100.0)::int
                              else 0 end;
  return next;
end;
$$;
revoke all on function public.pujanow_quote(uuid, uuid, text) from public;
grant execute on function public.pujanow_quote(uuid, uuid, text) to anon, authenticated;

-- Busy time ranges of a verified pandit (confirmed bookings). No personal data.
create or replace function public.pujanow_pandit_busy_slots(p_pandit_id uuid, p_from date, p_to date)
returns table (busy_date date, start_time time, end_time time)
language sql stable security definer set search_path = public
as $$
  select b.scheduled_date,
         public.pujanow_slot_time(b.scheduled_time),
         public.pujanow_slot_time(b.scheduled_time) + make_interval(mins => coalesce(pj.duration_mins, 120))
    from public.bookings b
    join public.pandits pa on pa.id = b.pandit_id and pa.verification_status = 'verified'
    left join public.pujas pj on pj.id = b.puja_id
   where b.pandit_id = p_pandit_id and b.status = 'confirmed'
     and b.scheduled_date between p_from and least(p_to, p_from + 120)
     and public.pujanow_slot_time(b.scheduled_time) is not null;
$$;
revoke all on function public.pujanow_pandit_busy_slots(uuid, date, date) from public;
grant execute on function public.pujanow_pandit_busy_slots(uuid, date, date) to anon, authenticated;

-- Does a pandit speak a language (case-insensitive)?
create or replace function public.pujanow_pandit_speaks(p_languages text[], p_language text)
returns boolean language sql immutable as $$
  select p_language is null or exists (select 1 from unnest(p_languages) l where lower(btrim(l)) = lower(btrim(p_language)));
$$;


-- ---------- bookings: validate and price every new booking on the server ----------
create or replace function public.pujanow_bookings_prepare_insert()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_now_ist  timestamp := now() at time zone 'Asia/Kolkata';
  v_puja     public.pujas%rowtype;
  v_pkg      public.puja_packages%rowtype;
  v_pandit   public.pandits%rowtype;
  v_city     public.cities%rowtype;
  v_set      public.pricing_settings%rowtype;
  v_q        record;
  v_start    time;
  v_end      time;
begin
  -- Admin / service role: trusted (manual bookings, imports).
  if auth.uid() is null or public.pujanow_is_admin() then
    return new;
  end if;

  select * into v_puja from public.pujas where id = new.puja_id and is_active;
  if v_puja.id is null then
    raise exception 'This puja is not available for booking.' using errcode = 'P0002';
  end if;

  if new.package_id is not null then
    select * into v_pkg from public.puja_packages where id = new.package_id and puja_id = v_puja.id and is_active;
  else
    select * into v_pkg from public.puja_packages where puja_id = v_puja.id and is_active
     order by sort_order, dakshina + samagri_charge limit 1;
  end if;
  if v_pkg.id is null then
    raise exception 'Please choose an available package for this puja.' using errcode = 'P0002';
  end if;

  if new.city_id is not null then
    select * into v_city from public.cities where id = new.city_id and is_active;
  else
    select * into v_city from public.cities where is_active and lower(name) = lower(btrim(coalesce(new.city, '')));
  end if;
  if v_city.id is null then
    raise exception 'PujaNow does not serve this city yet.' using errcode = '22023';
  end if;

  if new.scheduled_date < v_now_ist::date or new.scheduled_date > v_now_ist::date + 365 then
    raise exception 'Please choose a date between today and one year from now.' using errcode = '22023';
  end if;
  v_start := public.pujanow_slot_time(new.scheduled_time);
  if v_start is null then
    raise exception 'Please choose a valid time.' using errcode = '22023';
  end if;
  if new.scheduled_date = v_now_ist::date and v_start < (v_now_ist + interval '3 hours')::time then
    raise exception 'Please choose a time at least 3 hours from now.' using errcode = '22023';
  end if;
  v_end := v_start + make_interval(mins => v_puja.duration_mins);

  new.language := nullif(btrim(coalesce(new.language, '')), '');

  if new.pandit_id is not null then
    select * into v_pandit from public.pandits where id = new.pandit_id and verification_status = 'verified';
    if v_pandit.id is null then
      raise exception 'This pandit is not available for booking.' using errcode = 'P0002';
    end if;
    if not v_pandit.is_available then
      raise exception '% is not taking bookings right now.', v_pandit.display_name using errcode = '22023';
    end if;
    if not exists (select 1 from public.puja_pandits where pandit_id = v_pandit.id and puja_id = v_puja.id) then
      raise exception '% does not offer %.', v_pandit.display_name, v_puja.name using errcode = '22023';
    end if;
    if not exists (select 1 from public.pandit_service_cities where pandit_id = v_pandit.id and city_id = v_city.id) then
      raise exception '% does not serve %.', v_pandit.display_name, v_city.name using errcode = '22023';
    end if;
    if not public.pujanow_pandit_speaks(v_pandit.languages, new.language) then
      raise exception '% does not perform pujas in %.', v_pandit.display_name, new.language using errcode = '22023';
    end if;
    if exists (select 1 from public.pandit_blocked_dates where pandit_id = v_pandit.id and blocked_date = new.scheduled_date) then
      raise exception '% is not available on this date.', v_pandit.display_name using errcode = '22023';
    end if;
    -- Weekly hours apply once the pandit has published any.
    if exists (select 1 from public.pandit_weekly_availability where pandit_id = v_pandit.id)
       and not exists (select 1 from public.pandit_weekly_availability
                        where pandit_id = v_pandit.id
                          and weekday = extract(dow from new.scheduled_date)
                          and start_time <= v_start and end_time >= v_end) then
      raise exception '% is not available at this time. Please choose another slot.', v_pandit.display_name using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtext(v_pandit.id::text || '|' || new.scheduled_date::text));
    if exists (
      select 1 from public.bookings b left join public.pujas pj on pj.id = b.puja_id
       where b.pandit_id = v_pandit.id and b.status = 'confirmed' and b.scheduled_date = new.scheduled_date
         and public.pujanow_slot_time(b.scheduled_time) < v_end
         and public.pujanow_slot_time(b.scheduled_time) + make_interval(mins => coalesce(pj.duration_mins, 120)) > v_start) then
      raise exception '% already has a booking at this time. Please choose another slot.', v_pandit.display_name using errcode = '23505';
    end if;
    new.pandit_name := v_pandit.display_name;
  else
    -- "Match me": only when a suitable verified pandit actually serves this city.
    if not exists (
      select 1 from public.pandits pa
        join public.puja_pandits pp on pp.pandit_id = pa.id and pp.puja_id = v_puja.id
        join public.pandit_service_cities sc on sc.pandit_id = pa.id and sc.city_id = v_city.id
       where pa.verification_status = 'verified' and pa.is_available
         and public.pujanow_pandit_speaks(pa.languages, new.language)) then
      raise exception 'No verified pandit offers % in % yet.', v_puja.name, v_city.name using errcode = '22023';
    end if;
    new.pandit_name := null;
  end if;

  select * into v_set from public.pricing_settings where id;
  new.payment_plan := coalesce(new.payment_plan, 'pay_later');
  if new.payment_plan in ('full', 'advance') and not coalesce(v_set.online_payments_enabled, false) then
    raise exception 'Online payment is not available yet. Please choose to pay after the puja.' using errcode = '22023';
  end if;
  if new.payment_plan = 'pay_later' and not coalesce(v_set.allow_pay_later, true) then
    raise exception 'Please pay online to confirm this booking.' using errcode = '22023';
  end if;

  select * into v_q from public.pujanow_quote(v_pkg.id, new.pandit_id, new.payment_plan);

  -- Server-owned values: anything the browser sent is replaced.
  new.puja_name        := v_puja.name;
  new.package_id       := v_pkg.id;
  new.package_tier     := v_pkg.tier;
  new.city_id          := v_city.id;
  new.city             := v_city.name;
  new.samagri_option   := case when v_pkg.samagri_charge > 0 then 'included'
                               when new.samagri_option in ('separate', 'own') then new.samagri_option
                               else 'own' end;
  new.dakshina_amount  := v_q.dakshina;
  new.samagri_amount   := v_q.samagri;
  new.platform_fee     := v_q.platform_fee;
  new.tax_amount       := v_q.tax;
  new.discount_amount  := v_q.discount;
  new.amount           := v_q.total;
  new.advance_amount   := v_q.due_now;
  new.amount_paid      := 0;
  new.status           := 'pending';
  new.payment_status   := 'pending';
  new.rejection_reason := null;
  new.responded_at     := null;
  new.cancellation_reason := null;
  new.cancelled_by     := null;
  new.cancelled_at     := null;
  new.refund_percent   := null;
  new.refund_amount    := null;
  new.refund_status    := null;
  new.refund_reference := null;
  new.ritual_preference  := nullif(btrim(coalesce(new.ritual_preference, '')), '');
  new.gotra              := nullif(btrim(coalesce(new.gotra, '')), '');
  new.muhurat_preference := nullif(btrim(coalesce(new.muhurat_preference, '')), '');
  return new;
end;
$$;
revoke all on function public.pujanow_bookings_prepare_insert() from public;

create or replace trigger pn_bookings_prepare_insert
  before insert on public.bookings
  for each row execute function public.pujanow_bookings_prepare_insert();


-- ---------- bookings: status guard (same function name as before; rules extended) ----------
create or replace function public.pujanow_bookings_guard_update()
returns trigger language plpgsql as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_stage text;
  v_pct   int;
  v_server_cols text[] := array['status','updated_at','rejection_reason','responded_at','cancellation_reason',
                                'cancelled_by','cancelled_at','refund_percent','refund_amount','refund_status'];
begin
  -- Admin / SQL editor / Edge Functions: anything, but keep server fields consistent.
  if auth.uid() is null or public.pujanow_is_admin() then
    if old.status = 'pending' and new.status in ('confirmed', 'rejected') and new.status is distinct from old.status then
      new.responded_at := coalesce(new.responded_at, now());
    end if;
    if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
      new.cancelled_at := coalesce(new.cancelled_at, now());
      new.cancelled_by := coalesce(new.cancelled_by, auth.uid());
      if new.refund_status is null then
        new.refund_status := case when coalesce(new.amount_paid, 0) > 0 then 'pending_review' else 'not_applicable' end;
      end if;
    end if;
    return new;
  end if;

  -- Participants may change only the status and the reasons that go with it.
  if (to_jsonb(new) - v_server_cols) is distinct from (to_jsonb(old) - v_server_cols) then
    raise exception 'Only the booking status can be changed' using errcode = '42501';
  end if;

  -- Server-owned fields keep their values unless a rule below sets them.
  new.responded_at   := old.responded_at;
  new.cancelled_by   := old.cancelled_by;
  new.cancelled_at   := old.cancelled_at;
  new.refund_percent := old.refund_percent;
  new.refund_amount  := old.refund_amount;
  new.refund_status  := old.refund_status;

  if new.status = old.status then
    new.rejection_reason    := old.rejection_reason;
    new.cancellation_reason := old.cancellation_reason;
    return new;
  end if;

  -- Devotee cancels: refund follows the admin's cancellation rules for this stage.
  if old.customer_id = auth.uid()
     and old.status in ('pending', 'confirmed') and new.status = 'cancelled' then
    new.rejection_reason    := old.rejection_reason;
    new.cancellation_reason := nullif(btrim(coalesce(new.cancellation_reason, '')), '');
    v_stage := case when old.status = 'pending' then 'before_assignment' else 'after_assignment' end;
    select refund_percent into v_pct from public.cancellation_rules where stage = v_stage;
    new.cancelled_by   := auth.uid();
    new.cancelled_at   := now();
    new.refund_percent := coalesce(v_pct, 0);
    new.refund_amount  := floor(coalesce(old.amount_paid, 0) * coalesce(v_pct, 0) / 100.0)::int;
    new.refund_status  := case when new.refund_amount > 0 then 'pending_review' else 'not_applicable' end;
    return new;
  end if;

  if public.pujanow_is_pandit_owner(old.pandit_id) then
    new.cancellation_reason := old.cancellation_reason;

    -- Accept.
    if old.status = 'pending' and new.status = 'confirmed' then
      if old.scheduled_date < v_today then
        raise exception 'This booking date has already passed, so it can''t be accepted.' using errcode = '22023';
      end if;
      if old.payment_plan in ('full', 'advance') and coalesce(old.amount_paid, 0) < coalesce(old.advance_amount, 0) then
        raise exception 'The devotee has not completed the online payment for this booking yet.' using errcode = '22023';
      end if;
      perform pg_advisory_xact_lock(hashtext(old.pandit_id::text || '|' || old.scheduled_date::text));
      if exists (
        select 1 from public.bookings b left join public.pujas pj on pj.id = b.puja_id
         where b.pandit_id = old.pandit_id and b.id <> old.id and b.status = 'confirmed'
           and b.scheduled_date = old.scheduled_date
           and (b.scheduled_time = old.scheduled_time
                or (public.pujanow_slot_time(b.scheduled_time) is not null
                    and public.pujanow_slot_time(old.scheduled_time) is not null
                    and public.pujanow_slot_time(b.scheduled_time)
                          < public.pujanow_slot_time(old.scheduled_time)
                            + make_interval(mins => coalesce((select duration_mins from public.pujas where id = old.puja_id), 120))
                    and public.pujanow_slot_time(b.scheduled_time) + make_interval(mins => coalesce(pj.duration_mins, 120))
                          > public.pujanow_slot_time(old.scheduled_time)))) then
        raise exception 'You already have a confirmed booking on this date at %.', old.scheduled_time using errcode = '23505';
      end if;
      new.rejection_reason := null;
      new.responded_at := now();
      return new;
    end if;

    -- Decline (reason required). Anything already paid is refunded in full.
    if old.status = 'pending' and new.status = 'rejected' then
      new.rejection_reason := nullif(btrim(coalesce(new.rejection_reason, '')), '');
      if new.rejection_reason is null then
        raise exception 'Please give a reason for declining this booking.' using errcode = '23514';
      end if;
      new.responded_at   := now();
      new.refund_percent := case when coalesce(old.amount_paid, 0) > 0 then 100 end;
      new.refund_amount  := case when coalesce(old.amount_paid, 0) > 0 then old.amount_paid end;
      new.refund_status  := case when coalesce(old.amount_paid, 0) > 0 then 'pending_review' else 'not_applicable' end;
      return new;
    end if;

    -- Completed, or the pandit cancels (full refund of anything paid).
    if old.status = 'confirmed' and new.status = 'completed' then
      new.rejection_reason := old.rejection_reason;
      return new;
    end if;
    if old.status = 'confirmed' and new.status = 'cancelled' then
      new.rejection_reason := old.rejection_reason;
      new.cancelled_by   := auth.uid();
      new.cancelled_at   := now();
      new.refund_percent := 100;
      new.refund_amount  := coalesce(old.amount_paid, 0);
      new.refund_status  := case when coalesce(old.amount_paid, 0) > 0 then 'pending_review' else 'not_applicable' end;
      return new;
    end if;
  end if;

  raise exception 'Booking status cannot change from % to %', old.status, new.status using errcode = '42501';
end;
$$;
-- The trigger pn_bookings_guard_update already exists and now runs this body.


-- ---------- pujas: an active puja needs an active package; starting price follows packages ----------
create or replace function public.pujanow_pujas_require_package()
returns trigger language plpgsql as $$
begin
  if new.is_active and (tg_op = 'INSERT' or not old.is_active)
     and not exists (select 1 from public.puja_packages where puja_id = new.id and is_active) then
    raise exception 'Add at least one active package (with a price) before activating "%".', new.name using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace trigger pn_pujas_require_package
  before insert or update of is_active on public.pujas
  for each row execute function public.pujanow_pujas_require_package();

create or replace function public.pujanow_packages_sync_puja()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_puja_id uuid := coalesce(new.puja_id, old.puja_id);
  v_min int;
begin
  select min(dakshina + samagri_charge) into v_min from public.puja_packages where puja_id = v_puja_id and is_active;
  -- (Deleting a puja removes its packages too; never block that.)
  if v_min is null and tg_op <> 'DELETE' and exists (select 1 from public.pujas where id = v_puja_id and is_active) then
    raise exception 'An active puja needs at least one active package. Deactivate the puja first.' using errcode = '23514';
  end if;
  if v_min is not null then
    update public.pujas set starting_price = v_min where id = v_puja_id and starting_price is distinct from v_min;
  end if;
  return null;
end;
$$;
revoke all on function public.pujanow_packages_sync_puja() from public;

create or replace trigger pn_packages_sync_puja
  after insert or update or delete on public.puja_packages
  for each row execute function public.pujanow_packages_sync_puja();


-- ---------- payments: the only way money is recorded (service role only) ----------
create or replace function public.pujanow_record_payment(p_order_id text, p_payment_id text)
returns public.bookings
language plpgsql security definer set search_path = public
as $$
declare
  v_pay  public.payments%rowtype;
  v_book public.bookings%rowtype;
begin
  select * into v_pay from public.payments where razorpay_order_id = p_order_id for update;
  if v_pay.id is null then
    raise exception 'Unknown payment order' using errcode = 'P0002';
  end if;

  select * into v_book from public.bookings where id = v_pay.booking_id for update;

  if v_pay.status = 'paid' then
    return v_book;                                   -- already processed (idempotent)
  end if;

  update public.payments set status = 'paid', razorpay_payment_id = p_payment_id, updated_at = now()
   where id = v_pay.id;

  update public.bookings
     set amount_paid    = least(amount, amount_paid + v_pay.amount),
         payment_status = case when amount_paid + v_pay.amount >= amount then 'paid' else payment_status end
   where id = v_book.id
  returning * into v_book;

  insert into public.notifications (user_id, type, title, body, link)
  values (v_book.customer_id, 'payment_status', 'Payment received',
          'We received your payment for ' || v_book.puja_name || ' (' || v_book.booking_ref || '). Transaction ' || p_payment_id || '.',
          '/dashboard/bookings');

  -- Tell the assigned pandit once a pending request has its required payment.
  if v_book.status = 'pending' and v_book.amount_paid >= coalesce(v_book.advance_amount, 0) then
    insert into public.notifications (user_id, type, title, body, link)
    select pa.profile_id, 'payment_status', 'Payment received for a request',
           'The devotee has paid for ' || v_book.puja_name || ' (' || v_book.booking_ref || '). You can now accept or decline it.',
           '/pandit-dashboard/bookings?booking=' || v_book.id
      from public.pandits pa where pa.id = v_book.pandit_id and pa.profile_id is not null;
  end if;
  return v_book;
end;
$$;
revoke all on function public.pujanow_record_payment(text, text) from public, anon, authenticated;
grant execute on function public.pujanow_record_payment(text, text) to service_role;

create or replace function public.pujanow_record_payment_failure(p_order_id text, p_reason text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  update public.payments set status = 'failed', failure_reason = left(p_reason, 300), updated_at = now()
   where razorpay_order_id = p_order_id and status = 'created';
end;
$$;
revoke all on function public.pujanow_record_payment_failure(text, text) from public, anon, authenticated;
grant execute on function public.pujanow_record_payment_failure(text, text) to service_role;


-- ---------- admins: told when a booking needs a (replacement) pandit ----------
create or replace function public.pujanow_bookings_notify_admins()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_title text;
  v_body  text;
  v_what  text := new.puja_name || ' on ' || to_char(new.scheduled_date, 'FMDD Mon YYYY') || ' at ' || new.scheduled_time
                  || ' in ' || new.city || ' (' || new.booking_ref || ')';
begin
  if tg_op = 'INSERT' and new.pandit_id is null and new.status = 'pending' then
    v_title := 'Booking needs a pandit';
    v_body  := 'A devotee asked to be matched with a pandit for ' || v_what || '. Assign a suitable pandit.';
  elsif tg_op = 'UPDATE' and new.status = 'rejected' and old.status = 'pending' then
    v_title := 'Pandit declined a booking';
    v_body  := coalesce(new.pandit_name, 'The pandit') || ' declined ' || v_what || '. Reason: '
               || coalesce(new.rejection_reason, 'not given') || ' Assign a replacement if the devotee still needs one.';
  elsif tg_op = 'UPDATE' and new.status = 'cancelled' and old.status = 'confirmed'
        and exists (select 1 from public.pandits pa where pa.id = new.pandit_id and pa.profile_id = new.cancelled_by) then
    v_title := 'Pandit cancelled a confirmed booking';
    v_body  := coalesce(new.pandit_name, 'The pandit') || ' cancelled ' || v_what || '. Assign a replacement pandit.';
  else
    return null;
  end if;

  insert into public.notifications (user_id, type, title, body, link)
  select pr.id, 'message', v_title, v_body, '/admin/bookings?booking=' || new.id
    from public.profiles pr where pr.role = 'admin';
  return null;
end;
$$;
revoke all on function public.pujanow_bookings_notify_admins() from public;

create or replace trigger pn_bookings_notify_admins
  after insert or update of status on public.bookings
  for each row execute function public.pujanow_bookings_notify_admins();


-- updated_at triggers for the new tables
do $$
declare t text;
begin
  foreach t in array array['cities','puja_packages','pricing_settings','cancellation_rules','payments'] loop
    execute format('create or replace trigger pn_set_updated_at before update on public.%I
                    for each row execute function public.pujanow_set_updated_at()', t);
  end loop;
end $$;


-- ============================================================================
-- 9. PRIVILEGES + RLS for the new tables / columns
-- ============================================================================
revoke all on table public.cities, public.pandit_service_cities, public.puja_packages,
                    public.pricing_settings, public.cancellation_rules, public.payments
  from anon, authenticated;

grant select on public.cities, public.pandit_service_cities, public.puja_packages,
                public.pricing_settings, public.cancellation_rules
  to anon, authenticated;
grant insert, update, delete on public.cities, public.puja_packages, public.cancellation_rules to authenticated;  -- RLS: admins
grant update on public.pricing_settings to authenticated;                                                         -- RLS: admins
grant insert, delete on public.pandit_service_cities to authenticated;                                            -- RLS: owner/admin
grant select on public.payments to authenticated;                                                                 -- RLS: own rows/admin; no writes

grant update (city_id) on public.profiles to authenticated;

alter table public.cities                enable row level security;
alter table public.pandit_service_cities enable row level security;
alter table public.puja_packages         enable row level security;
alter table public.pricing_settings      enable row level security;
alter table public.cancellation_rules    enable row level security;
alter table public.payments              enable row level security;

do $$
declare p record;
begin
  for p in
    select * from (values
      ('cities', 'pn_cities_select', $p$for select to anon, authenticated using (is_active or public.pujanow_is_admin())$p$),
      ('cities', 'pn_cities_admin_write', $p$for all to authenticated
         using (public.pujanow_is_admin()) with check (public.pujanow_is_admin())$p$),

      ('pandit_service_cities', 'pn_service_cities_select', $p$for select to anon, authenticated
         using (exists (select 1 from public.pandits p where p.id = pandit_service_cities.pandit_id
                         and (p.verification_status = 'verified' or p.profile_id = auth.uid()))
                or public.pujanow_is_admin())$p$),
      ('pandit_service_cities', 'pn_service_cities_write', $p$for all to authenticated
         using (public.pujanow_is_pandit_owner(pandit_id) or public.pujanow_is_admin())
         with check (public.pujanow_is_pandit_owner(pandit_id) or public.pujanow_is_admin())$p$),

      ('puja_packages', 'pn_puja_packages_select', $p$for select to anon, authenticated
         using ((is_active and exists (select 1 from public.pujas p where p.id = puja_packages.puja_id and p.is_active))
                or public.pujanow_is_admin())$p$),
      ('puja_packages', 'pn_puja_packages_admin_write', $p$for all to authenticated
         using (public.pujanow_is_admin()) with check (public.pujanow_is_admin())$p$),

      ('pricing_settings', 'pn_pricing_settings_select', $p$for select to anon, authenticated using (true)$p$),
      ('pricing_settings', 'pn_pricing_settings_admin_update', $p$for update to authenticated
         using (public.pujanow_is_admin()) with check (public.pujanow_is_admin())$p$),

      ('cancellation_rules', 'pn_cancellation_rules_select', $p$for select to anon, authenticated using (true)$p$),
      ('cancellation_rules', 'pn_cancellation_rules_admin_write', $p$for all to authenticated
         using (public.pujanow_is_admin()) with check (public.pujanow_is_admin())$p$),

      ('payments', 'pn_payments_select', $p$for select to authenticated
         using (customer_id = auth.uid() or public.pujanow_is_admin())$p$)
    ) as v(tbl, name, def)
  loop
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = p.tbl and policyname = p.name) then
      execute format('create policy %I on public.%I %s', p.name, p.tbl, p.def);
    end if;
  end loop;
end $$;

commit;


/*
================================================================================
 VERIFY (read-only, run after the script above)
================================================================================
select
  (select count(*) from public.cities)                                         as cities,
  (select count(*) from public.pandit_service_cities)                          as pandit_city_links,
  (select count(*) from public.categories where is_active)                     as active_categories,
  (select count(*) from public.pujas where is_active)                          as active_pujas,
  (select count(*) from public.pujas where not is_active)                      as draft_pujas,
  (select count(*) from public.puja_packages)                                  as packages,
  (select count(*) from public.pujas p where p.is_active
     and not exists (select 1 from public.puja_packages k where k.puja_id = p.id and k.is_active)) as active_pujas_without_package_0,
  (select count(*) from pg_trigger where tgrelid = 'public.bookings'::regclass
     and tgname in ('pn_bookings_prepare_insert','pn_bookings_guard_update','pn_bookings_after_status_change',
                    'pn_bookings_notify_admins')) as booking_triggers_4,
  (select count(*) from pg_policies where schemaname = 'public'
     and tablename in ('cities','pandit_service_cities','puja_packages','pricing_settings','cancellation_rules','payments')) as new_policies_11,
  (select relrowsecurity from pg_class where oid = 'public.payments'::regclass) as payments_rls_on;

-- Pandits with no service city yet (they can't be booked until they add one):
select display_name, location from public.pandits p
 where verification_status = 'verified'
   and not exists (select 1 from public.pandit_service_cities s where s.pandit_id = p.id);
================================================================================
*/


/*
================================================================================
 REVIEW ADDITIONS (comments only; run each block separately, all read-only)
================================================================================

-- A. PRE-RUN CHECK: run BEFORE the migration. Expect every *_0 column to be 0
--    and every *_true column to be true. Otherwise stop and report.
select
  (select count(*) from public.pujas where is_active and starting_price <= 0)          as active_pujas_without_price_0,
  (select count(*) from public.categories
     where name in ('Daily Puja','Festival Puja','Griha and Home Ceremonies','Marriage and Life Events',
                    'Business and Office Puja','Health, Shanti and Dosha Puja','Online Puja')
       and slug not in ('daily-puja','festival-puja','griha-home','marriage-life-events',
                        'business-office','health-shanti-dosha','online-puja'))      as category_name_clash_0,
  (select count(*) from public.pujas
     where slug in ('namakaran-puja','annaprashan','mundan-ceremony','bhoomi-puja','office-shop-opening-puja',
                    'vehicle-puja','birthday-puja','engagement-ceremony','hindu-marriage-ceremony','godh-bharai',
                    'pre-wedding-haldi-puja','marriage-anniversary-puja','kaal-sarp-dosh-puja','shani-shanti-puja',
                    'hanuman-chalisa-path','aksharabhyasam'))                          as new_puja_slugs_taken_0,
  (to_regclass('public.cities') is null and to_regclass('public.payments') is null
   and to_regclass('public.puja_packages') is null)                                   as new_tables_absent_true,
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'bookings' and column_name = 'rejection_reason') as booking_requests_live_true;

-- Row counts to compare after the run (should be unchanged, except pujas +16):
select (select count(*) from public.bookings)      as bookings,
       (select count(*) from public.profiles)      as profiles,
       (select count(*) from public.pandits)       as pandits,
       (select count(*) from public.pujas)         as pujas,
       (select count(*) from public.puja_pandits)  as puja_pandits,
       (select count(*) from public.reviews)       as reviews,
       (select count(*) from public.notifications) as notifications;

-- B. POST-RUN CHECK (in addition to the VERIFY block above).
select
  (select online_payments_enabled from public.pricing_settings)                       as online_payments_false,
  (select platform_fee_flat + platform_fee_percent + tax_percent from public.pricing_settings) as fees_and_tax_0,
  (select count(*) from public.cancellation_rules)                                    as cancellation_rules_5,
  (select count(*) from public.bookings
     where package_id is not null or city_id is not null or amount_paid <> 0)         as legacy_bookings_touched_0,
  (select count(*) from pg_policies where schemaname = 'public'
     and tablename in ('profiles','categories','pujas','pandits','puja_pandits','bookings','reviews',
                       'notifications','samagri_categories','samagri_products','samagri_orders',
                       'samagri_order_items','pandit_weekly_availability','pandit_blocked_dates',
                       'pandit_verification_events'))                                 as existing_policies_44,
  (select count(*) from pg_trigger where tgrelid = 'public.bookings'::regclass and not tgisinternal) as booking_triggers_5,
  has_function_privilege('anon',          'public.pujanow_record_payment(text,text)', 'execute')         as anon_record_payment_false,
  has_function_privilege('authenticated', 'public.pujanow_record_payment(text,text)', 'execute')         as auth_record_payment_false,
  has_function_privilege('authenticated', 'public.pujanow_record_payment_failure(text,text)', 'execute') as auth_record_failure_false,
  has_table_privilege('authenticated', 'public.payments', 'insert')                    as auth_insert_payments_false,
  has_table_privilege('anon', 'public.payments', 'select')                             as anon_select_payments_false,
  (select count(*) from public.pujas where is_active
     and not exists (select 1 from public.puja_packages k where k.puja_id = pujas.id and k.is_active)) as active_without_package_0;

-- Which pujas moved category, and which old categories were hidden:
select p.slug, c.slug as category from public.pujas p join public.categories c on c.id = p.category_id order by c.slug, p.slug;
select slug, is_active from public.categories order by sort_order, slug;
================================================================================
*/
