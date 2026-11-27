-- DO NOT RUN. Written for a schema (pandits, categories, cities, ...) that the live
-- database does not have. It will be replaced by a migration based on
-- supabase/manual/live_schema_snapshot.json (see supabase/manual/inspect_live_schema.sql).
/*
================================================================================
 PujaNow: Puja guides, samagri checklist links, date availability, categories
 and cities for local pages. ADDITIVE migration.
================================================================================
 Status: PROPOSED. Review before running.
 Run in Supabase Dashboard > SQL Editor, whole file, as role "postgres".
 Requires (in order): pujanow_safe_schema.sql, 20261115120000_pandit_management.sql,
 20261116120000_booking_requests.sql, 20261118120000_marketplace_core.sql.

 What this adds
   1. pujas: significance (text), ritual_steps (jsonb list of {title, description}),
      faqs (jsonb list of {question, answer}), occasions (text[] used by search).
      Shapes and lengths are validated by CHECK constraints.
      Guide content is written for the 12 original pujas ONLY where the guide is
      still empty, so anything an admin has written is never overwritten.
   2. puja_samagri_products: links a puja's checklist items to real samagri store
      products (public read for active pujas/products, admin write). Seeded for
      the 12 original pujas using the existing product slugs; links to missing
      products are skipped.
   3. Categories: Shiva Puja, Graha Shanti and Havan. Rudrabhishek and Maha
      Mrityunjaya Jaap move to Shiva Puja; Navagraha, Kaal Sarp and Shani Shanti
      move to Graha Shanti, but only if they are still in "Health, Shanti and Dosha"
      (an admin's own changes are kept). Two display names are refined only if
      unchanged. Two draft Havan pujas are added (inactive, no price).
   4. Cities: Greater Noida, Ghaziabad, Faridabad (for the local pages). Existing
      pandits whose own location names these cities are linked to them.
   5. pujanow_pandits_available_on(date, city): read-only list of verified pandit
      ids who work that weekday (or have not published hours yet), are not on a
      day off, are taking bookings and (optionally) serve the city. Exposes ids only.

 What this does NOT do
   - no DROP / TRUNCATE / DELETE, no column type changes
   - no existing policy is removed or widened; no booking, price or payment data changes

 Idempotent: safe to run more than once. One transaction.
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
      from unnest(array['pujas','categories','cities','pandits','pandit_service_cities','samagri_products',
                        'pandit_weekly_availability','pandit_blocked_dates','puja_pandits']) t
     where to_regclass('public.' || t) is null
    union all
    select 'function public.' || f
      from unnest(array['pujanow_is_admin','pujanow_set_updated_at']) f
     where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                        where n.nspname = 'public' and p.proname = f)
  ) s;
  if v_missing is not null then
    raise exception 'Guides migration aborted, missing: % (run 20261118120000_marketplace_core.sql first). Nothing was changed.', v_missing;
  end if;
  if to_regclass('public.puja_samagri_products') is not null and not exists (
       select 1 from information_schema.columns where table_schema = 'public'
          and table_name = 'puja_samagri_products' and column_name = 'item_label') then
    raise exception 'public.puja_samagri_products exists but is not the PujaNow table. Nothing was changed.';
  end if;
end $$;


-- ============================================================================
-- 1. PUJA GUIDE COLUMNS
-- ============================================================================
-- True when p is a JSON array (max p_max items) of objects whose p_k1 / p_k2 values
-- are non-empty strings of sensible length.
create or replace function public.pujanow_valid_guide_list(p jsonb, p_k1 text, p_k2 text, p_max int)
returns boolean language sql immutable as $$
  select p is not null and jsonb_typeof(p) = 'array' and jsonb_array_length(p) <= p_max
     and not exists (
       select 1 from jsonb_array_elements(p) e
        where jsonb_typeof(e) <> 'object'
           or jsonb_typeof(e -> p_k1) is distinct from 'string'
           or jsonb_typeof(e -> p_k2) is distinct from 'string'
           or char_length(btrim(e ->> p_k1)) not between 2 and 200
           or char_length(btrim(e ->> p_k2)) not between 2 and 1500);
$$;

alter table public.pujas
  add column if not exists significance text
      constraint pujas_significance_len check (significance is null or char_length(significance) <= 2000),
  add column if not exists ritual_steps jsonb not null default '[]'::jsonb
      constraint pujas_ritual_steps_shape check (public.pujanow_valid_guide_list(ritual_steps, 'title', 'description', 20)),
  add column if not exists faqs jsonb not null default '[]'::jsonb
      constraint pujas_faqs_shape check (public.pujanow_valid_guide_list(faqs, 'question', 'answer', 20)),
  add column if not exists occasions text[] not null default '{}'
      constraint pujas_occasions_len check (cardinality(occasions) <= 30);

-- Write guide content only where the guide is still empty.
update public.pujas p
   set significance = g.significance, ritual_steps = g.steps, faqs = g.faqs,
       occasions = case when cardinality(p.occasions) = 0 then g.occasions else p.occasions end
  from (values
  ('lakshmi-puja',
   'Goddess Lakshmi is honoured as the source of wealth, well-being and auspiciousness. Families perform her puja to give thanks for what they have and to begin a new venture or financial year on a sacred note. Fridays and full-moon days are traditionally associated with her worship.',
   $j$[{"title":"Sankalp and Ganesh Puja","description":"The family states its intention with names and gotra, and Lord Ganesha is worshipped first so the ritual proceeds without obstacles."},
       {"title":"Kalash Sthapana","description":"A kalash with water, mango leaves and a coconut is established as the seat of divine presence."},
       {"title":"Lakshmi Avahan","description":"Goddess Lakshmi is invited into the idol or image with mantras."},
       {"title":"Shodashopachar Puja","description":"Sixteen traditional offerings are made, including water, flowers, kumkum, incense, a lamp and naivedya."},
       {"title":"Stotra Recitation","description":"Shri Suktam or the 108 names of Lakshmi are recited."},
       {"title":"Aarti and Prasad","description":"Aarti is performed with camphor and ghee lamps, followed by pushpanjali and distribution of prasad."}]$j$::jsonb,
   $j$[{"question":"When is Lakshmi Puja usually performed?","answer":"Many families perform it on Fridays, on Purnima (full moon), at the start of a business or financial year, and on Diwali night. Your pandit can suggest a muhurat for your chosen date."},
       {"question":"Do I need an idol of Goddess Lakshmi?","answer":"An idol or a framed image works equally well. If you do not have one, you can add one from the samagri checklist on this page."},
       {"question":"How is this different from Diwali Lakshmi Puja?","answer":"The core rituals are similar. Diwali Lakshmi Puja is performed on the Amavasya night of Kartik within a specific evening muhurat and usually includes Ganesh and Kuber worship and the lighting of diyas."}]$j$::jsonb,
   array['friday','purnima','full moon','prosperity','wealth','new business','financial year','diwali']),

  ('ganesh-puja',
   'Lord Ganesha is worshipped first in almost every Hindu ceremony as Vighnaharta, the remover of obstacles, and as the giver of wisdom. A dedicated Ganesh Puja is a common way to begin anything new, from a business or job to studies or a journey.',
   $j$[{"title":"Achaman and Sankalp","description":"Purification with water and a statement of intention for the family."},
       {"title":"Ganesh Sthapana","description":"The idol is placed on a clean seat and invited with Ganapati mantras."},
       {"title":"Shodashopachar with Durva","description":"Sixteen offerings are made, including durva grass, red flowers, sindoor and modak, which are traditionally dear to Ganesha."},
       {"title":"Ganapati Stotra","description":"The Ganapati Atharvashirsha or the 108 names of Ganesha are recited."},
       {"title":"Aarti","description":"Aarti is sung with the family, followed by prayers for the task ahead."},
       {"title":"Prasad","description":"Modak or laddoo is offered and shared as prasad."}]$j$::jsonb,
   $j$[{"question":"When should Ganesh Puja be done?","answer":"Wednesdays and Chaturthi tithis are traditional, and many families perform it before a new venture, a new job, exams, a journey or bringing home a new vehicle."},
       {"question":"Why are durva grass and modak offered?","answer":"Both are traditional offerings associated with Lord Ganesha in the Puranas and in household practice across India."},
       {"question":"Can Ganesh Puja be combined with another ceremony?","answer":"Yes. Ganesh worship is the opening step of most pujas. If you are booking a larger ceremony, mention it in your ritual requirements and the pandit will include it."}]$j$::jsonb,
   array['new venture','new business','new job','exams','wednesday','chaturthi','ganesh chaturthi','obstacles','new vehicle','beginning']),

  ('satyanarayan-katha',
   'Satyanarayan Puja honours Lord Vishnu as the embodiment of truth. It is performed to give thanks after a wish is fulfilled and to bless milestones such as a marriage, a new home or a new job. The five-chapter katha recounts the blessings received by those who kept the vrat with sincerity.',
   $j$[{"title":"Sankalp and Ganesh Puja","description":"The family states the purpose of the puja and worships Lord Ganesha."},
       {"title":"Kalash and Navagraha Invocation","description":"The kalash is established and the nine grahas are invoked for a balanced, auspicious setting."},
       {"title":"Satyanarayan Puja","description":"Lord Vishnu as Satyanarayan is worshipped with tulsi, yellow flowers, panchamrit and fruit."},
       {"title":"Katha","description":"The pandit narrates the five chapters of the Satyanarayan Katha while the family listens."},
       {"title":"Havan and Aarti","description":"A short havan may be performed, followed by aarti."},
       {"title":"Prasad","description":"Sheera or panjiri with banana, together with panchamrit, is offered and shared with everyone present."}]$j$::jsonb,
   $j$[{"question":"When is Satyanarayan Puja performed?","answer":"Purnima (full moon) is the most common day. It is also performed after a marriage, housewarming, birth, a new job or any wish that has been fulfilled."},
       {"question":"What prasad is prepared?","answer":"Traditionally sheera or panjiri made with semolina or wheat flour, ghee, sugar and banana, along with panchamrit. Your pandit will share the exact list."},
       {"question":"Can family members take part?","answer":"Yes. The pandit leads the puja and narrates the katha, and family members take part in the offerings, listen to the katha and join the aarti."}]$j$::jsonb,
   array['purnima','full moon','housewarming','new home','marriage','anniversary','gratitude','new job','birthday','vrat']),

  ('rudrabhishek',
   'Rudrabhishek is the ritual bathing of the Shiva Linga while the Shri Rudram from the Yajurveda is chanted. It is one of the most revered forms of Shiva worship and is performed for peace, health and the removal of negativity, especially on Mondays, in the month of Shravan and on Mahashivratri.',
   $j$[{"title":"Sankalp and Ganesh Puja","description":"The family states its intention and Lord Ganesha is worshipped first."},
       {"title":"Shiva Linga Sthapana","description":"The Shiva Linga is placed in a vessel and Lord Shiva is invoked."},
       {"title":"Abhishek with Rudram","description":"Water, milk, curd, honey, ghee and sugar are poured over the linga while Shri Rudram is chanted."},
       {"title":"Shringar","description":"The linga is adorned with bilva leaves, white flowers, sandalwood and bhasma."},
       {"title":"Aarti","description":"Aarti is performed and Shiva mantras are chanted together."},
       {"title":"Prasad","description":"The abhishek water and prasad are shared with the family."}]$j$::jsonb,
   $j$[{"question":"When is the best time for Rudrabhishek?","answer":"Mondays, Pradosh, the month of Shravan (Sawan) and Mahashivratri are considered especially auspicious. It can be performed on any day with a suitable muhurat."},
       {"question":"Do I need my own Shiva Linga?","answer":"A small linga is used for the abhishek. If you do not have one, mention it when booking and the pandit will advise you."},
       {"question":"How long does the chanting take?","answer":"It depends on how many times Rudram is recited. The duration shown is for a standard home Rudrabhishek; longer forms such as Laghu Rudra need more time and more pandits."}]$j$::jsonb,
   array['monday','shravan','sawan','mahashivratri','pradosh','shiva','health','peace','negativity']),

  ('navagraha-shanti-puja',
   'In Vedic astrology the nine grahas, Surya, Chandra, Mangal, Budh, Guru, Shukra, Shani, Rahu and Ketu, are believed to shape the course of life. Navagraha Shanti Puja propitiates all nine together and is often performed when a horoscope shows an affliction or at the start of a new planetary period.',
   $j$[{"title":"Sankalp with Birth Details","description":"The intention is stated with the name, gotra and, where available, birth details of the person."},
       {"title":"Ganesh Puja and Kalash","description":"Lord Ganesha is worshipped and the kalash is established."},
       {"title":"Navagraha Mandal","description":"A mandal for the nine grahas is prepared with nine grains and nine colours of cloth."},
       {"title":"Graha Mantra Jaap","description":"The beej mantra of each graha is chanted."},
       {"title":"Navagraha Havan","description":"Offerings are made into the sacred fire with the samidha associated with each graha."},
       {"title":"Purnahuti and Daan","description":"The havan concludes with a final offering, aarti and charity as advised by the pandit."}]$j$::jsonb,
   $j$[{"question":"Do I need my horoscope for this puja?","answer":"It helps if you share the birth date, time and place of the person, but it is not required. The puja can be performed for general planetary peace."},
       {"question":"What is offered for each graha?","answer":"Each graha has a traditional grain, colour and type of samidha (wood) used in the havan. Your pandit prepares the mandal accordingly."},
       {"question":"Is a havan included?","answer":"A havan is part of the traditional Navagraha Shanti. Check the package details on this page to see exactly what each package includes."}]$j$::jsonb,
   array['graha dosha','horoscope','kundli','dasha','planets','astrology','career','obstacles','navagraha']),

  ('sundarkand-path',
   'Sundarkand is the fifth book of Goswami Tulsidas''s Ramcharitmanas and narrates Lord Hanuman''s journey to Lanka in search of Sita. Its recitation is cherished for the courage, devotion and protection it invokes, and it is often held on Tuesdays and Saturdays or before an important undertaking.',
   $j$[{"title":"Sankalp and Ganesh Puja","description":"The family states its intention and worships Lord Ganesha."},
       {"title":"Ram Darbar and Hanuman Puja","description":"Lord Rama, Sita, Lakshmana and Hanuman are worshipped with sindoor, red flowers and a ghee lamp."},
       {"title":"Sundarkand Recitation","description":"The dohas and chaupais of Sundarkand are recited, often with music and bhajans."},
       {"title":"Hanuman Chalisa","description":"The Hanuman Chalisa is recited together by everyone present."},
       {"title":"Aarti","description":"Aarti of Lord Hanuman and Lord Rama is sung."},
       {"title":"Prasad","description":"Boondi, laddoo or gur-chana is offered and distributed."}]$j$::jsonb,
   $j$[{"question":"How long does Sundarkand Path take?","answer":"Usually two to three hours, depending on the pace of recitation and whether bhajans are included."},
       {"question":"Which day is best?","answer":"Tuesdays and Saturdays are traditionally associated with Lord Hanuman, but the path can be held on any day."},
       {"question":"Can family members recite along?","answer":"Yes, and many families do. The pandit leads the recitation and everyone can follow along from the Ramcharitmanas."}]$j$::jsonb,
   array['tuesday','saturday','hanuman','courage','protection','obstacles','new home','exams','fear']),

  ('griha-pravesh-puja',
   'Griha Pravesh marks a family''s first formal entry into a new home. Performed at an auspicious muhurat, it purifies the space, honours the Vastu Purusha and the deities of the directions, and welcomes prosperity and peace before the family begins living there.',
   $j$[{"title":"Dwar Puja and Entry","description":"The threshold is worshipped and the family enters with a kalash at the chosen muhurat."},
       {"title":"Ganesh Puja and Punyahavachan","description":"Lord Ganesha is worshipped and the home is purified with sanctified water."},
       {"title":"Vastu and Navagraha Puja","description":"The Vastu Purusha and the nine grahas are worshipped for harmony in the home."},
       {"title":"Havan","description":"A havan is performed to purify the atmosphere of the new home."},
       {"title":"Boiling Milk","description":"Milk is boiled in the new kitchen until it overflows, a traditional sign of abundance."},
       {"title":"Aarti and Prasad","description":"Aarti is performed and prasad is shared with family and guests."}]$j$::jsonb,
   $j$[{"question":"Do I need a muhurat for Griha Pravesh?","answer":"Yes, families traditionally choose a date and time from the panchang. Add your preferred muhurat when booking, or ask the pandit to suggest one."},
       {"question":"Should the house be empty?","answer":"Many families perform the puja before moving in or before the main furniture arrives. The pandit can adapt the ritual if you have already moved in."},
       {"question":"Is it done for rented homes too?","answer":"Yes. Many families perform a simpler Griha Pravesh or Vastu Shanti when moving into a rented home."}]$j$::jsonb,
   array['new home','housewarming','griha pravesh','new flat','new house','moving','property']),

  ('vastu-shanti-puja',
   'Vastu Shanti honours the Vastu Purusha and the deities of the eight directions to restore harmony in a home or workplace. It is commonly performed with Griha Pravesh, after renovations, or when a family feels the space needs to be set right.',
   $j$[{"title":"Sankalp and Ganesh Puja","description":"The intention is stated for the property and Lord Ganesha is worshipped."},
       {"title":"Kalash Sthapana","description":"The kalash is established as the seat of the deities."},
       {"title":"Vastu Purusha Mandal","description":"The Vastu mandal is drawn and the Vastu Purusha is worshipped."},
       {"title":"Dikpal and Navagraha Puja","description":"The guardians of the directions and the nine grahas are invoked."},
       {"title":"Vastu Havan","description":"Offerings are made into the sacred fire for peace in the property."},
       {"title":"Purnahuti","description":"The ritual concludes with the final offering, aarti and the placing of sanctified water or a yantra."}]$j$::jsonb,
   $j$[{"question":"Can Vastu Shanti be done in an office or shop?","answer":"Yes. It is performed for homes, offices, shops and factories."},
       {"question":"Does it require structural changes?","answer":"No. Vastu Shanti is a ritual. It does not involve construction or changes to the building."},
       {"question":"Can it be combined with Griha Pravesh?","answer":"Yes, the two are often performed together. Mention it in your ritual requirements when booking."}]$j$::jsonb,
   array['vastu','vastu dosh','new home','renovation','office','shop','property','factory']),

  ('maha-mrityunjaya-jaap',
   'The Maha Mrityunjaya mantra, found in the Rigveda (7.59.12), is addressed to Lord Shiva as Tryambaka. Its jaap is undertaken for healing, protection and long life, often for a family member who is unwell or facing a difficult period.',
   $j$[{"title":"Sankalp in the Person's Name","description":"The intention is stated with the name and gotra of the person for whom the jaap is done."},
       {"title":"Ganesh and Shiva Puja","description":"Lord Ganesha and Lord Shiva are worshipped."},
       {"title":"Mantra Jaap","description":"The mantra is chanted on a rudraksha mala for the number of repetitions in your package."},
       {"title":"Abhishek","description":"The Shiva Linga is bathed with water and milk."},
       {"title":"Havan","description":"A havan is performed, traditionally with a tenth of the jaap count as offerings."},
       {"title":"Aarti","description":"The jaap concludes with aarti and prayers for the person's well-being."}]$j$::jsonb,
   $j$[{"question":"Can the jaap be done for someone who cannot attend?","answer":"Yes. The sankalp is taken in their name with their gotra, and a family member can sit for the puja on their behalf."},
       {"question":"How many times is the mantra chanted?","answer":"It depends on the package. Larger counts such as 11,000 or 1,25,000 repetitions are spread over several days or several pandits."},
       {"question":"Is this a substitute for medical treatment?","answer":"No. Families perform the jaap as a spiritual practice alongside medical care, never instead of it."}]$j$::jsonb,
   array['health','illness','recovery','longevity','surgery','protection','shiva','monday']),

  ('durga-puja',
   'Goddess Durga is worshipped as Shakti, the protective divine mother who overcomes adversity. Home Durga Puja is performed especially during Chaitra and Sharad Navratri and on Ashtami, as well as whenever a family seeks strength and protection.',
   $j$[{"title":"Sankalp and Ganesh Puja","description":"The family states its intention and Lord Ganesha is worshipped."},
       {"title":"Kalash Sthapana","description":"The kalash is established, often with barley sown alongside during Navratri."},
       {"title":"Durga Avahan and Shodashopachar","description":"The Goddess is invoked and worshipped with red flowers, sindoor, chunari and sixteen offerings."},
       {"title":"Durga Saptashati Path","description":"Selected chapters or the full Durga Saptashati are recited."},
       {"title":"Havan","description":"A havan may be performed, particularly on Ashtami or Navami."},
       {"title":"Aarti and Prasad","description":"Aarti is sung and prasad is distributed. During Navratri, kanya pujan may follow."}]$j$::jsonb,
   $j$[{"question":"When is Durga Puja performed at home?","answer":"Most often during Chaitra and Sharad Navratri, especially on Ashtami and Navami, and also on Fridays or whenever a family seeks the Goddess's protection."},
       {"question":"Can kanya pujan be included?","answer":"Yes. Mention it in your ritual requirements and the pandit will include it, usually on Ashtami or Navami."},
       {"question":"Is this the same as the Durga Puja festival?","answer":"The five-day festival celebrated in pandals, especially in Bengal, is a community celebration. This is a home puja; choose your regional tradition when booking so the pandit follows your customs."}]$j$::jsonb,
   array['navratri','ashtami','navami','durga','shakti','protection','strength','friday']),

  ('saraswati-puja',
   'Goddess Saraswati presides over knowledge, speech, music and the arts. Her puja is most associated with Vasant Panchami, and families also perform it at the start of an academic year, before examinations, or when a child begins learning music or writing.',
   $j$[{"title":"Sankalp and Ganesh Puja","description":"The intention is stated and Lord Ganesha is worshipped."},
       {"title":"Saraswati Avahan","description":"The Goddess is invited into the idol or image with mantras."},
       {"title":"Offerings","description":"White and yellow flowers, yellow cloth, fruit and sweets are offered."},
       {"title":"Blessing of Books and Instruments","description":"Books, pens and musical instruments are placed before the Goddess for her blessing."},
       {"title":"Saraswati Vandana","description":"The Saraswati Vandana and mantras are recited, often with the children."},
       {"title":"Aarti and Prasad","description":"Aarti is performed and prasad is shared."}]$j$::jsonb,
   $j$[{"question":"When is Saraswati Puja performed?","answer":"Vasant (Basant) Panchami is the main day. Many families also perform it at the start of the school year or before examinations."},
       {"question":"Can children take part?","answer":"Yes, and they are encouraged to. Children place their books and instruments for blessing and join the vandana."},
       {"question":"Is this the same as the first-letters ceremony?","answer":"No. The first-letters ceremony for a young child (Vidyarambham or Aksharabhyasam) is a separate sanskar, listed separately in our catalogue."}]$j$::jsonb,
   array['vasant panchami','basant panchami','exams','students','education','music','arts','school','learning']),

  ('diwali-lakshmi-puja',
   'On the Amavasya night of Kartik, homes are lit with diyas to welcome Goddess Lakshmi. Diwali Lakshmi Puja is performed within the evening muhurat together with Lord Ganesha and Kuber, and businesses traditionally worship their new account books at the same time.',
   $j$[{"title":"Preparation","description":"The home is cleaned, rangoli is drawn and diyas are arranged before the muhurat."},
       {"title":"Sankalp and Ganesh Puja","description":"The family states its intention and Lord Ganesha is worshipped."},
       {"title":"Kalash Sthapana","description":"The kalash is established beside the Lakshmi and Ganesh idols."},
       {"title":"Lakshmi, Ganesh and Kuber Puja","description":"The deities are worshipped with flowers, sweets, coins and sixteen offerings."},
       {"title":"Account Book Puja","description":"For business families, new account books are worshipped and the first entry is made."},
       {"title":"Aarti and Deepdaan","description":"Aarti is performed and diyas are lit throughout the home."}]$j$::jsonb,
   $j$[{"question":"What is the muhurat for Diwali Lakshmi Puja?","answer":"It is usually performed during Pradosh Kaal on the evening of Diwali. The exact time changes every year and by city, so your pandit will confirm it."},
       {"question":"Should I book early?","answer":"Yes. Pandits are in very high demand on Diwali evening, so booking several days in advance is recommended."},
       {"question":"Can the puja be held at my shop or office?","answer":"Yes. Add the address of your shop or office and mention the account book puja in your ritual requirements."}]$j$::jsonb,
   array['diwali','deepavali','dhanteras','amavasya','account books','business','prosperity','lakshmi'])
  ) as g(slug, significance, steps, faqs, occasions)
 where p.slug = g.slug
   and jsonb_array_length(p.ritual_steps) = 0;


-- ============================================================================
-- 2. CATEGORIES
-- ============================================================================
insert into public.categories (name, slug, description, icon, sort_order) values
  ('Shiva Puja',   'shiva-puja',   'Abhishek, jaap and worship of Lord Shiva',                     'Moon',  15),
  ('Graha Shanti', 'graha-shanti', 'Pujas to propitiate the nine grahas and ease planetary doshas', 'Orbit', 16),
  ('Havan',        'havan',        'Fire rituals performed with Vedic mantras and offerings',      'Flame', 17)
on conflict (slug) do nothing;

-- Daily Puja used the flame icon; Havan takes it, Daily Puja gets the sun.
update public.categories set icon = 'Sun' where slug = 'daily-puja' and icon = 'Flame';
-- Refine two names, only if nobody has renamed them since.
update public.categories set name = 'Griha Pravesh and Home'     where slug = 'griha-home'           and name = 'Griha and Home Ceremonies';
update public.categories set name = 'Marriage and Life Sanskars' where slug = 'marriage-life-events' and name = 'Marriage and Life Events';

update public.pujas pj
   set category_id = c.id
  from (values
    ('rudrabhishek',          'shiva-puja'),
    ('maha-mrityunjaya-jaap', 'shiva-puja'),
    ('navagraha-shanti-puja', 'graha-shanti'),
    ('kaal-sarp-dosh-puja',   'graha-shanti'),
    ('shani-shanti-puja',     'graha-shanti')
  ) as m(puja_slug, cat_slug)
  join public.categories c on c.slug = m.cat_slug
 where pj.slug = m.puja_slug
   and pj.category_id in (select id from public.categories where slug = 'health-shanti-dosha');

-- Two havan services as drafts: inactive and unpriced until an admin adds packages.
insert into public.pujas (name, slug, description, short_description, category_id, starting_price, duration_mins,
                          benefits, samagri_items, is_featured, is_active)
select v.name, v.slug, v.description, v.short_description, c.id, 0, v.duration, v.benefits, v.samagri, false, false
from (values
  ('Ganapati Havan', 'ganapati-havan',
   'A havan dedicated to Lord Ganesha in which offerings of modak, durva and ghee are made into the sacred fire with Ganapati mantras. It is often performed before a major undertaking or as the opening of a larger ceremony.',
   'Fire ritual to Lord Ganesha before new beginnings', 120,
   array['Auspicious start to a new undertaking'], array['Havan kund','Samidha','Ghee','Havan samagri','Durva grass','Modak']),
  ('Navagraha Havan', 'navagraha-havan',
   'A havan for the nine grahas in which the samidha and grains associated with each planet are offered into the fire with their mantras.',
   'Fire ritual for the nine grahas', 150,
   array['Traditional remedy for planetary afflictions'], array['Havan kund','Nine types of samidha','Nine grains','Ghee','Havan samagri'])
) as v(name, slug, description, short_description, duration, benefits, samagri)
join public.categories c on c.slug = 'havan'
on conflict (slug) do nothing;


-- ============================================================================
-- 3. CITIES FOR LOCAL PAGES
-- ============================================================================
insert into public.cities (name, slug, state, latitude, longitude, is_popular, sort_order) values
  ('Greater Noida', 'greater-noida', 'Uttar Pradesh', 28.47440, 77.50400, false, 20),
  ('Ghaziabad',     'ghaziabad',     'Uttar Pradesh', 28.66920, 77.45380, false, 20),
  ('Faridabad',     'faridabad',     'Haryana',       28.40890, 77.31780, false, 20)
on conflict (slug) do nothing;

-- Link pandits whose own location text names one of these cities.
insert into public.pandit_service_cities (pandit_id, city_id)
select p.id, c.id
  from public.pandits p
  join public.cities c on c.slug in ('greater-noida', 'ghaziabad', 'faridabad')
   and p.location ~* ('(^|[^a-z])' || c.name || '([^a-z]|$)')
on conflict (pandit_id, city_id) do nothing;


-- ============================================================================
-- 4. SAMAGRI CHECKLIST -> STORE PRODUCTS
-- ============================================================================
create table if not exists public.puja_samagri_products (
  id          uuid primary key default gen_random_uuid(),
  puja_id     uuid not null references public.pujas(id) on delete cascade,
  product_id  uuid not null references public.samagri_products(id) on delete cascade,
  item_label  text not null check (char_length(item_label) between 2 and 120),  -- the checklist line it covers
  quantity    int  not null default 1 check (quantity between 1 and 20),
  sort_order  int  not null default 0,
  created_at  timestamptz not null default now(),
  constraint puja_samagri_products_unique unique (puja_id, product_id)
);
create index if not exists idx_puja_samagri_products_puja on public.puja_samagri_products(puja_id, sort_order);

insert into public.puja_samagri_products (puja_id, product_id, item_label, quantity, sort_order)
select pj.id, sp.id, m.label, m.qty, m.ord
  from (values
    ('lakshmi-puja', 'brass-lakshmi-idol-6',      'Goddess Lakshmi idol',        1, 1),
    ('lakshmi-puja', 'mixed-flower-puja-set',     'Red and yellow flowers',      1, 2),
    ('lakshmi-puja', 'mogra-incense-sticks-100',  'Incense sticks',              1, 3),
    ('lakshmi-puja', 'camphor-tablets-100g',      'Camphor',                     1, 4),
    ('lakshmi-puja', 'brass-puja-thali-7',        'Puja thali',                  1, 5),
    ('ganesh-puja', 'ganesh-murti-prasad-plate',  'Ganesh idol',                 1, 1),
    ('ganesh-puja', 'mixed-flower-puja-set',      'Red flowers',                 1, 2),
    ('ganesh-puja', 'mogra-incense-sticks-100',   'Incense sticks',              1, 3),
    ('ganesh-puja', 'camphor-tablets-100g',       'Camphor',                     1, 4),
    ('satyanarayan-katha', 'mixed-flower-puja-set', 'Yellow flowers',            1, 1),
    ('satyanarayan-katha', 'mogra-incense-sticks-100', 'Incense sticks',         1, 2),
    ('satyanarayan-katha', 'brass-puja-thali-7',  'Puja thali',                  1, 3),
    ('rudrabhishek', 'rudraksha-mala-108',        'Rudraksha',                   1, 1),
    ('rudrabhishek', 'mixed-flower-puja-set',     'White flowers',               1, 2),
    ('rudrabhishek', 'mogra-incense-sticks-100',  'Incense sticks',              1, 3),
    ('rudrabhishek', 'camphor-tablets-100g',      'Camphor',                     1, 4),
    ('navagraha-shanti-puja', 'mixed-flower-puja-set', 'Flowers and fruits',     1, 1),
    ('navagraha-shanti-puja', 'mogra-incense-sticks-100', 'Incense sticks',      1, 2),
    ('navagraha-shanti-puja', 'camphor-tablets-100g', 'Camphor',                 1, 3),
    ('sundarkand-path', 'brass-diya-stand',       'Ghee lamp',                   1, 1),
    ('sundarkand-path', 'mixed-flower-puja-set',  'Red flowers',                 1, 2),
    ('sundarkand-path', 'mogra-incense-sticks-100', 'Incense sticks',            1, 3),
    ('griha-pravesh-puja', 'marigold-garland-3ft', 'Flowers and garlands',       2, 1),
    ('griha-pravesh-puja', 'set-12-clay-diyas',   'Diyas',                       1, 2),
    ('griha-pravesh-puja', 'mogra-incense-sticks-100', 'Incense sticks',         1, 3),
    ('griha-pravesh-puja', 'brass-puja-thali-7',  'Puja thali',                  1, 4),
    ('vastu-shanti-puja', 'marigold-garland-3ft', 'Flowers and garlands',        1, 1),
    ('vastu-shanti-puja', 'camphor-tablets-100g', 'Ghee and camphor',            1, 2),
    ('vastu-shanti-puja', 'mogra-incense-sticks-100', 'Incense sticks',          1, 3),
    ('maha-mrityunjaya-jaap', 'rudraksha-mala-108', 'Rudraksha mala',            1, 1),
    ('maha-mrityunjaya-jaap', 'camphor-tablets-100g', 'Ghee and camphor',        1, 2),
    ('maha-mrityunjaya-jaap', 'mogra-incense-sticks-100', 'Incense sticks',      1, 3),
    ('durga-puja', 'marigold-garland-3ft',        'Red flowers and garlands',    1, 1),
    ('durga-puja', 'mogra-incense-sticks-100',    'Incense sticks',              1, 2),
    ('durga-puja', 'camphor-tablets-100g',        'Camphor and ghee',            1, 3),
    ('saraswati-puja', 'mixed-flower-puja-set',   'White flowers',               1, 1),
    ('saraswati-puja', 'mogra-incense-sticks-100', 'Incense sticks',             1, 2),
    ('saraswati-puja', 'camphor-tablets-100g',    'Camphor',                     1, 3),
    ('diwali-lakshmi-puja', 'brass-lakshmi-idol-6', 'Lakshmi idol',              1, 1),
    ('diwali-lakshmi-puja', 'ganesh-murti-prasad-plate', 'Ganesh idol',          1, 2),
    ('diwali-lakshmi-puja', 'set-12-clay-diyas',  'Diya and candles',            2, 3),
    ('diwali-lakshmi-puja', 'marigold-garland-3ft', 'Flowers and garlands',      2, 4),
    ('diwali-lakshmi-puja', 'mogra-incense-sticks-100', 'Incense sticks',        1, 5),
    ('diwali-lakshmi-puja', 'camphor-tablets-100g', 'Camphor and ghee',          1, 6)
  ) as m(puja_slug, product_slug, label, qty, ord)
  join public.pujas pj on pj.slug = m.puja_slug
  join public.samagri_products sp on sp.slug = m.product_slug
on conflict (puja_id, product_id) do nothing;


-- ============================================================================
-- 5. "FREE ON THIS DATE" (read-only, ids only)
-- ============================================================================
create or replace function public.pujanow_pandits_available_on(p_date date, p_city_id uuid default null)
returns setof uuid
language sql stable security definer set search_path = public
as $$
  select p.id
    from public.pandits p
   where p.verification_status = 'verified'
     and p.is_available
     and p_date between (now() at time zone 'Asia/Kolkata')::date and (now() at time zone 'Asia/Kolkata')::date + 365
     and not exists (select 1 from public.pandit_blocked_dates b where b.pandit_id = p.id and b.blocked_date = p_date)
     and (not exists (select 1 from public.pandit_weekly_availability w where w.pandit_id = p.id)
          or exists (select 1 from public.pandit_weekly_availability w
                      where w.pandit_id = p.id and w.weekday = extract(dow from p_date)))
     and (p_city_id is null
          or exists (select 1 from public.pandit_service_cities s where s.pandit_id = p.id and s.city_id = p_city_id));
$$;
revoke all on function public.pujanow_pandits_available_on(date, uuid) from public;
grant execute on function public.pujanow_pandits_available_on(date, uuid) to anon, authenticated;


-- ============================================================================
-- 6. PRIVILEGES + RLS for the new table
-- ============================================================================
revoke all on table public.puja_samagri_products from anon, authenticated;
grant select on public.puja_samagri_products to anon, authenticated;
grant insert, update, delete on public.puja_samagri_products to authenticated;   -- RLS: admins only
alter table public.puja_samagri_products enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'puja_samagri_products'
                  and policyname = 'pn_puja_samagri_products_select') then
    create policy pn_puja_samagri_products_select on public.puja_samagri_products for select to anon, authenticated
      using (public.pujanow_is_admin()
             or (exists (select 1 from public.pujas p where p.id = puja_samagri_products.puja_id and p.is_active)
                 and exists (select 1 from public.samagri_products s where s.id = puja_samagri_products.product_id and s.is_active)));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'puja_samagri_products'
                  and policyname = 'pn_puja_samagri_products_admin_write') then
    create policy pn_puja_samagri_products_admin_write on public.puja_samagri_products for all to authenticated
      using (public.pujanow_is_admin()) with check (public.pujanow_is_admin());
  end if;
end $$;

commit;


/*
================================================================================
 OPTIONAL, REVIEW FIRST (not run by this file)
================================================================================
 The original seed (20261112120349_seed_pujanow_catalog.sql) inserted 6 DEMO
 pandits (ids a0000001-... to a0000006-..., no login account) marked 'verified'
 with sample ratings and booking counts. They appear on the site as real pandits.
 Before launch, hide them from devotees by moving them back to review:

   update public.pandits
      set verification_status = 'pending', is_available = false
    where profile_id is null and id::text like 'a000000_-0000-0000-0000-00000000000_';

================================================================================
 VERIFY (read-only, run after the script above)
================================================================================
select
  (select count(*) from public.pujas where is_active and jsonb_array_length(ritual_steps) > 0) as active_pujas_with_guides,
  (select count(*) from public.pujas where is_active and jsonb_array_length(ritual_steps) = 0) as active_pujas_without_guides,
  (select count(*) from public.puja_samagri_products)                                        as samagri_links,
  (select count(*) from public.categories where slug in ('shiva-puja','graha-shanti','havan'))  as new_categories_3,
  (select count(*) from public.cities where slug in ('noida','greater-noida','delhi','ghaziabad','gurugram','faridabad')) as local_cities_6,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'puja_samagri_products') as new_policies_2;
================================================================================
*/
