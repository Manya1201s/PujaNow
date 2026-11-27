import { useState, useEffect, useMemo } from 'react';
import { useRouter, Link } from '@/lib/router';
import { useAuth } from '@/lib/auth';
import { useToast } from '@/lib/toast';
import { useCity } from '@/lib/city';
import { fetchPujas, fetchPanditsForPuja, fetchPanditById, createBooking } from '@/lib/data';
import {
  fetchPackages, fetchPricingSettings, fetchCancellationRules, fetchQuote, fetchPanditSchedule,
  eligiblePandits, slotProblem, slotMinutes, marketplaceErrorMessage, isMissingMigration, SUPPORTED_LANGUAGES, TIER_LABEL,
  type PanditSchedule,
} from '@/lib/marketplace';
import { payForBooking, PaymentCancelledError } from '@/lib/payments';
import { todayInIndia } from '@/lib/bookingRequests';
import type { Puja, Pandit, PujaPackage, PricingSettings, CancellationRule, PriceQuote, PaymentPlan, Booking } from '@/types';
import { LoadingState, ErrorState, Stars } from '@/components/ui';
import { getQueryParam } from '@/lib/hooks';
import { formatINR, formatDuration, formatRating, displayCase, cn } from '@/lib/utils';
import {
  Check, ChevronRight, ChevronLeft, Calendar, Clock, MapPin, User, Phone, Mail, Users, PartyPopper,
  Search, BadgeCheck, Sunrise, Sun, Sunset, Info, ShieldCheck, Pencil, Languages, Package as PackageIcon,
  CreditCard, Wallet, HandCoins, X, Award, AlertCircle,
} from 'lucide-react';

const STEPS = ['City', 'Puja', 'Package', 'Language', 'Pandit', 'Date & Time', 'Details', 'Review', 'Payment'] as const;
const S = { city: 0, puja: 1, pkg: 2, lang: 3, pandit: 4, when: 5, details: 6, review: 7, pay: 8, done: 9 } as const;

const timeSlots = ['06:00 AM', '08:00 AM', '10:00 AM', '12:00 PM', '03:00 PM', '05:00 PM', '07:00 PM'];
const slotGroups = [
  { label: 'Morning', icon: Sunrise, slots: timeSlots.slice(0, 3) },
  { label: 'Afternoon', icon: Sun, slots: timeSlots.slice(3, 5) },
  { label: 'Evening', icon: Sunset, slots: timeSlots.slice(5) },
];

const TRADITIONS = ['No preference', 'North Indian', 'South Indian', 'Bengali', 'Marathi', 'Gujarati', 'Odia', 'Other'];

const PLAN_INFO: Record<PaymentPlan, { label: string; desc: string; icon: typeof CreditCard }> = {
  full: { label: 'Pay Full Amount', desc: 'Pay the full amount online now with UPI, card or net banking.', icon: CreditCard },
  advance: { label: 'Pay Advance', desc: 'Pay part now online and the rest after the puja.', icon: Wallet },
  pay_later: { label: 'Pay After the Puja', desc: 'Nothing is charged now. Pay the pandit directly after the ceremony.', icon: HandCoins },
};

function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function prettyDate(iso: string): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function nowMinutesInIndia(): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  const [h, m] = parts.split(':').map(Number);
  return h * 60 + m;
}

export function BookingPage() {
  const { navigate, path } = useRouter();
  const { profile } = useAuth();
  const { show } = useToast();
  const { city, cities, availability, setCity, openPicker, ready: cityReady, unavailable: citiesUnavailable } = useCity();

  const [step, setStep] = useState<number>(S.city);
  const [pujas, setPujas] = useState<Puja[]>([]);
  const [settings, setSettings] = useState<PricingSettings | null>(null);
  const [rules, setRules] = useState<CancellationRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [puja, setPuja] = useState<Puja | null>(null);
  const [packages, setPackages] = useState<PujaPackage[] | null>(null);
  const [pkg, setPkg] = useState<PujaPackage | null>(null);
  const [pujaPandits, setPujaPandits] = useState<Pandit[]>([]);
  const [language, setLanguage] = useState('');
  const [tradition, setTradition] = useState('No preference');
  const [ritualNotes, setRitualNotes] = useState('');
  const [pandit, setPandit] = useState<Pandit | null>(null);
  const [matchMe, setMatchMe] = useState(false);
  const [schedule, setSchedule] = useState<PanditSchedule | null>(null);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [details, setDetails] = useState({ name: '', phone: '', email: '', address: '', pincode: '', gotra: '', muhurat: '', instructions: '' });
  const [samagriOption, setSamagriOption] = useState<'own' | 'separate'>('own');
  const [plan, setPlan] = useState<PaymentPlan>('pay_later');
  const [quote, setQuote] = useState<PriceQuote | null>(null);
  const [quoteError, setQuoteError] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [booking, setBooking] = useState<Booking | null>(null);
  const [paymentNote, setPaymentNote] = useState('');
  const [pujaSearch, setPujaSearch] = useState('');
  const [preselectPanditId] = useState(() => getQueryParam('pandit'));

  const today = useMemo(() => todayInIndia(), []);

  // ---------------------------------------------------------------- load
  useEffect(() => {
    Promise.all([fetchPujas(), fetchPricingSettings(), fetchCancellationRules()])
      .then(([p, s, r]) => {
        setPujas(p);
        setSettings(s);
        setRules(r);
        const startPlan: PaymentPlan = s.allow_pay_later ? 'pay_later' : s.online_payments_enabled ? 'full' : 'pay_later';
        setPlan(startPlan);
      })
      .catch((e) => setLoadError(marketplaceErrorMessage(e, 'Could not load booking options.')))
      .finally(() => setLoading(false));
  }, []);

  // Deep links: ?puja=<slug>&pandit=<id>
  useEffect(() => {
    if (loading || loadError || !cityReady) return;
    const slug = getQueryParam('puja');
    const found = slug ? pujas.find((p) => p.slug === slug) : undefined;
    if (preselectPanditId) fetchPanditById(preselectPanditId).then((p) => { if (p) setPandit(p); }).catch(() => {});
    if (found) {
      choosePuja(found, true);
    } else if (city) {
      setStep(S.puja);
    }
  }, [loading, loadError, cityReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pre-fill details from the profile.
  useEffect(() => {
    if (!profile) return;
    setDetails((d) => (d.name ? d : { ...d, name: profile.full_name || '', phone: profile.phone || '', email: profile.email || '' }));
  }, [profile]);

  // A pandit's working hours, days off and confirmed bookings, to show which slots are free.
  useEffect(() => {
    if (!pandit || matchMe) { setSchedule(null); return; }
    fetchPanditSchedule(pandit.id, today, addDaysISO(today, 60)).then(setSchedule).catch(() => setSchedule(null));
  }, [pandit, matchMe, today]);

  // The server's price breakdown for the review and payment steps.
  useEffect(() => {
    if (!pkg || step < S.review || step === S.done) return;
    setQuoteError('');
    fetchQuote(pkg.id, matchMe ? null : pandit?.id ?? null, plan)
      .then(setQuote)
      .catch((e) => { setQuote(null); setQuoteError(marketplaceErrorMessage(e, 'Could not calculate the price.')); });
  }, [pkg, pandit, matchMe, plan, step]);

  // ---------------------------------------------------------------- derived
  const cityPujas = useMemo(
    () => (availability ? pujas.filter((p) => availability.pujaIds.has(p.id)) : pujas),
    [pujas, availability],
  );
  const visiblePujas = pujaSearch.trim()
    ? cityPujas.filter((p) => p.name.toLowerCase().includes(pujaSearch.toLowerCase()) || p.category?.name.toLowerCase().includes(pujaSearch.toLowerCase()))
    : cityPujas;

  const cityPandits = useMemo(() => eligiblePandits(pujaPandits, availability, null), [pujaPandits, availability]);
  const languageOptions = useMemo(() => {
    const source = pandit && !matchMe ? [pandit] : cityPandits;
    const set = new Map<string, string>();
    source.forEach((p) => p.languages.forEach((l) => { const k = l.trim().toLowerCase(); if (k && !set.has(k)) set.set(k, l.trim()); }));
    const order = SUPPORTED_LANGUAGES.map((l) => l.toLowerCase());
    return [...set.values()].sort((a, b) => {
      const ia = order.indexOf(a.toLowerCase()); const ib = order.indexOf(b.toLowerCase());
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
    });
  }, [cityPandits, pandit, matchMe]);
  const panditOptions = useMemo(() => eligiblePandits(pujaPandits, availability, language || null), [pujaPandits, availability, language]);
  const preselectedUnavailable = Boolean(pandit && !matchMe && availability && !panditOptions.some((p) => p.id === pandit.id) && step === S.pandit);

  const plans = useMemo<PaymentPlan[]>(() => {
    if (!settings) return ['pay_later'];
    const list: PaymentPlan[] = [];
    if (settings.online_payments_enabled) list.push('full', 'advance');
    if (settings.allow_pay_later) list.push('pay_later');
    return list.length ? list : ['pay_later'];
  }, [settings]);

  const durationMins = puja?.duration_mins || 120;
  const upcomingDays = useMemo(() => Array.from({ length: 30 }).map((_, i) => addDaysISO(today, i)), [today]);
  const nowMin = nowMinutesInIndia();

  const slotIssue = (slot: string): string => {
    if (!date) return '';
    if (date === today && slotMinutes(slot) < nowMin + 180) return 'Too soon';
    return matchMe ? '' : slotProblem(schedule, date, slot, durationMins);
  };
  const dayBlocked = (iso: string) => !matchMe && schedule?.blocked.has(iso);

  const fieldErrors = {
    name: !details.name.trim() ? 'Please enter your name' : '',
    phone: details.phone.replace(/\D/g, '').length < 10 ? 'Enter a valid 10-digit phone number' : '',
    email: details.email && !/^\S+@\S+\.\S+$/.test(details.email) ? 'Enter a valid email address' : '',
    address: details.address.trim().length < 8 ? 'Please enter the full address, including house number and area' : '',
    pincode: details.pincode && !/^\d{6}$/.test(details.pincode) ? 'PIN code must be 6 digits' : '',
  };
  const err = (key: keyof typeof fieldErrors) => (attempted && fieldErrors[key] ? fieldErrors[key] : '');

  // ---------------------------------------------------------------- actions
  const goTo = (s: number) => {
    setAttempted(false);
    setSubmitError('');
    setStep(s);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  function choosePuja(p: Puja, fromLink = false) {
    setPuja(p);
    setPkg(null);
    setPackages(null);
    setQuote(null);
    setLanguage('');
    setDate('');
    setTime('');
    fetchPackages(p.id)
      .then((list) => {
        setPackages(list);
        const wanted = getQueryParam('package');
        setPkg(list.find((k) => k.id === wanted) || (list.length === 1 ? list[0] : null));
      })
      .catch((e) => { setPackages([]); if (isMissingMigration(e)) setLoadError(marketplaceErrorMessage(e)); });
    fetchPanditsForPuja(p.id).then(setPujaPandits).catch(() => setPujaPandits([]));
    if (fromLink && !city) { setStep(S.city); return; }
    goTo(S.pkg);
  }

  const canProceed = (): boolean => {
    switch (step) {
      case S.city: return Boolean(city);
      case S.puja: return Boolean(puja);
      case S.pkg: return Boolean(pkg);
      case S.lang: return Boolean(language);
      case S.pandit: return matchMe ? cityPandits.length > 0 : Boolean(pandit && panditOptions.some((p) => p.id === pandit.id));
      case S.when: return Boolean(date && time && !slotIssue(time) && !dayBlocked(date));
      case S.details: return !Object.values(fieldErrors).some(Boolean);
      case S.review: return Boolean(quote);
      case S.pay: return agreed && plans.includes(plan) && Boolean(quote);
      default: return false;
    }
  };

  const next = () => {
    if (!canProceed()) {
      setAttempted(true);
      const hints: Record<number, string> = {
        [S.city]: 'Please choose your city', [S.puja]: 'Please choose a puja', [S.pkg]: 'Please choose a package',
        [S.lang]: 'Please choose a language', [S.pandit]: 'Please choose a pandit or let us match one',
        [S.when]: 'Please choose an available date and time', [S.details]: 'Please complete the highlighted fields',
      };
      if (hints[step]) show(hints[step], 'info');
      return;
    }
    goTo(Math.min(step + 1, S.pay));
  };
  const prev = () => goTo(Math.max(step - 1, 0));

  const submitBooking = async () => {
    if (!profile) {
      show('Please sign in to complete your booking', 'info');
      navigate(`/auth?next=${encodeURIComponent(path)}`);
      return;
    }
    if (!canProceed() || !puja || !pkg || !city) { setAttempted(true); return; }
    setSubmitting(true);
    setSubmitError('');
    const ritual = [tradition !== 'No preference' ? `${tradition} tradition` : '', ritualNotes.trim()].filter(Boolean).join('. ');
    let created: Booking;
    try {
      created = await createBooking({
        customer_id: profile.id,
        pandit_id: matchMe ? null : pandit?.id ?? null,
        puja_id: puja.id,
        puja_name: puja.name,
        pandit_name: matchMe ? null : pandit?.display_name ?? null,
        scheduled_date: date,
        scheduled_time: time,
        customer_name: details.name.trim(),
        customer_phone: details.phone.trim(),
        customer_email: details.email.trim() || null,
        address: details.address.trim(),
        city: city.name,
        city_id: city.id,
        pincode: details.pincode || null,
        instructions: details.instructions.trim() || null,
        payment_method: plan === 'pay_later' ? 'pay_after_service' : 'razorpay',
        package_id: pkg.id,
        language,
        ritual_preference: ritual || null,
        gotra: details.gotra.trim() || null,
        muhurat_preference: details.muhurat.trim() || null,
        samagri_option: pkg.samagri_charge > 0 ? null : samagriOption,
        payment_plan: plan,
      });
    } catch (e) {
      setSubmitError(marketplaceErrorMessage(e, 'Could not create your booking. Please try again.'));
      setSubmitting(false);
      return;
    }

    setBooking(created);
    if (plan === 'pay_later') {
      show('Booking request sent to the pandit.', 'success');
    } else {
      try {
        const paid = await payForBooking(created);
        setBooking(paid);
        setPaymentNote('');
        show('Payment received. Thank you!', 'success');
      } catch (e) {
        setPaymentNote(e instanceof PaymentCancelledError ? e.message : (e as Error).message);
      }
    }
    setSubmitting(false);
    goTo(S.done);
  };

  // ---------------------------------------------------------------- render
  if (loading || !cityReady) return <div className="pt-24"><LoadingState label="Preparing your booking…" /></div>;
  if (loadError) {
    return (
      <div className="pt-28 pb-16 section max-w-xl">
        <ErrorState message={loadError} onRetry={() => window.location.reload()} />
      </div>
    );
  }

  const progress = (Math.min(step, S.pay) / S.pay) * 100;
  const summaryPrice = quote?.total ?? (pkg ? pkg.dakshina + pkg.samagri_charge : 0);
  const panditLabel = matchMe ? 'Best match (assigned for you)' : pandit?.display_name || 'Not selected';

  return (
    <div className="min-h-screen pb-28 lg:pb-0">
      <section className="surface-dark">
        <div className="section relative pt-24 lg:pt-28 pb-8">
          <p className="eyebrow eyebrow-light mb-2">Plan a puja</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-cream-50">
            {step === S.done ? 'Your request is in' : 'Book your ceremony'}
          </h1>
          <p className="text-cream-100/70 mt-1 text-sm">A few calm steps. Review everything before you submit.</p>
        </div>
      </section>

      {step < S.done && (
        <div className="sticky top-16 lg:top-20 z-30 bg-cream-50/95 backdrop-blur-xl border-b border-cream-300 shadow-soft">
          <div className="section py-3">
            <div className="flex items-center justify-between gap-4 lg:hidden mb-2">
              <p className="text-sm font-semibold text-charcoal-800">{STEPS[step]}</p>
              <p className="text-xs text-charcoal-500">Step {step + 1} of {STEPS.length}</p>
            </div>
            <ol className="hidden lg:flex items-center gap-1">
              {STEPS.map((s, i) => (
                <li key={s} className="flex items-center gap-1 flex-1 last:flex-none">
                  <button
                    onClick={() => i < step && goTo(i)}
                    disabled={i >= step}
                    aria-current={i === step ? 'step' : undefined}
                    className={cn('flex items-center gap-2 px-1.5 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap',
                      i === step ? 'text-primary-800' : i < step ? 'text-primary-600 hover:bg-primary-50' : 'text-charcoal-400')}
                  >
                    <span className={cn('w-6 h-6 rounded-full flex items-center justify-center text-[11px] transition-all duration-300',
                      i === step ? 'bg-primary-700 text-cream-50 ring-4 ring-primary-100' : i < step ? 'bg-accent-400 text-charcoal-900' : 'bg-cream-200 text-charcoal-500')}>
                      {i < step ? <Check size={12} strokeWidth={3} /> : i + 1}
                    </span>
                    <span className={cn(i === step ? 'inline' : 'hidden xl:inline')}>{s}</span>
                  </button>
                  {i < STEPS.length - 1 && <span className={cn('flex-1 h-px mx-1 transition-colors duration-500', i < step ? 'bg-accent-400' : 'bg-cream-300')} />}
                </li>
              ))}
            </ol>
            <div className="lg:hidden h-1.5 rounded-full bg-cream-200 overflow-hidden">
              <div className="h-full rounded-full bg-gradient-to-r from-primary-600 to-accent-400 transition-all duration-500 ease-out" style={{ width: `${Math.max(progress, 6)}%` }} />
            </div>
          </div>
        </div>
      )}

      <div className="section py-8 lg:py-10">
        <div className={cn('grid gap-8 items-start', step < S.done && 'lg:grid-cols-[minmax(0,1fr)_340px]')}>
          <div key={step} className="min-w-0 animate-fade-up">

            {/* ---------------- City ---------------- */}
            {step === S.city && (
              <div>
                <StepTitle title="Where will the puja take place?" subtitle="We'll show only the pandits and pujas available in your city." />
                {citiesUnavailable ? (
                  <Notice tone="warning">City selection isn't available yet. The marketplace database update needs to be applied.</Notice>
                ) : (
                  <>
                    {city && (
                      <div className="card p-5 mb-5 flex items-center gap-4">
                        <span className="w-11 h-11 rounded-xl bg-primary-50 text-primary-700 flex items-center justify-center shrink-0"><MapPin size={20} /></span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs text-charcoal-500">Selected city</p>
                          <p className="font-display text-xl font-semibold text-charcoal-800">{city.name}</p>
                        </div>
                        <button onClick={openPicker} className="btn-ghost shrink-0">Change</button>
                      </div>
                    )}
                    <p className="text-[11px] font-semibold uppercase tracking-[.18em] text-charcoal-500 mb-3">Popular cities</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {cities.filter((c) => c.is_popular).map((c) => (
                        <button key={c.id} onClick={() => setCity(c)}
                          className={cn('rounded-2xl border-2 p-4 text-sm font-medium flex flex-col items-center gap-1.5 transition-colors',
                            city?.id === c.id ? 'border-primary-600 bg-primary-50 text-primary-800' : 'border-cream-300 bg-cream-50 text-charcoal-700 hover:border-accent-300')}>
                          <MapPin size={18} className="text-accent-600" /> {c.name}
                        </button>
                      ))}
                    </div>
                    <button onClick={openPicker} className="btn-outline mt-5"><Search size={15} /> Search All Cities</button>
                  </>
                )}
              </div>
            )}

            {/* ---------------- Puja ---------------- */}
            {step === S.puja && (
              <div>
                <StepTitle title="Which puja would you like to perform?" subtitle={city ? `Showing pujas with verified pandits in ${city.name}.` : 'Choose a ceremony.'} />
                <div className="relative max-w-md mb-6">
                  <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-charcoal-400 pointer-events-none" />
                  <input value={pujaSearch} onChange={(e) => setPujaSearch(e.target.value)} placeholder="Search pujas…" aria-label="Search pujas" className="input pl-11 rounded-full" />
                </div>
                {!availability ? (
                  <LoadingState label="Checking what's available in your city…" />
                ) : visiblePujas.length === 0 ? (
                  <div className="card p-6 text-center">
                    <p className="font-display text-xl font-semibold text-charcoal-800">
                      {cityPujas.length === 0 ? `No pujas are available in ${city?.name} yet` : 'No pujas match your search'}
                    </p>
                    <p className="text-sm text-charcoal-500 mt-1">
                      {cityPujas.length === 0 ? 'Verified pandits in your city will appear here as they join. Try a nearby city.' : 'Try a different name or clear the search.'}
                    </p>
                    {cityPujas.length === 0 && <button onClick={openPicker} className="btn-outline mt-4">Change City</button>}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                    {visiblePujas.map((p) => {
                      const active = puja?.id === p.id;
                      return (
                        <button key={p.id} onClick={() => choosePuja(p)}
                          className={cn('group relative text-left rounded-2xl overflow-hidden border-2 bg-cream-50 transition-all duration-300 hover:shadow-card', active ? 'border-primary-600 shadow-card' : 'border-cream-300 hover:border-accent-300')}>
                          <div className="aspect-[16/9] overflow-hidden bg-gradient-to-br from-cream-100 to-cream-200 relative">
                            {p.image_url && <img src={p.image_url} alt="" loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />}
                            {active && <span className="absolute top-3 right-3 w-7 h-7 rounded-full bg-primary-700 text-cream-50 flex items-center justify-center shadow"><Check size={15} strokeWidth={3} /></span>}
                          </div>
                          <div className="p-4">
                            {p.category && <p className="text-[11px] uppercase tracking-[.14em] text-accent-700 font-semibold">{p.category.name}</p>}
                            <h3 className="font-display text-lg font-semibold text-charcoal-800">{p.name}</h3>
                            <p className="text-xs text-charcoal-500 mt-1 line-clamp-2">{p.short_description}</p>
                            <div className="flex items-center justify-between mt-3 text-sm">
                              <span className="font-semibold text-primary-700">From {formatINR(p.starting_price)}</span>
                              <span className="text-xs text-charcoal-500 flex items-center gap-1"><Clock size={12} /> {formatDuration(p.duration_mins)}</span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ---------------- Package (with puja details) ---------------- */}
            {step === S.pkg && puja && (
              <div>
                <StepTitle title={puja.name} subtitle="Read about the ceremony, then choose a package." />
                <div className="card p-5 sm:p-6 mb-6">
                  <p className="text-sm text-charcoal-600 leading-relaxed">{puja.description}</p>
                  <div className="grid sm:grid-cols-3 gap-4 mt-5 text-sm">
                    <Fact icon={Clock} label="Duration" value={formatDuration(puja.duration_mins)} />
                    <Fact icon={Award} label="Category" value={puja.category?.name || 'Puja'} />
                    <Fact icon={MapPin} label="City" value={city?.name || ''} />
                  </div>
                  {(puja.benefits?.length || 0) > 0 && (
                    <div className="mt-5">
                      <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-500 mb-2">Purpose</p>
                      <ul className="flex flex-wrap gap-2">{puja.benefits!.map((b) => <li key={b} className="chip">{b}</li>)}</ul>
                    </div>
                  )}
                  {(puja.samagri_items?.length || 0) > 0 && (
                    <details className="mt-5 group">
                      <summary className="cursor-pointer text-sm font-semibold text-primary-700">Samagri needed for this puja ({puja.samagri_items!.length} items)</summary>
                      <ul className="mt-3 grid sm:grid-cols-2 gap-1.5 text-sm text-charcoal-600">
                        {puja.samagri_items!.map((s) => <li key={s} className="flex items-center gap-2"><Check size={13} className="text-success-600 shrink-0" /> {s}</li>)}
                      </ul>
                    </details>
                  )}
                </div>

                {packages === null ? (
                  <LoadingState label="Loading packages…" />
                ) : packages.length === 0 ? (
                  <Notice tone="warning">Packages for this puja are not set up yet. Please choose another puja or check back soon.</Notice>
                ) : (
                  <div className={cn('grid gap-4', packages.length > 1 && 'md:grid-cols-2 xl:grid-cols-3')}>
                    {packages.map((k) => <PackageCard key={k.id} pkg={k} active={pkg?.id === k.id} onSelect={() => setPkg(k)} />)}
                  </div>
                )}
                <p className="text-xs text-charcoal-500 mt-4 flex items-start gap-1.5"><Info size={13} className="shrink-0 mt-0.5" /> Some pandits set their own dakshina above the package price. You'll see the exact total before you confirm.</p>
              </div>
            )}

            {/* ---------------- Language + ritual preference ---------------- */}
            {step === S.lang && (
              <div>
                <StepTitle title="Language and traditions" subtitle="Choose the language for the mantras and explanations, and tell us about your family's customs." />
                <div className="card p-5 sm:p-6">
                  <p className="label"><Languages size={14} /> Language</p>
                  {languageOptions.length === 0 ? (
                    <p className="text-sm text-charcoal-500">No pandit offering this puja in {city?.name} has listed their languages yet.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {languageOptions.map((l) => (
                        <button key={l} onClick={() => setLanguage(l)} aria-pressed={language === l}
                          className={cn('px-4 py-2.5 rounded-xl text-sm border-2 transition-all', language === l ? 'border-primary-700 bg-primary-50 text-primary-800 font-semibold' : 'border-cream-300 text-charcoal-600 hover:border-accent-300 bg-cream-50')}>
                          {l}
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-charcoal-500 mt-2">Only languages spoken by available pandits{pandit && !matchMe ? ` (${pandit.display_name})` : ''} are shown.</p>
                  {attempted && !language && <p className="text-xs text-error-600 mt-2">Please choose a language.</p>}

                  <div className="heritage-rule my-6" />

                  <p className="label">Regional tradition</p>
                  <div className="flex flex-wrap gap-2">
                    {TRADITIONS.map((t) => (
                      <button key={t} onClick={() => setTradition(t)} aria-pressed={tradition === t}
                        className={cn('chip', tradition === t && 'chip-active')}>{t}</button>
                    ))}
                  </div>
                  <label className="label mt-5" htmlFor="ritual-notes">Ritual requirements (optional)</label>
                  <textarea id="ritual-notes" value={ritualNotes} onChange={(e) => setRitualNotes(e.target.value.slice(0, 400))} rows={3} className="input resize-none"
                    placeholder="For example: Kuladevata, specific mantras, family customs or rituals you'd like included" />
                  <p className="text-[11px] text-charcoal-500 mt-1 text-right">{ritualNotes.length}/400</p>
                </div>
              </div>
            )}

            {/* ---------------- Pandit ---------------- */}
            {step === S.pandit && (
              <div>
                <StepTitle title="Choose your pandit" subtitle={`Verified pandits in ${city?.name} who perform ${puja?.name} in ${language}.`} />
                {preselectedUnavailable && (
                  <Notice tone="warning">{pandit!.display_name} isn't available for {puja?.name} in {city?.name} in {language}. Please choose another pandit below.</Notice>
                )}
                {panditOptions.length > 0 && (
                  <button onClick={() => { setMatchMe(true); setPandit(null); }}
                    className={cn('w-full p-5 mb-4 rounded-2xl border-2 flex items-center gap-4 text-left transition-all', matchMe ? 'border-primary-600 bg-primary-50/50' : 'border-dashed border-accent-300 bg-accent-50/40 hover:bg-accent-50')}>
                    <span className="w-14 h-14 rounded-full bg-gradient-to-br from-accent-200 to-accent-400 flex items-center justify-center shrink-0"><Users size={22} className="text-charcoal-900" /></span>
                    <span className="flex-1">
                      <span className="block font-display text-lg font-semibold text-charcoal-800">Match me with a pandit</span>
                      <span className="block text-xs text-charcoal-500 mt-0.5">Our team assigns one of the {panditOptions.length} suitable pandit{panditOptions.length === 1 ? '' : 's'} below and confirms with you.</span>
                    </span>
                    {matchMe && <Check size={18} className="text-primary-700 shrink-0" />}
                  </button>
                )}
                {panditOptions.length === 0 ? (
                  <div className="card p-6 text-center">
                    <p className="font-display text-xl font-semibold text-charcoal-800">No pandit is available for this combination</p>
                    <p className="text-sm text-charcoal-500 mt-1">No verified pandit in {city?.name} performs {puja?.name} in {language} yet. Try another language.</p>
                    <button onClick={() => goTo(S.lang)} className="btn-outline mt-4">Change Language</button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {panditOptions.map((p) => {
                      const active = !matchMe && pandit?.id === p.id;
                      return (
                        <button key={p.id} onClick={() => { setMatchMe(false); setPandit(p); setTime(''); }}
                          className={cn('relative p-4 rounded-2xl border-2 bg-cream-50 flex items-start gap-4 text-left transition-all hover:shadow-card', active ? 'border-primary-600' : 'border-cream-300 hover:border-accent-300')}>
                          <div className="relative w-16 h-16 shrink-0">
                            <div className="w-16 h-16 rounded-full overflow-hidden bg-cream-200 ring-2 ring-accent-300 ring-offset-2 flex items-center justify-center font-display text-2xl text-primary-400">
                              {p.photo_url ? <img src={p.photo_url} alt="" className="w-full h-full object-cover" /> : p.display_name[0]}
                            </div>
                            <BadgeCheck size={18} className="absolute -bottom-1 -right-1 text-success-600 fill-cream-50" aria-label="Verified" />
                          </div>
                          <div className="flex-1 min-w-0 pr-6">
                            <p className="font-display text-lg font-semibold text-charcoal-800 truncate">{p.display_name}</p>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <Stars rating={p.rating} size={12} />
                              <span className="text-xs text-charcoal-500">{p.total_reviews > 0 ? `${formatRating(p.rating)} (${p.total_reviews})` : 'New'} · {p.experience_years} yrs</span>
                            </div>
                            <p className="text-xs text-charcoal-500 mt-1 truncate"><Languages size={11} className="inline mr-1" />{p.languages.join(', ')}</p>
                            <p className="text-xs text-charcoal-500 mt-0.5 truncate"><MapPin size={11} className="inline mr-1" />{displayCase(p.location)}</p>
                            {p.specializations.length > 0 && <p className="text-[11px] text-primary-700 mt-1.5 line-clamp-1">{p.specializations.slice(0, 3).join(' · ')}</p>}
                          </div>
                          {active && <span className="absolute top-3 right-3 w-6 h-6 rounded-full bg-primary-700 text-cream-50 flex items-center justify-center"><Check size={13} strokeWidth={3} /></span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ---------------- Date & time ---------------- */}
            {step === S.when && (
              <div>
                <StepTitle title="When should the puja take place?"
                  subtitle={matchMe ? 'Pick a day and time. We will confirm a pandit who is free then.' : `Showing ${pandit?.display_name}'s availability.`} />
                <div className="card p-5 sm:p-6">
                  <p className="label"><Calendar size={14} /> Choose a date</p>
                  <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-2 -mx-1 px-1">
                    {upcomingDays.map((iso) => {
                      const [y, m, d] = iso.split('-').map(Number);
                      const dt = new Date(y, m - 1, d);
                      const active = date === iso;
                      const blocked = dayBlocked(iso);
                      return (
                        <button key={iso} onClick={() => { setDate(iso); setTime(''); }} disabled={blocked}
                          aria-label={`${prettyDate(iso)}${blocked ? ', not available' : ''}`}
                          className={cn('shrink-0 w-16 py-3 rounded-2xl border-2 text-center transition-all disabled:opacity-40 disabled:cursor-not-allowed',
                            active ? 'border-primary-700 bg-primary-700 text-cream-50 shadow-card' : 'border-cream-300 bg-cream-50 hover:border-accent-300')}>
                          <span className={cn('block text-[11px] uppercase tracking-wider', active ? 'text-accent-200' : 'text-charcoal-500')}>{dt.toLocaleDateString('en-IN', { weekday: 'short' })}</span>
                          <span className="block font-display text-2xl font-semibold leading-tight">{d}</span>
                          <span className={cn('block text-[11px]', active ? 'text-cream-100/80' : 'text-charcoal-500')}>{dt.toLocaleDateString('en-IN', { month: 'short' })}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 mt-3">
                    <label htmlFor="other-date" className="text-xs text-charcoal-500">Or pick another date:</label>
                    <input id="other-date" type="date" min={today} max={addDaysISO(today, 365)} value={date} onChange={(e) => { setDate(e.target.value); setTime(''); }} className="input w-auto py-2" />
                  </div>
                  {date && (dayBlocked(date)
                    ? <p className="text-sm text-error-600 mt-4">{pandit?.display_name} is not available on this date. Please choose another day.</p>
                    : <p className="text-sm text-primary-800 font-medium mt-4 flex items-center gap-2"><Check size={15} className="text-success-600" /> {prettyDate(date)}</p>)}

                  <div className="heritage-rule my-6" />

                  <p className="label"><Clock size={14} /> Choose a start time ({formatDuration(durationMins)} ceremony)</p>
                  {!date ? (
                    <p className="text-sm text-charcoal-500">Choose a date to see available times.</p>
                  ) : (
                    <div className="space-y-4">
                      {slotGroups.map(({ label, icon: Icon, slots }) => (
                        <div key={label}>
                          <p className="text-xs text-charcoal-500 flex items-center gap-1.5 mb-2"><Icon size={13} className="text-accent-600" /> {label}</p>
                          <div className="flex flex-wrap gap-2">
                            {slots.map((t) => {
                              const issue = slotIssue(t);
                              return (
                                <button key={t} onClick={() => setTime(t)} disabled={Boolean(issue)} title={issue || undefined}
                                  aria-label={issue ? `${t}, ${issue}` : t}
                                  className={cn('px-4 py-2.5 rounded-xl text-sm border-2 transition-all disabled:opacity-40 disabled:cursor-not-allowed disabled:line-through',
                                    time === t ? 'border-primary-700 bg-primary-50 text-primary-800 font-semibold' : 'border-cream-300 text-charcoal-600 hover:border-accent-300 bg-cream-50')}>
                                  {t}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                      {!matchMe && schedule && schedule.weekly.length === 0 && (
                        <p className="text-xs text-charcoal-500">This pandit hasn't published working hours yet. They'll confirm the time when they accept.</p>
                      )}
                    </div>
                  )}
                  {attempted && (!date || !time) && <p className="text-xs text-error-600 mt-4">Please choose both a date and an available time.</p>}
                </div>
              </div>
            )}

            {/* ---------------- Details ---------------- */}
            {step === S.details && (
              <div>
                <StepTitle title="Booking details" subtitle="Who should the pandit coordinate with, and where?" />
                <div className="card p-5 sm:p-6 grid sm:grid-cols-2 gap-5">
                  <Field id="bk-name" label="Full name" icon={User} error={err('name')}>
                    <input id="bk-name" type="text" autoComplete="name" value={details.name} onChange={(e) => setDetails({ ...details, name: e.target.value })} className={cn('input', err('name') && 'input-error')} />
                  </Field>
                  <Field id="bk-phone" label="Contact number" icon={Phone} error={err('phone')}>
                    <input id="bk-phone" type="tel" inputMode="tel" autoComplete="tel" value={details.phone} onChange={(e) => setDetails({ ...details, phone: e.target.value })} placeholder="+91 98765 43210" className={cn('input', err('phone') && 'input-error')} />
                  </Field>
                  <Field id="bk-email" label="Email (optional)" icon={Mail} error={err('email')} className="sm:col-span-2">
                    <input id="bk-email" type="email" autoComplete="email" value={details.email} onChange={(e) => setDetails({ ...details, email: e.target.value })} className={cn('input', err('email') && 'input-error')} />
                  </Field>
                  <Field id="bk-address" label="Full address" icon={MapPin} error={err('address')} className="sm:col-span-2">
                    <textarea id="bk-address" autoComplete="street-address" value={details.address} onChange={(e) => setDetails({ ...details, address: e.target.value })} placeholder="House or flat number, street, area, landmark" rows={3} className={cn('input resize-none', err('address') && 'input-error')} />
                  </Field>
                  <Field id="bk-city" label="City">
                    <div className="input flex items-center justify-between bg-cream-100">
                      <span>{city?.name}</span>
                      <button type="button" onClick={() => goTo(S.city)} className="text-xs text-primary-700 hover:underline">Change</button>
                    </div>
                  </Field>
                  <Field id="bk-pin" label="PIN code (optional)" error={err('pincode')}>
                    <input id="bk-pin" type="text" inputMode="numeric" autoComplete="postal-code" maxLength={6} value={details.pincode} onChange={(e) => setDetails({ ...details, pincode: e.target.value.replace(/\D/g, '') })} className={cn('input', err('pincode') && 'input-error')} />
                  </Field>
                  <Field id="bk-gotra" label="Gotra (if required)">
                    <input id="bk-gotra" type="text" maxLength={80} value={details.gotra} onChange={(e) => setDetails({ ...details, gotra: e.target.value })} placeholder="For example: Kashyap" className="input" />
                  </Field>
                  <Field id="bk-muhurat" label="Muhurat preference (optional)">
                    <input id="bk-muhurat" type="text" maxLength={300} value={details.muhurat} onChange={(e) => setDetails({ ...details, muhurat: e.target.value })} placeholder="For example: within Abhijit Muhurat" className="input" />
                  </Field>
                  {pkg && pkg.samagri_charge === 0 && (
                    <div className="sm:col-span-2">
                      <p className="label"><PackageIcon size={14} /> Samagri</p>
                      <div className="grid sm:grid-cols-2 gap-2">
                        {([['own', 'I will arrange the samagri', 'The pandit shares a checklist before the puja.'], ['separate', 'I will buy it from the PujaNow store', 'Order items separately from the Samagri store.']] as const).map(([v, t, d]) => (
                          <button key={v} type="button" onClick={() => setSamagriOption(v)} aria-pressed={samagriOption === v}
                            className={cn('text-left rounded-2xl border-2 p-3.5 transition-colors', samagriOption === v ? 'border-primary-600 bg-primary-50/50' : 'border-cream-300 hover:border-accent-300 bg-cream-50')}>
                            <span className="block text-sm font-semibold text-charcoal-800">{t}</span>
                            <span className="block text-xs text-charcoal-500 mt-0.5">{d}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <Field id="bk-notes" label="Special instructions (optional)" className="sm:col-span-2">
                    <textarea id="bk-notes" value={details.instructions} onChange={(e) => setDetails({ ...details, instructions: e.target.value.slice(0, 500) })} placeholder="Parking, floor, items you already have…" rows={3} className="input resize-none" />
                  </Field>
                </div>
              </div>
            )}

            {/* ---------------- Review ---------------- */}
            {step === S.review && (
              <div>
                <StepTitle title="Review your booking" subtitle="Check every detail. The price below is calculated by PujaNow's server." />
                <div className="card overflow-hidden">
                  <dl className="divide-y divide-cream-200">
                    <ReviewRow label="Puja" value={`${puja?.name} · ${pkg ? TIER_LABEL[pkg.tier] : ''} package`} onEdit={() => goTo(S.pkg)} />
                    <ReviewRow label="Language" value={[language, tradition !== 'No preference' ? `${tradition} tradition` : '', ritualNotes].filter(Boolean).join(' · ')} onEdit={() => goTo(S.lang)} />
                    <ReviewRow label="Pandit" value={panditLabel} onEdit={() => goTo(S.pandit)} />
                    <ReviewRow label="Date & time" value={`${prettyDate(date)} · ${time}`} onEdit={() => goTo(S.when)} />
                    <ReviewRow label="Contact" value={`${details.name} · ${details.phone}${details.email ? ` · ${details.email}` : ''}`} onEdit={() => goTo(S.details)} />
                    <ReviewRow label="Address" value={`${details.address}, ${city?.name}${details.pincode ? ` ${details.pincode}` : ''}`} onEdit={() => goTo(S.details)} />
                    {(details.gotra || details.muhurat) && <ReviewRow label="Gotra / muhurat" value={[details.gotra && `Gotra: ${details.gotra}`, details.muhurat].filter(Boolean).join(' · ')} onEdit={() => goTo(S.details)} />}
                  </dl>
                </div>
                <div className="mt-6">
                  <PriceBreakdown quote={quote} error={quoteError} pkg={pkg} />
                </div>
              </div>
            )}

            {/* ---------------- Payment ---------------- */}
            {step === S.pay && (
              <div>
                <StepTitle title="Payment" subtitle="Choose how you'd like to pay." />
                {!profile && (
                  <Notice tone="warning">Please <Link to={`/auth?next=${encodeURIComponent(path)}`} className="underline font-semibold">sign in</Link> to submit your booking.</Notice>
                )}
                <div className="grid sm:grid-cols-2 gap-3">
                  {plans.map((p) => {
                    const { label, desc, icon: Icon } = PLAN_INFO[p];
                    const active = plan === p;
                    const extra = p === 'advance' && settings ? ` ${settings.advance_percent}% now.` : '';
                    return (
                      <button key={p} onClick={() => setPlan(p)} aria-pressed={active}
                        className={cn('flex items-start gap-3 p-4 rounded-2xl border-2 text-left transition-all bg-cream-50', active ? 'border-primary-600 bg-primary-50/50 shadow-soft' : 'border-cream-300 hover:border-accent-300')}>
                        <span className={cn('w-11 h-11 rounded-xl flex items-center justify-center shrink-0', active ? 'bg-primary-700 text-cream-50' : 'bg-cream-200 text-charcoal-600')}><Icon size={19} /></span>
                        <span className="flex-1">
                          <span className="block text-sm font-semibold text-charcoal-800">{label}{p === 'advance' && settings ? ` (${settings.advance_percent}%)` : ''}</span>
                          <span className="block text-xs text-charcoal-500 mt-0.5">{desc}{extra}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                {settings && !settings.online_payments_enabled && (
                  <p className="text-xs text-charcoal-500 mt-3 flex items-start gap-1.5"><Info size={13} className="shrink-0 mt-0.5" /> Online payment is not available yet. You can pay the pandit after the puja.</p>
                )}

                <div className="mt-6"><PriceBreakdown quote={quote} error={quoteError} pkg={pkg} plan={plan} /></div>

                <div className="card p-5 mt-6">
                  <p className="font-semibold text-charcoal-800 flex items-center gap-2"><ShieldCheck size={16} className="text-primary-600" /> Cancellation and refund policy</p>
                  {rules.length === 0 ? (
                    <p className="text-sm text-charcoal-500 mt-2">The cancellation policy could not be loaded. Please contact support before paying.</p>
                  ) : (
                    <ul className="mt-3 divide-y divide-cream-200 text-sm">
                      {rules.map((r) => (
                        <li key={r.stage} className="flex items-center justify-between gap-4 py-2">
                          <span className="text-charcoal-600">{r.label}</span>
                          <span className="font-semibold text-charcoal-800 shrink-0">{r.refund_percent > 0 ? `${r.refund_percent}% refund` : 'No refund'}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="text-xs text-charcoal-500 mt-3">Refunds apply to amounts paid online and are reviewed by our team before they are issued to your original payment method. If a pandit declines or cancels, anything you paid is refunded in full.</p>
                  <label className="flex items-start gap-2.5 mt-4 text-sm text-charcoal-700 cursor-pointer">
                    <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 w-4 h-4 accent-primary-700" />
                    I have read the cancellation and refund policy.
                  </label>
                  {attempted && !agreed && <p className="text-xs text-error-600 mt-2">Please confirm you have read the policy.</p>}
                </div>

                {submitError && <div className="mt-4"><Notice tone="error">{submitError}</Notice></div>}
              </div>
            )}

            {/* ---------------- Confirmation ---------------- */}
            {step === S.done && booking && (
              <Confirmation booking={booking} paymentNote={paymentNote} panditLabel={panditLabel} onRetryPay={async () => {
                setPaymentNote('');
                try { const b = await payForBooking(booking); setBooking(b); show('Payment received. Thank you!', 'success'); }
                catch (e) { setPaymentNote((e as Error).message); }
              }} />
            )}

            {step < S.done && (
              <div className="hidden lg:flex justify-between mt-8">
                <button onClick={prev} disabled={step === 0} className="btn-ghost disabled:opacity-30"><ChevronLeft size={16} /> Back</button>
                {step < S.pay ? (
                  <button onClick={next} className={cn('btn-primary btn-lg', !canProceed() && 'opacity-60')}>Continue <ChevronRight size={16} /></button>
                ) : (
                  <button onClick={() => (canProceed() ? submitBooking() : setAttempted(true))} disabled={submitting || !profile} className="btn-primary btn-lg">
                    {submitting ? 'Submitting…' : plan === 'pay_later' ? 'Confirm Booking' : 'Confirm and Pay'} <Check size={16} />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Summary */}
          {step < S.done && (
            <aside className="hidden lg:block sticky top-44">
              <div className="rounded-3xl bg-cream-50 border border-cream-300 shadow-card overflow-hidden">
                <div className="surface-dark px-5 py-4">
                  <p className="relative text-[11px] uppercase tracking-[.2em] text-accent-200">Your booking</p>
                  <p className="relative font-display text-xl font-semibold text-cream-50 mt-0.5">{puja?.name || 'Choose a puja'}</p>
                </div>
                <ul className="p-5 space-y-3.5 text-sm">
                  <SummaryRow icon={MapPin} label="City" value={city?.name || 'Not selected'} />
                  <SummaryRow icon={PackageIcon} label="Package" value={pkg ? TIER_LABEL[pkg.tier] : 'Not selected'} />
                  <SummaryRow icon={Languages} label="Language" value={language || 'Not selected'} />
                  <SummaryRow icon={User} label="Pandit" value={matchMe ? 'Best match' : pandit?.display_name || 'Not selected'} />
                  <SummaryRow icon={Calendar} label="Date" value={date ? prettyDate(date) : 'Not selected'} />
                  <SummaryRow icon={Clock} label="Time" value={time || 'Not selected'} />
                </ul>
                <div className="px-5 py-4 border-t border-dashed border-cream-400 flex items-baseline justify-between">
                  <span className="text-sm text-charcoal-500">{quote ? 'Total' : 'Package price'}</span>
                  <span className="font-display text-2xl font-semibold text-primary-700">{summaryPrice ? formatINR(summaryPrice) : 'Not selected'}</span>
                </div>
              </div>
              <p className="text-[11px] text-charcoal-500 text-center mt-3 flex items-center justify-center gap-1.5"><ShieldCheck size={12} /> Prices are confirmed by the server before booking</p>
            </aside>
          )}
        </div>
      </div>

      {step < S.done && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-cream-50/95 backdrop-blur-xl border-t border-cream-300 px-4 py-3 shadow-[0_-8px_30px_-12px_rgba(37,32,30,.25)]">
          <div className="flex items-center gap-3">
            <button onClick={prev} disabled={step === 0} className="icon-btn border border-cream-300 disabled:opacity-30" aria-label="Back"><ChevronLeft size={18} /></button>
            <div className="flex-1 min-w-0">
              <p className="text-[11px] text-charcoal-500 truncate">{puja?.name || 'No puja selected'}</p>
              <p className="font-display text-lg font-semibold text-primary-700 leading-tight">{summaryPrice ? formatINR(summaryPrice) : STEPS[step]}</p>
            </div>
            {step < S.pay ? (
              <button onClick={next} className={cn('btn-primary px-5 py-3', !canProceed() && 'opacity-60')}>Continue <ChevronRight size={16} /></button>
            ) : (
              <button onClick={() => (canProceed() ? submitBooking() : setAttempted(true))} disabled={submitting || !profile} className="btn-primary px-5 py-3">
                {submitting ? 'Submitting…' : plan === 'pay_later' ? 'Confirm' : 'Pay'} <Check size={16} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- pieces

function PackageCard({ pkg, active, onSelect }: { pkg: PujaPackage; active: boolean; onSelect: () => void }) {
  return (
    <button onClick={onSelect} aria-pressed={active}
      className={cn('relative text-left rounded-2xl border-2 bg-cream-50 p-5 flex flex-col transition-all hover:shadow-card', active ? 'border-primary-600 shadow-card' : 'border-cream-300 hover:border-accent-300')}>
      {active && <span className="absolute top-4 right-4 w-6 h-6 rounded-full bg-primary-700 text-cream-50 flex items-center justify-center"><Check size={13} strokeWidth={3} /></span>}
      <p className="text-[11px] uppercase tracking-[.18em] text-accent-700 font-semibold">{TIER_LABEL[pkg.tier]}</p>
      <p className="font-display text-xl font-semibold text-charcoal-800 pr-8">{pkg.name}</p>
      <p className="font-display text-2xl font-semibold text-primary-700 mt-2">{formatINR(pkg.dakshina + pkg.samagri_charge)}</p>
      <p className="text-[11px] text-charcoal-500">
        Dakshina {formatINR(pkg.dakshina)}{pkg.samagri_charge > 0 ? ` + samagri ${formatINR(pkg.samagri_charge)}` : ''}
      </p>
      {pkg.description && <p className="text-sm text-charcoal-600 mt-3">{pkg.description}</p>}
      {pkg.inclusions.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-sm">
          {pkg.inclusions.map((i) => <li key={i} className="flex items-start gap-2 text-charcoal-700"><Check size={14} className="text-success-600 shrink-0 mt-0.5" /> {i}</li>)}
        </ul>
      )}
      {pkg.exclusions.length > 0 && (
        <ul className="mt-3 pt-3 border-t border-dashed border-cream-400 space-y-1.5 text-sm">
          {pkg.exclusions.map((i) => <li key={i} className="flex items-start gap-2 text-charcoal-500"><X size={14} className="text-charcoal-400 shrink-0 mt-0.5" /> Not included: {i}</li>)}
        </ul>
      )}
    </button>
  );
}

function PriceBreakdown({ quote, error, pkg, plan }: { quote: PriceQuote | null; error: string; pkg: PujaPackage | null; plan?: PaymentPlan }) {
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!quote) return <div className="card"><LoadingState label="Calculating your price…" /></div>;
  const rows: [string, number, boolean?][] = [
    ['Pandit dakshina', quote.dakshina],
    ['Samagri charges', quote.samagri],
    ['Platform fee', quote.platform_fee],
    ['Taxes', quote.tax],
  ];
  return (
    <div className="card p-5 sm:p-6">
      <p className="font-semibold text-charcoal-800">Price breakdown{pkg ? ` · ${TIER_LABEL[pkg.tier]} package` : ''}</p>
      <dl className="mt-3 space-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4"><dt className="text-charcoal-600">{label}</dt><dd className="text-charcoal-800 tabular-nums">{formatINR(value)}</dd></div>
        ))}
        {quote.discount > 0 && (
          <div className="flex justify-between gap-4"><dt className="text-success-700">Discount</dt><dd className="text-success-700 tabular-nums">-{formatINR(quote.discount)}</dd></div>
        )}
        <div className="flex justify-between gap-4 pt-3 mt-1 border-t border-dashed border-cream-400">
          <dt className="font-semibold text-charcoal-800">Total payable</dt>
          <dd className="font-display text-2xl font-semibold text-primary-700 tabular-nums">{formatINR(quote.total)}</dd>
        </div>
        {plan && plan !== 'pay_later' && (
          <>
            <div className="flex justify-between gap-4 text-primary-800 font-semibold"><dt>Pay now</dt><dd className="tabular-nums">{formatINR(quote.due_now)}</dd></div>
            {quote.due_now < quote.total && <div className="flex justify-between gap-4 text-charcoal-600"><dt>Pay after the puja</dt><dd className="tabular-nums">{formatINR(quote.total - quote.due_now)}</dd></div>}
          </>
        )}
        {plan === 'pay_later' && <p className="text-xs text-charcoal-500 pt-1">Nothing is charged now. You pay {formatINR(quote.total)} after the puja.</p>}
      </dl>
    </div>
  );
}

function Confirmation({ booking, paymentNote, panditLabel, onRetryPay }: { booking: Booking; paymentNote: string; panditLabel: string; onRetryPay: () => void }) {
  const paid = booking.amount_paid || 0;
  const needsPayment = (booking.payment_plan === 'full' || booking.payment_plan === 'advance') && paid < (booking.advance_amount || 0);
  return (
    <div className="max-w-xl mx-auto text-center py-6">
      <div className="relative w-24 h-24 mx-auto">
        <span className="absolute inset-0 rounded-full bg-accent-200 animate-ping opacity-40" />
        <span className="relative w-24 h-24 rounded-full bg-gradient-to-br from-accent-200 to-accent-400 flex items-center justify-center shadow-glow">
          <PartyPopper size={38} className="text-primary-800" />
        </span>
      </div>
      <h2 className="font-display text-4xl font-semibold text-charcoal-800 mt-7">Booking request received</h2>
      <p className="text-charcoal-500 mt-3">
        {booking.pandit_id ? 'The pandit will accept or decline your request. We will notify you.' : 'Our team will assign a suitable pandit and notify you.'}
      </p>

      {needsPayment && (
        <div className="mt-6 text-left">
          <Notice tone="warning">
            <span className="block font-semibold">Payment pending</span>
            {paymentNote || 'Your payment has not been completed.'} The pandit can accept once the payment is received.
            <button onClick={onRetryPay} className="btn-primary mt-3 w-full sm:w-auto">Pay {formatINR(booking.advance_amount ? booking.advance_amount - paid : booking.amount - paid)} Now</button>
          </Notice>
        </div>
      )}

      <div className="card p-6 mt-8 text-left">
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-dashed border-cream-400">
          <span className="text-sm text-charcoal-500">Booking ID</span>
          <span className="font-display text-xl font-semibold text-primary-700 tracking-wide">{booking.booking_ref}</span>
        </div>
        <dl className="space-y-2.5 text-sm">
          {[
            ['Puja', `${booking.puja_name}${booking.package_tier ? ` (${TIER_LABEL[booking.package_tier]})` : ''}`],
            ['Pandit', booking.pandit_name || panditLabel],
            ['Date & time', `${prettyDate(booking.scheduled_date)} · ${booking.scheduled_time}`],
            ['City', booking.city],
            ['Total', formatINR(booking.amount)],
            ['Paid online', formatINR(paid)],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4"><dt className="text-charcoal-500">{k}</dt><dd className="font-medium text-charcoal-700 text-right">{v}</dd></div>
          ))}
          <div className="flex justify-between"><dt className="text-charcoal-500">Status</dt><dd><span className="badge bg-warning-100 text-warning-700">Awaiting pandit</span></dd></div>
        </dl>
      </div>

      <div className="flex flex-wrap gap-3 mt-8 justify-center">
        <Link to="/dashboard/bookings" className="btn-primary btn-lg">View My Bookings</Link>
        {booking.samagri_option === 'separate' && <Link to="/samagri" className="btn-outline btn-lg">Shop Samagri</Link>}
      </div>
    </div>
  );
}

function Notice({ tone, children }: { tone: 'warning' | 'error' | 'info'; children: React.ReactNode }) {
  const styles = { warning: 'bg-warning-50 border-warning-200 text-warning-800', error: 'bg-error-50 border-error-200 text-error-700', info: 'bg-accent-50 border-accent-200 text-charcoal-700' };
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cn('border text-sm rounded-2xl px-4 py-3 mb-4 flex items-start gap-2', styles[tone])}>
      <AlertCircle size={16} className="shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}

function StepTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-6">
      <h2 className="font-display text-2xl sm:text-3xl font-semibold text-charcoal-800">{title}</h2>
      <p className="text-sm text-charcoal-500 mt-1">{subtitle}</p>
    </div>
  );
}

function Fact({ icon: Icon, label, value }: { icon: typeof User; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-9 h-9 rounded-xl bg-primary-50 text-primary-700 flex items-center justify-center shrink-0"><Icon size={16} /></span>
      <span><span className="block text-[11px] text-charcoal-500">{label}</span><span className="block font-medium text-charcoal-800">{value}</span></span>
    </div>
  );
}

function Field({ id, label, icon: Icon, error, className, children }: { id: string; label: string; icon?: typeof User; error?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="label">{Icon && <Icon size={14} className="text-charcoal-400" />} {label}</label>
      {children}
      {error && <p className="text-xs text-error-600 mt-1.5" role="alert">{error}</p>}
    </div>
  );
}

function ReviewRow({ label, value, onEdit }: { label: string; value: string; onEdit: () => void }) {
  return (
    <div className="flex items-start gap-4 px-5 sm:px-6 py-4">
      <dt className="w-24 sm:w-28 shrink-0 text-xs uppercase tracking-wider text-charcoal-500 pt-0.5">{label}</dt>
      <dd className="flex-1 min-w-0 text-sm font-medium text-charcoal-700 break-words">{value}</dd>
      <button onClick={onEdit} className="text-xs text-primary-700 hover:underline flex items-center gap-1 shrink-0"><Pencil size={12} /> Edit</button>
    </div>
  );
}

function SummaryRow({ icon: Icon, label, value }: { icon: typeof User; label: string; value: string }) {
  return (
    <li className="flex items-start gap-3">
      <Icon size={15} className="text-primary-600 mt-0.5 shrink-0" />
      <span className="text-charcoal-500 w-16 shrink-0">{label}</span>
      <span className="flex-1 text-charcoal-700 font-medium text-right min-w-0 break-words">{value}</span>
    </li>
  );
}
