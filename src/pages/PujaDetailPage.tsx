import { useState, useEffect } from 'react';
import { Link, useRouter } from '@/lib/router';
import { fetchPujaBySlug, fetchPanditsForPuja, fetchPujas } from '@/lib/data';
import { fetchPackages, fetchQuote, eligiblePandits, TIER_LABEL } from '@/lib/marketplace';
import { useCity } from '@/lib/city';
import { useDocumentMeta } from '@/lib/seo';
import { SamagriChecklist } from '@/components/SamagriChecklist';
import { FaqAccordion, faqJsonLd } from '@/components/Accordion';
import type { Puja, Pandit, PujaPackage, PriceQuote, FaqItem } from '@/types';
import { LoadingState, ErrorState, Stars, Breadcrumbs, Reveal, Ornament } from '@/components/ui';
import { PujaCard } from '@/components/cards';
import { formatINR, formatDuration, formatRating, displayCase } from '@/lib/utils';
import {
  Clock, Calendar, MapPin, Flame, Check, BadgeCheck, ShieldCheck, MessageCircle,
  ArrowRight, Languages, CircleDot, X, Sparkles,
} from 'lucide-react';

// A general outline most Vedic pujas follow; the pandit adapts it to the specific ceremony.
const typicalFlow = [
  { title: 'Sankalp', desc: 'The family states its intention, names and gotra before the deity.' },
  { title: 'Ganesh Vandana', desc: 'Lord Ganesha is invoked first to remove obstacles from the ritual.' },
  { title: 'Kalash Sthapana & Avahan', desc: 'The sacred kalash is established and the main deity is invited.' },
  { title: 'Main Puja & Mantras', desc: 'Offerings, mantras and katha or path specific to this ceremony.' },
  { title: 'Havan / Aarti', desc: 'Offerings to the sacred fire where applicable, followed by aarti.' },
  { title: 'Prasad & Blessings', desc: 'Prasad is distributed and the family receives blessings.' },
];

// Shown after the puja's own FAQs: how booking works on PujaNow (true for every puja).
const bookingFaqs: FaqItem[] = [
  { question: 'Who performs the puja?', answer: 'A verified pandit who serves your city and speaks your chosen language. You can pick a pandit yourself or ask us to match one; the pandit confirms the booking before the date.' },
  { question: 'What does the estimated total include?', answer: 'Each package shows the pandit dakshina, any samagri included, the platform fee and taxes. The exact total, including the pandit\'s own rate if it is higher than the package, is shown before you confirm.' },
  { question: 'Can I cancel?', answer: 'Yes. The refund that applies at each stage is shown before you pay, and refunds for online payments are reviewed and returned to your original payment method.' },
];

export function PujaDetailPage({ slug }: { slug: string }) {
  const { navigate } = useRouter();
  const { city, availability, openPicker } = useCity();
  const [puja, setPuja] = useState<Puja | null>(null);
  const [allPandits, setPandits] = useState<Pandit[]>([]);
  const [packages, setPackages] = useState<PujaPackage[]>([]);
  const [related, setRelated] = useState<Puja[]>([]);
  const [quotes, setQuotes] = useState<Record<string, PriceQuote>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Estimated total per package from the server (fees and tax included), never calculated here.
  useEffect(() => {
    if (packages.length === 0) return;
    Promise.all(packages.map((k) => fetchQuote(k.id, null, 'pay_later').then((q) => [k.id, q] as const).catch(() => null)))
      .then((rows) => setQuotes(Object.fromEntries(rows.filter((r): r is readonly [string, PriceQuote] => Boolean(r)))));
  }, [packages]);

  const faqs = [...(puja?.faqs || []), ...bookingFaqs];
  useDocumentMeta(puja ? {
    title: `${puja.name}: Meaning, Ritual Steps, Samagri and Cost`,
    description: (puja.short_description || puja.description).slice(0, 155),
    path: `/pujas/${puja.slug}`,
    image: puja.image_url,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'Service', name: puja.name, description: puja.description, serviceType: 'Hindu puja ceremony', provider: { '@type': 'Organization', name: 'PujaNow' },
          ...(puja.starting_price > 0 ? { offers: { '@type': 'Offer', priceCurrency: 'INR', price: puja.starting_price } } : {}) },
        ...((puja.ritual_steps || []).length ? [{ '@type': 'HowTo', name: `How ${puja.name} is performed`, step: puja.ritual_steps!.map((s, i) => ({ '@type': 'HowToStep', position: i + 1, name: s.title, text: s.description })) }] : []),
        faqJsonLd(faqs),
      ],
    },
  } : null);

  useEffect(() => {
    setLoading(true);
    fetchPujaBySlug(slug)
      .then((p) => {
        if (!p) { setError('Puja not found'); return; }
        setPuja(p);
        fetchPanditsForPuja(p.id).then(setPandits).catch(() => {});
        fetchPackages(p.id).then(setPackages).catch(() => setPackages([]));
        fetchPujas()
          .then((all) => {
            const others = all.filter((x) => x.id !== p.id);
            const sameCategory = others.filter((x) => x.category_id && x.category_id === p.category_id);
            setRelated([...sameCategory, ...others.filter((x) => !sameCategory.includes(x))].slice(0, 3));
          })
          .catch(() => {});
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [slug]);

  if (loading) return <div className="pt-24"><LoadingState label="Loading puja details…" /></div>;
  if (error || !puja) return <div className="pt-24"><ErrorState message={error || 'Puja not found'} onRetry={() => navigate('/explore')} /></div>;

  const bookUrl = `/booking?puja=${puja.slug}`;
  // Only pandits who actually serve the selected city (no city chosen: all verified pandits for this puja).
  const pandits = city && availability ? eligiblePandits(allPandits, availability, null) : allPandits.filter((p) => p.verification_status === 'verified');
  const largeImage = puja.image_url?.replace('h=650&w=940', 'h=1080&w=1920');
  const steps = puja.ritual_steps || [];
  const flow = steps.length ? steps.map((s) => ({ title: s.title, desc: s.description })) : typicalFlow;
  // Occasions are stored lower-case for search; shown display-cased, without duplicates.
  const occasions = [...new Set((puja.occasions || []).map((o) => o.trim().toLowerCase()).filter(Boolean))];

  return (
    <div className="pb-24 lg:pb-0">
      {/* Hero */}
      <section className="relative min-h-[62vh] lg:min-h-[70vh] flex items-end overflow-hidden bg-charcoal-900">
        {largeImage && <img src={largeImage} alt={puja.name} className="absolute inset-0 w-full h-full object-cover animate-kenburns" />}
        <div className="absolute inset-0 bg-gradient-to-t from-charcoal-900 via-charcoal-900/50 to-charcoal-900/20" />
        <div className="absolute inset-0 bg-gradient-to-r from-primary-900/60 to-transparent" />
        <div className="section relative w-full pt-28 pb-12 lg:pb-16">
          <Breadcrumbs light items={[{ label: 'Home', to: '/' }, { label: 'Pujas', to: '/explore' }, ...(puja.category ? [{ label: puja.category.name, to: `/explore?category=${puja.category.slug}` }] : []), { label: puja.name }]} />
          <div className="max-w-3xl mt-6 animate-fade-up">
            {puja.category && <span className="badge bg-accent-400 text-charcoal-900 mb-4">{puja.category.name}</span>}
            <h1 className="font-display text-4xl sm:text-6xl font-semibold text-cream-50 text-balance">{puja.name}</h1>
            <p className="text-cream-100/80 text-lg mt-4 max-w-2xl">{puja.short_description || puja.description}</p>
            <div className="flex flex-wrap gap-3 mt-7">
              {[
                { icon: Clock, label: formatDuration(puja.duration_mins) },
                { icon: Flame, label: `${puja.popularity} bookings` },
                { icon: BadgeCheck, label: `${pandits.length || 'Verified'} pandit${pandits.length === 1 ? '' : 's'}` },
              ].map(({ icon: Icon, label }) => (
                <span key={label} className="flex items-center gap-2 text-sm text-cream-50 bg-cream-50/10 backdrop-blur-md border border-cream-50/15 rounded-full px-4 py-2">
                  <Icon size={15} className="text-accent-300" /> {label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      <div className="section py-12 lg:py-16 grid lg:grid-cols-[1fr_360px] gap-10 lg:gap-14 items-start">
        <div className="min-w-0 space-y-14">
          {/* About */}
          <Reveal>
            <p className="eyebrow mb-3">Significance</p>
            <h2 className="font-display text-3xl font-semibold text-charcoal-800">About this puja</h2>
            <p className="text-charcoal-600 leading-[1.85] mt-5 text-[17px] first-letter:font-display first-letter:text-5xl first-letter:font-semibold first-letter:text-primary-700 first-letter:float-left first-letter:mr-2 first-letter:leading-[.9]">
              {puja.description}
            </p>
            {puja.significance && (
              <blockquote className="mt-6 border-l-4 border-accent-400 bg-accent-50/60 rounded-r-2xl px-5 py-4 text-charcoal-700 leading-relaxed">
                {puja.significance}
              </blockquote>
            )}
            {occasions.length > 0 && (
              <div className="mt-6">
                <p className="text-xs font-semibold uppercase tracking-[.14em] text-charcoal-500 flex items-center gap-1.5"><Sparkles size={13} className="text-accent-600" /> Often performed for</p>
                <ul className="flex flex-wrap gap-2 mt-3" aria-label="Occasions">
                  {occasions.map((o) => (
                    <li key={o}>
                      <Link to={`/explore?q=${encodeURIComponent(o)}`} className="chip" aria-label={`Find pujas for ${displayCase(o)}`}>{displayCase(o)}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Reveal>

          {/* Benefits */}
          {puja.benefits && puja.benefits.length > 0 && (
            <Reveal>
              <p className="eyebrow mb-3">Blessings sought</p>
              <h2 className="font-display text-3xl font-semibold text-charcoal-800">Benefits of this puja</h2>
              <div className="grid sm:grid-cols-2 gap-3 mt-6">
                {puja.benefits.map((b, i) => (
                  <div key={b} className="flex items-start gap-3 p-4 rounded-2xl bg-cream-50 border border-cream-300 hover:border-accent-300 hover:shadow-soft transition-all">
                    <span className="w-8 h-8 rounded-full bg-gradient-to-br from-accent-200 to-accent-400 text-charcoal-900 flex items-center justify-center shrink-0 font-display text-sm font-semibold">{i + 1}</span>
                    <span className="text-sm text-charcoal-700 leading-relaxed pt-1">{b}</span>
                  </div>
                ))}
              </div>
            </Reveal>
          )}

          {/* Ritual flow */}
          <Reveal>
            <p className="eyebrow mb-3">Ritual process</p>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="font-display text-3xl font-semibold text-charcoal-800">How the ceremony unfolds</h2>
              <span className="badge bg-primary-50 text-primary-700 border border-primary-100"><Clock size={12} /> About {formatDuration(puja.duration_mins)}</span>
            </div>
            <p className="text-sm text-charcoal-500 mt-2">
              {steps.length ? 'The main steps of this puja. Your pandit adapts them to your family\'s traditions.' : 'A typical sequence. Your pandit will tailor the rituals to this puja and your family\'s traditions.'}
            </p>
            <ol className="relative mt-7 ml-4 border-l-2 border-dashed border-accent-300/80 space-y-6">
              {flow.map((s, i) => (
                <li key={`${i}-${s.title}`} className="relative pl-8">
                  <span className="absolute -left-[13px] top-0.5 w-6 h-6 rounded-full bg-cream-50 border-2 border-primary-600 flex items-center justify-center text-[11px] font-semibold text-primary-700">
                    {i === flow.length - 1 ? <Check size={11} className="text-primary-600" /> : steps.length ? i + 1 : <CircleDot size={11} className="text-primary-600" />}
                  </span>
                  <h3 className="font-display text-lg font-semibold text-charcoal-800">{s.title}</h3>
                  <p className="text-sm text-charcoal-600 mt-0.5 leading-relaxed">{s.desc}</p>
                </li>
              ))}
            </ol>
          </Reveal>

          {/* Samagri checklist (linked to store products) */}
          {puja.samagri_items && puja.samagri_items.length > 0 && (
            <Reveal><SamagriChecklist puja={puja} /></Reveal>
          )}

          {/* Packages */}
          {packages.length > 0 && (
            <Reveal>
              <p className="eyebrow mb-3">Packages</p>
              <h2 className="font-display text-3xl font-semibold text-charcoal-800">Choose what's included</h2>
              <div className={`grid gap-4 mt-6 ${packages.length > 1 ? 'md:grid-cols-2 xl:grid-cols-3' : ''}`}>
                {packages.map((k) => (
                  <div key={k.id} className="card p-5 flex flex-col">
                    <p className="text-[11px] uppercase tracking-[.18em] text-accent-700 font-semibold">{TIER_LABEL[k.tier]}</p>
                    <p className="font-display text-2xl font-semibold text-primary-700 mt-1">{formatINR(k.dakshina + k.samagri_charge)}</p>
                    <p className="text-[11px] text-charcoal-500">Dakshina {formatINR(k.dakshina)}{k.samagri_charge > 0 ? ` + samagri ${formatINR(k.samagri_charge)}` : ''}</p>
                    {quotes[k.id] && (
                      <dl className="mt-3 rounded-xl bg-cream-100 border border-cream-300 px-3 py-2 text-xs space-y-0.5">
                        {(quotes[k.id].platform_fee > 0 || quotes[k.id].tax > 0) && <>
                          <div className="flex justify-between"><dt className="text-charcoal-500">Platform fee</dt><dd>{formatINR(quotes[k.id].platform_fee)}</dd></div>
                          <div className="flex justify-between"><dt className="text-charcoal-500">Taxes</dt><dd>{formatINR(quotes[k.id].tax)}</dd></div>
                        </>}
                        <div className="flex justify-between font-semibold text-charcoal-800"><dt>Estimated total</dt><dd>{formatINR(quotes[k.id].total)}</dd></div>
                      </dl>
                    )}
                    {k.description && <p className="text-sm text-charcoal-600 mt-3">{k.description}</p>}
                    <ul className="mt-3 space-y-1.5 text-sm flex-1">
                      {k.inclusions.map((i) => <li key={i} className="flex items-start gap-2 text-charcoal-700"><Check size={14} className="text-success-600 shrink-0 mt-0.5" /> {i}</li>)}
                      {k.exclusions.map((i) => <li key={i} className="flex items-start gap-2 text-charcoal-500"><X size={14} className="text-charcoal-400 shrink-0 mt-0.5" /> Not included: {i}</li>)}
                    </ul>
                    <Link to={`${bookUrl}&package=${k.id}`} className="btn-outline mt-4">Book {TIER_LABEL[k.tier]}</Link>
                  </div>
                ))}
              </div>
              <p className="text-xs text-charcoal-500 mt-3">Platform fee and taxes, if any, are shown in the price breakdown before you confirm.</p>
            </Reveal>
          )}

          {/* Pandits */}
          <Reveal>
            <p className="eyebrow mb-3">Performed by</p>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="font-display text-3xl font-semibold text-charcoal-800">{city ? `Available pandits in ${city.name}` : 'Available pandits'}</h2>
              {city
                ? <button onClick={openPicker} className="link-arrow">Change city <ArrowRight size={14} /></button>
                : <button onClick={openPicker} className="link-arrow">Choose your city <ArrowRight size={14} /></button>}
            </div>
            {city && !availability ? (
              <LoadingState label="Checking pandits in your city…" />
            ) : pandits.length === 0 ? (
              <div className="mt-6 p-6 rounded-2xl border border-dashed border-cream-400 text-center">
                <p className="text-sm text-charcoal-500">
                  {city ? `No verified pandit performs this puja in ${city.name} yet. Try a nearby city.` : 'No verified pandits are listed for this puja yet.'}
                </p>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-4 mt-6">
                {pandits.map((p) => (
                  <Link key={p.id} to={`/pandits/${p.id}`} className="card-hover p-4 flex items-center gap-4 group">
                    <div className="relative shrink-0">
                      <div className="w-16 h-16 rounded-full overflow-hidden bg-cream-200 ring-2 ring-accent-300 ring-offset-2 ring-offset-cream-50">
                        {p.photo_url && <img src={p.photo_url} alt={p.display_name} loading="lazy" className="w-full h-full object-cover" />}
                      </div>
                      {p.verification_status === 'verified' && <BadgeCheck size={18} className="absolute -bottom-1 -right-1 text-success-600 fill-cream-50" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-display text-lg font-semibold text-charcoal-800 truncate group-hover:text-primary-700">{p.display_name}</p>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <Stars rating={p.rating} size={12} />
                        <span className="text-xs text-charcoal-500">{p.total_reviews > 0 ? formatRating(p.rating) : 'New'} · {p.experience_years} yrs</span>
                      </div>
                      <p className="text-xs text-charcoal-500 mt-1 flex items-center gap-1 min-w-0"><MapPin size={11} className="shrink-0" /> <span className="truncate">{displayCase(p.location)}</span>{p.languages[0] && <><span className="mx-1">·</span> <Languages size={11} className="shrink-0" /> <span className="truncate">{displayCase(p.languages[0])}</span></>}</p>
                    </div>
                    <span className="text-sm font-semibold text-primary-700 shrink-0">{formatINR(p.base_price)}</span>
                  </Link>
                ))}
              </div>
            )}
          </Reveal>

          {/* FAQs */}
          <Reveal>
            <p className="eyebrow mb-3">Questions</p>
            <h2 className="font-display text-3xl font-semibold text-charcoal-800">Frequently asked questions</h2>
            <FaqAccordion items={faqs} defaultOpen={0} className="mt-6" />
            <Link to="/guides" className="link-arrow mt-4 inline-flex">More ritual guides and FAQs <ArrowRight size={14} /></Link>
          </Reveal>
        </div>

        {/* Booking card */}
        <aside className="lg:sticky lg:top-28">
          <div className="rounded-3xl bg-cream-50 border border-cream-300 shadow-luxe overflow-hidden">
            <div className="surface-dark px-6 py-6">
              <p className="relative text-xs uppercase tracking-[.2em] text-accent-200">Starts at</p>
              <p className="relative font-display text-4xl font-semibold text-cream-50 mt-1">{formatINR(puja.starting_price)}</p>
              <p className="relative text-xs text-cream-100/60 mt-1">Final dakshina varies by pandit and location</p>
            </div>
            <div className="p-6">
              <ul className="space-y-3 text-sm text-charcoal-600">
                <li className="flex items-center gap-3"><Clock size={16} className="text-primary-600" /> About {formatDuration(puja.duration_mins)} ceremony</li>
                <li className="flex items-center gap-3"><BadgeCheck size={16} className="text-primary-600" /> Verified, experienced pandits</li>
                <li className="flex items-center gap-3"><ShieldCheck size={16} className="text-primary-600" /> Full price breakdown before you confirm</li>
              </ul>
              <Link to={bookUrl} className="btn-primary btn-lg w-full mt-6"><Calendar size={16} /> Book This Puja</Link>
              <Link to="/ai-assistant" className="btn-ghost w-full mt-2"><MessageCircle size={15} /> Have a question? Ask the Assistant</Link>
            </div>
          </div>
        </aside>
      </div>

      {/* Related */}
      {related.length > 0 && (
        <section className="bg-cream-200/50 border-t border-cream-300/70 py-16 lg:py-20">
          <div className="section">
            <div className="flex flex-col items-center text-center mb-10">
              <p className="eyebrow mb-3">You may also consider</p>
              <h2 className="font-display text-3xl sm:text-4xl font-semibold text-charcoal-800">Related pujas</h2>
              <Ornament className="mt-4" />
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {related.map((p, i) => <PujaCard key={p.id} puja={p} index={i} />)}
            </div>
          </div>
        </section>
      )}

      {/* Mobile booking bar */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-cream-50/95 backdrop-blur-xl border-t border-cream-300 px-4 py-3 flex items-center gap-4 shadow-[0_-8px_30px_-12px_rgba(37,32,30,.25)]">
        <div className="flex-1 min-w-0">
          <p className="text-[11px] text-charcoal-400">Starts at</p>
          <p className="font-display text-xl font-semibold text-primary-700 leading-tight">{formatINR(puja.starting_price)}</p>
        </div>
        <Link to={bookUrl} className="btn-primary px-6 py-3"><Calendar size={15} /> Book Now</Link>
      </div>
    </div>
  );
}
