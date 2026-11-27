/**
 * Marketplace data: cities, packages, pricing, cancellation rules, availability and payments.
 *
 * Prices are never calculated here. The booking screen shows the server's quote
 * (public.pujanow_quote) and the database recalculates every amount again when the
 * booking is inserted (pn_bookings_prepare_insert), so a tampered request can't change them.
 */
import { supabase } from '@/lib/supabase';
import type {
  Booking, CancellationRule, City, Pandit, Payment, PaymentPlan, PriceQuote, PricingSettings, PujaPackage, WeeklySlot,
} from '@/types';

export const SUPPORTED_LANGUAGES = [
  'Hindi', 'Sanskrit', 'English', 'Tamil', 'Telugu', 'Kannada', 'Malayalam',
  'Marathi', 'Bengali', 'Gujarati', 'Odia', 'Punjabi',
] as const;

export const TIER_LABEL = { basic: 'Basic', standard: 'Standard', premium: 'Premium' } as const;

/** True when the error means the marketplace migration hasn't been run yet. */
export function isMissingMigration(e: unknown): boolean {
  const err = (e ?? {}) as { code?: string; message?: string };
  return err.code === '42P01' || err.code === 'PGRST205' || err.code === '42883' || err.code === 'PGRST202'
    || /does not exist|could not find the (table|function)|schema cache/i.test(err.message || '');
}

export function marketplaceErrorMessage(e: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (isMissingMigration(e)) return 'This feature needs the marketplace database update (20261118120000_marketplace_core.sql) to be applied.';
  const err = (e ?? {}) as { message?: string };
  const msg = err.message || '';
  if (/failed to fetch|network/i.test(msg)) return "Can't reach the server. Check your internet connection and try again.";
  if (/row-level security|permission denied/i.test(msg)) return "You don't have permission to do that.";
  return msg || fallback;
}

// ---------------------------------------------------------------- Cities
export async function fetchCities(): Promise<City[]> {
  const { data, error } = await supabase.from('cities').select('*').eq('is_active', true).order('sort_order').order('name');
  if (error) throw error;
  return data as City[];
}

export async function fetchAllCitiesForAdmin(): Promise<City[]> {
  const { data, error } = await supabase.from('cities').select('*').order('sort_order').order('name');
  if (error) throw error;
  return data as City[];
}

/** Nearest active city to a point, with the distance in km (great-circle). */
export function nearestCity(cities: City[], lat: number, lng: number): { city: City; km: number } | null {
  const rad = (d: number) => (d * Math.PI) / 180;
  let best: { city: City; km: number } | null = null;
  for (const c of cities) {
    if (c.latitude == null || c.longitude == null) continue;
    const dLat = rad(Number(c.latitude) - lat);
    const dLng = rad(Number(c.longitude) - lng);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat)) * Math.cos(rad(Number(c.latitude))) * Math.sin(dLng / 2) ** 2;
    const km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    if (!best || km < best.km) best = { city: c, km };
  }
  return best;
}

/** Verified pandits that serve a city, and the pujas they offer there. */
export interface CityAvailability { panditIds: Set<string>; pujaIds: Set<string>; }

export async function fetchCityAvailability(cityId: string): Promise<CityAvailability> {
  const { data: links, error } = await supabase.from('pandit_service_cities').select('pandit_id').eq('city_id', cityId);
  if (error) throw error;
  const panditIds = new Set((links || []).map((l) => l.pandit_id as string));
  if (panditIds.size === 0) return { panditIds, pujaIds: new Set() };
  const { data: services, error: sErr } = await supabase.from('puja_pandits').select('puja_id, pandit_id').in('pandit_id', [...panditIds]);
  if (sErr) throw sErr;
  return { panditIds, pujaIds: new Set((services || []).map((s) => s.puja_id as string)) };
}

export async function fetchPanditCityIds(panditId: string): Promise<string[]> {
  const { data, error } = await supabase.from('pandit_service_cities').select('city_id').eq('pandit_id', panditId);
  if (error) throw error;
  return (data || []).map((r) => r.city_id as string);
}

export async function addPanditCity(panditId: string, cityId: string): Promise<void> {
  const { error } = await supabase.from('pandit_service_cities').insert({ pandit_id: panditId, city_id: cityId });
  if (error && error.code !== '23505') throw error;
}

export async function removePanditCity(panditId: string, cityId: string): Promise<void> {
  const { error } = await supabase.from('pandit_service_cities').delete().eq('pandit_id', panditId).eq('city_id', cityId);
  if (error) throw error;
}

export async function saveProfileCity(profileId: string, cityId: string): Promise<void> {
  const { error } = await supabase.from('profiles').update({ city_id: cityId }).eq('id', profileId);
  if (error) throw error;
}

// ---------------------------------------------------------------- Packages & pricing
export async function fetchPackages(pujaId: string): Promise<PujaPackage[]> {
  const { data, error } = await supabase.from('puja_packages').select('*').eq('puja_id', pujaId).eq('is_active', true).order('sort_order');
  if (error) throw error;
  return data as PujaPackage[];
}

export async function fetchPricingSettings(): Promise<PricingSettings> {
  const { data, error } = await supabase.from('pricing_settings').select('*').maybeSingle();
  if (error) throw error;
  return (data as PricingSettings) || {
    platform_fee_flat: 0, platform_fee_percent: 0, tax_percent: 0, advance_percent: 50,
    online_payments_enabled: false, allow_pay_later: true,
  };
}

export async function fetchCancellationRules(): Promise<CancellationRule[]> {
  const { data, error } = await supabase.from('cancellation_rules').select('*').order('sort_order');
  if (error) throw error;
  return data as CancellationRule[];
}

/** The server's price breakdown for a package (and pandit, whose own rate may be higher). */
export async function fetchQuote(packageId: string, panditId: string | null, plan: PaymentPlan): Promise<PriceQuote> {
  const { data, error } = await supabase.rpc('pujanow_quote', { p_package_id: packageId, p_pandit_id: panditId, p_plan: plan });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as PriceQuote | undefined;
  if (!row) throw new Error('Could not calculate the price. Please try again.');
  return row;
}

// ---------------------------------------------------------------- Availability
export interface PanditSchedule {
  weekly: WeeklySlot[];
  blocked: Set<string>;
  busy: { date: string; start: string; end: string }[];
}

export async function fetchPanditSchedule(panditId: string, from: string, to: string): Promise<PanditSchedule> {
  const [weekly, blocked, busy] = await Promise.all([
    supabase.from('pandit_weekly_availability').select('*').eq('pandit_id', panditId),
    supabase.rpc('pujanow_pandit_blocked_dates', { p_pandit_id: panditId, p_from: from, p_to: to }),
    supabase.rpc('pujanow_pandit_busy_slots', { p_pandit_id: panditId, p_from: from, p_to: to }),
  ]);
  if (weekly.error) throw weekly.error;
  return {
    weekly: (weekly.data || []) as WeeklySlot[],
    blocked: new Set(((blocked.data || []) as (string | { pujanow_pandit_blocked_dates: string })[])
      .map((d) => (typeof d === 'string' ? d : d.pujanow_pandit_blocked_dates))),
    busy: ((busy.data || []) as { busy_date: string; start_time: string; end_time: string }[])
      .map((b) => ({ date: b.busy_date, start: b.start_time, end: b.end_time })),
  };
}

/** '06:00 AM' -> minutes since midnight. */
export function slotMinutes(slot: string): number {
  const m = /^(\d{1,2}):(\d{2})\s*([AP]M)?$/i.exec(slot.trim());
  if (!m) return NaN;
  let h = Number(m[1]);
  if (m[3]) h = (h % 12) + (m[3].toUpperCase() === 'PM' ? 12 : 0);
  return h * 60 + Number(m[2]);
}

const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

/**
 * Why a pandit can't take a slot, or '' when it looks free. The database checks the
 * same rules again on submit, so this is only for showing the right slots.
 */
export function slotProblem(schedule: PanditSchedule | null, date: string, slot: string, durationMins: number): string {
  if (!schedule || !date) return '';
  if (schedule.blocked.has(date)) return 'Not available on this date';
  const start = slotMinutes(slot);
  const end = start + durationMins;
  if (schedule.weekly.length > 0) {
    const [y, mo, d] = date.split('-').map(Number);
    const weekday = new Date(y, mo - 1, d).getDay();
    const fits = schedule.weekly.some((w) => w.weekday === weekday && toMin(w.start_time) <= start && toMin(w.end_time) >= end);
    if (!fits) return 'Outside working hours';
  }
  if (schedule.busy.some((b) => b.date === date && toMin(b.start) < end && toMin(b.end) > start)) return 'Already booked';
  return '';
}

// ---------------------------------------------------------------- Pandit matching
/** Pandits who can be booked for a puja in a city, optionally in a language. */
export function eligiblePandits(all: Pandit[], city: CityAvailability | null, language: string | null): Pandit[] {
  return all.filter((p) =>
    p.verification_status === 'verified' && p.is_available
    && (!city || city.panditIds.has(p.id))
    && (!language || p.languages.some((l) => l.trim().toLowerCase() === language.toLowerCase())),
  );
}

// ---------------------------------------------------------------- Payments
export async function fetchPaymentsForBooking(bookingId: string): Promise<Payment[]> {
  const { data, error } = await supabase.from('payments').select('*').eq('booking_id', bookingId).order('created_at', { ascending: false });
  if (error) throw error;
  return data as Payment[];
}

/** Amount the devotee still needs to pay online now, according to the stored booking. */
export function amountDueOnline(b: Booking): number {
  if (b.payment_plan !== 'full' && b.payment_plan !== 'advance') return 0;
  if (!['pending', 'confirmed'].includes(b.status)) return 0;
  const paid = b.amount_paid || 0;
  if (b.payment_plan === 'advance' && paid === 0) return b.advance_amount || 0;
  return Math.max(0, b.amount - paid);
}
