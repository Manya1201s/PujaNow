/**
 * Puja guides, samagri checklist links, pandit discovery and smart search.
 * Everything reads real rows through the public RLS policies (no sample data).
 */
import { supabase } from '@/lib/supabase';
import type { City, Category, Pandit, Puja, PujaSamagriLink, Review, WeeklySlot } from '@/types';
import { isMissingMigration } from '@/lib/marketplace';

// ---------------------------------------------------------------- Samagri checklist
export async function fetchSamagriLinks(pujaId: string): Promise<PujaSamagriLink[]> {
  const { data, error } = await supabase
    .from('puja_samagri_products')
    .select('*, product:samagri_products(*)')
    .eq('puja_id', pujaId)
    .order('sort_order');
  if (error) { if (isMissingMigration(error)) return []; throw error; }
  return ((data || []) as PujaSamagriLink[]).filter((l) => l.product && l.product.is_active);
}

/** Which checklist line a store product covers ('' when none). Case-insensitive word match. */
export function linkForItem(item: string, links: PujaSamagriLink[]): PujaSamagriLink | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  const it = norm(item);
  return links.find((l) => norm(l.item_label) === it)
    || links.find((l) => { const a = norm(l.item_label); return a.length > 3 && (it.includes(a) || a.includes(it)); });
}

// ---------------------------------------------------------------- Pandit discovery
/** Verified pandit ids who are free on a date (working that weekday, not on a day off). */
export async function fetchPanditsAvailableOn(date: string, cityId: string | null): Promise<Set<string>> {
  const { data, error } = await supabase.rpc('pujanow_pandits_available_on', { p_date: date, p_city_id: cityId });
  if (error) throw error;
  return new Set(((data || []) as (string | { pujanow_pandits_available_on: string })[])
    .map((r) => (typeof r === 'string' ? r : r.pujanow_pandits_available_on)));
}

export interface PanditPublicDetails {
  weekly: WeeklySlot[];
  blocked: Set<string>;
  cityIds: string[];
  services: { puja: Pick<Puja, 'id' | 'name' | 'slug' | 'starting_price' | 'duration_mins' | 'is_active'>; price: number }[];
}

export async function fetchPanditPublicDetails(p: Pandit, from: string, to: string): Promise<PanditPublicDetails> {
  const [weekly, blocked, cities, services] = await Promise.all([
    supabase.from('pandit_weekly_availability').select('*').eq('pandit_id', p.id).order('weekday').order('start_time'),
    supabase.rpc('pujanow_pandit_blocked_dates', { p_pandit_id: p.id, p_from: from, p_to: to }),
    supabase.from('pandit_service_cities').select('city_id').eq('pandit_id', p.id),
    supabase.from('puja_pandits').select('custom_price, puja:pujas(id, name, slug, starting_price, duration_mins, is_active)').eq('pandit_id', p.id),
  ]);
  type Svc = { custom_price: number | null; puja: PanditPublicDetails['services'][number]['puja'] | null };
  return {
    weekly: (weekly.data || []) as WeeklySlot[],
    blocked: new Set(((blocked.data || []) as (string | { pujanow_pandit_blocked_dates: string })[])
      .map((d) => (typeof d === 'string' ? d : d.pujanow_pandit_blocked_dates))),
    cityIds: ((cities.data || []) as { city_id: string }[]).map((c) => c.city_id),
    services: ((services.data || []) as unknown as Svc[])
      .filter((s): s is Svc & { puja: NonNullable<Svc['puja']> } => Boolean(s.puja && s.puja.is_active))
      .map((s) => ({ puja: s.puja, price: Math.max(s.puja.starting_price, s.custom_price ?? p.base_price) }))
      .sort((a, b) => a.puja.name.localeCompare(b.puja.name)),
  };
}

const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** The next dates (from `from`) a pandit works and is not on a day off. Hours not published: every day. */
export function nextAvailableDates(details: PanditPublicDetails, from: string, count = 6, horizon = 45): string[] {
  const days = new Set(details.weekly.map((w) => w.weekday));
  const out: string[] = [];
  for (let i = 0; i < horizon && out.length < count; i++) {
    const iso = addDays(from, i);
    const [y, m, d] = iso.split('-').map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (details.blocked.has(iso)) continue;
    if (days.size > 0 && !days.has(weekday)) continue;
    out.push(iso);
  }
  return out;
}

// ---------------------------------------------------------------- Local pages
export interface LocalCityData {
  city: City | null;
  pandits: Pandit[];
  pujas: Puja[];
  reviews: (Review & { pandit_name: string })[];
}

/** Real pandits serving a city, the pujas they offer and their published reviews. */
export async function fetchLocalCityData(cityName: string): Promise<LocalCityData> {
  const { data: city, error } = await supabase.from('cities').select('*').ilike('name', cityName).eq('is_active', true).maybeSingle();
  if (error) throw error;
  if (!city) return { city: null, pandits: [], pujas: [], reviews: [] };
  const { data: links } = await supabase.from('pandit_service_cities').select('pandit_id').eq('city_id', city.id);
  const ids = (links || []).map((l) => l.pandit_id as string);
  if (ids.length === 0) return { city: city as City, pandits: [], pujas: [], reviews: [] };

  const [pandits, offers, reviews] = await Promise.all([
    supabase.from('pandits').select('*').in('id', ids).eq('verification_status', 'verified').order('rating', { ascending: false }),
    supabase.from('puja_pandits').select('puja:pujas(*, category:categories(*))').in('pandit_id', ids),
    supabase.from('reviews').select('*').in('pandit_id', ids).eq('is_published', true).not('comment', 'is', null).order('created_at', { ascending: false }).limit(6),
  ]);
  const verified = (pandits.data || []) as Pandit[];
  const byId = new Map<string, Puja>();
  ((offers.data || []) as unknown as { puja: Puja | null }[]).forEach((o) => { if (o.puja?.is_active) byId.set(o.puja.id, o.puja); });
  const names = new Map(verified.map((p) => [p.id, p.display_name]));
  return {
    city: city as City,
    pandits: verified,
    pujas: [...byId.values()].sort((a, b) => b.popularity - a.popularity),
    reviews: ((reviews.data || []) as Review[]).filter((r) => names.has(r.pandit_id)).map((r) => ({ ...r, pandit_name: names.get(r.pandit_id)! })),
  };
}

// ---------------------------------------------------------------- Smart search
/** Everyday phrases mapped to words that appear in puja names, categories or occasions. */
const SYNONYMS: [RegExp, string[]][] = [
  [/\b(house ?warming|new (home|house|flat|apartment)|moving in|griha)\b/, ['griha pravesh', 'new home', 'vastu']],
  [/\b(wedding|marriage|shaadi|vivah)\b/, ['marriage', 'vivah', 'engagement']],
  [/\b(baby|newborn|naming|child)\b/, ['namakaran', 'annaprashan', 'mundan', 'aksharabhyasam']],
  [/\b(shop|office|business|store|showroom)\b/, ['office', 'shop', 'new business', 'lakshmi']],
  [/\b(car|bike|vehicle|scooter)\b/, ['vehicle']],
  [/\b(health|illness|sick|hospital|surgery|recovery)\b/, ['health', 'mrityunjaya']],
  [/\b(exam|exams|study|studies|student|school)\b/, ['exams', 'saraswati']],
  [/\b(planet|planets|graha|kundli|horoscope|dosh|dosha)\b/, ['graha', 'navagraha', 'dosh']],
  [/\b(money|wealth|prosperity|finance)\b/, ['prosperity', 'lakshmi']],
  [/\b(shiv|shiva|mahadev|bholenath)\b/, ['shiva', 'rudrabhishek']],
  [/\b(hanuman|bajrang)\b/, ['hanuman', 'sundarkand']],
  [/\b(fire|homam|hawan|havan|yagya|yajna)\b/, ['havan']],
  [/\b(deepavali|diwali)\b/, ['diwali']],
];

const CITY_ALIASES: Record<string, string> = { gurgaon: 'gurugram', bangalore: 'bengaluru', bombay: 'mumbai', 'new delhi': 'delhi' };

export interface SmartSearchResult { pujas: Puja[]; city: City | null; terms: string[] }

/**
 * Matches a free-text query against puja name, description, category, occasions and benefits,
 * and recognises a city name in the query ("griha pravesh in noida"). Results are ranked:
 * name > occasion > category > description.
 */
export function smartSearch(query: string, pujas: Puja[], categories: Category[], cities: City[]): SmartSearchResult {
  let q = ` ${query.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()} `;
  let city: City | null = null;
  for (const [alias, real] of Object.entries(CITY_ALIASES)) q = q.replace(` ${alias} `, ` ${real} `);
  for (const c of [...cities].sort((a, b) => b.name.length - a.name.length)) {
    const n = ` ${c.name.toLowerCase()} `;
    if (q.includes(n)) { city = c; q = q.replace(n, ' '); break; }
  }
  q = q.replace(/\b(in|near|at|for|puja|pooja|pandit|pandits|book|a|the|ji)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return { pujas, city, terms: [] };

  const terms = [q, ...q.split(' ').filter((w) => w.length > 2)];
  SYNONYMS.forEach(([re, add]) => { if (re.test(q)) terms.push(...add); });
  const catName = new Map(categories.map((c) => [c.id, c.name.toLowerCase()]));

  const scored = pujas.map((p) => {
    const name = p.name.toLowerCase();
    const occ = (p.occasions || []).join(' | ').toLowerCase();
    const cat = (p.category?.name || catName.get(p.category_id || '') || '').toLowerCase();
    const text = `${p.short_description || ''} ${p.description} ${(p.benefits || []).join(' ')}`.toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (name.includes(t)) score += 10;
      if (occ.includes(t)) score += 6;
      if (cat.includes(t)) score += 4;
      if (text.includes(t)) score += 1;
    }
    return { p, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || b.p.popularity - a.p.popularity);

  return { pujas: scored.map((x) => x.p), city, terms };
}
