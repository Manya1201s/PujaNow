import { useEffect, useMemo, useState } from 'react';
import { Link } from '@/lib/router';
import { useCity } from '@/lib/city';
import { fetchPujas, fetchCategories } from '@/lib/data';
import { fetchCancellationRules, fetchPricingSettings } from '@/lib/marketplace';
import { smartSearch } from '@/lib/guides';
import { useDocumentMeta } from '@/lib/seo';
import localCities from '@/content/local-cities.json';
import { FaqAccordion, faqJsonLd } from '@/components/Accordion';
import { Breadcrumbs, EmptyState, Reveal, SkeletonGrid } from '@/components/ui';
import { categoryIcon } from '@/components/categoryIcons';
import type { CancellationRule, Category, FaqItem, PricingSettings, Puja } from '@/types';
import { formatDuration, cn } from '@/lib/utils';
import { BookOpenText, Search, ListChecks, Clock, MapPin, ArrowUpRight } from 'lucide-react';

type Section = { id: string; title: string; items: FaqItem[] };

/** Knowledge Centre (/guides/): ritual guide index from the database plus general FAQs. */
export function GuidesPage() {
  const { cities } = useCity();
  const [pujas, setPujas] = useState<Puja[] | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [rules, setRules] = useState<CancellationRule[]>([]);
  const [settings, setSettings] = useState<PricingSettings | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');

  useEffect(() => {
    fetchPujas().then(setPujas).catch(() => setPujas([]));
    fetchCategories().then(setCategories).catch(() => {});
    fetchCancellationRules().then(setRules).catch(() => {});
    fetchPricingSettings().then(setSettings).catch(() => {});
  }, []);

  const shown = useMemo(() => {
    const base = q.trim() ? smartSearch(q, pujas || [], categories, cities).pujas : (pujas || []);
    return base.filter((p) => !cat || p.category_id === cat)
      .sort((a, b) => (b.ritual_steps?.length || 0) - (a.ritual_steps?.length || 0) || (q.trim() ? 0 : a.name.localeCompare(b.name)));
  }, [pujas, categories, cities, q, cat]);

  const refundText = rules.length
    ? rules.map((r) => `${r.label}: ${r.refund_percent > 0 ? `${r.refund_percent}% refund` : 'no refund'}`).join('\n')
    : 'The refund that applies at each stage is shown before you pay.';
  const paymentText = settings
    ? [settings.allow_pay_later && 'pay the pandit after the puja', settings.online_payments_enabled && `pay online in full or as a ${settings.advance_percent}% advance`].filter(Boolean).join(', or ')
    : '';

  const sections: Section[] = [
    { id: 'booking', title: 'Booking a puja', items: [
      { question: 'How does booking work?', answer: 'Choose your city and a puja, pick a package, language and pandit (or let us match one), select a date and time, add your details and confirm. The pandit then accepts or declines the request, and you are notified either way.' },
      { question: 'Can I choose the language and regional tradition?', answer: 'Yes. You choose the language during booking, and only pandits who speak it are shown. You can also pick a regional tradition and describe any family customs for the pandit.' },
      { question: 'What happens if the pandit declines?', answer: 'You are notified with the pandit\'s reason. Anything you paid online for that booking is refunded in full, and our team can help assign another pandit.' },
      { question: 'Can I book for a family member in another city?', answer: 'Yes. Choose the city where the puja will take place, then enter that address and a contact number for the day.' },
    ] },
    { id: 'payments', title: 'Prices, payments and refunds', items: [
      { question: 'How are prices calculated?', answer: 'Each puja has packages that list the pandit dakshina and any samagri included. Platform fees and taxes, if any, are added by our server and shown line by line before you confirm, so the total cannot change after you see it.' },
      { question: 'How can I pay?', answer: paymentText ? `You can ${paymentText}.` : 'Payment options are shown at the payment step.' },
      { question: 'What is the cancellation and refund policy?', answer: `${refundText}\nRefunds for online payments are reviewed and returned to the original payment method.` },
    ] },
    { id: 'pandits', title: 'Pandits and verification', items: [
      { question: 'How are pandits verified?', answer: 'Each pandit creates a profile with their experience, languages and specialisations, and our team reviews it before it is shown. Pandits whose profiles are not approved are not visible to devotees.' },
      { question: 'Where do ratings come from?', answer: 'Only devotees whose booking with that pandit was completed can leave a rating and review.' },
      { question: 'How do I know when a pandit is free?', answer: 'Pandit profiles show their weekly hours and next available dates, and Find a Pandit lets you filter by a specific date. The exact time is confirmed when the pandit accepts.' },
    ] },
    { id: 'samagri', title: 'Samagri', items: [
      { question: 'Who brings the samagri?', answer: 'It depends on the package. Basic packages usually ask you to arrange samagri using the checklist on the puja page; Standard and Premium packages may include a samagri kit, as listed in their inclusions.' },
      { question: 'Can I buy samagri from PujaNow?', answer: 'Yes. On each puja page, items in the checklist that our store stocks can be added to your cart one by one or all at once.' },
    ] },
  ];
  const allFaqs = sections.flatMap((s) => s.items);

  useDocumentMeta({
    title: 'Puja Guides and FAQs',
    description: 'Step-by-step guides to Hindu pujas, with significance, ritual procedure, samagri lists and answers to common questions about booking a pandit.',
    path: '/guides',
    jsonLd: faqJsonLd(allFaqs),
  });

  return (
    <div>
      <section className="surface-dark">
        <div className="section relative pt-24 lg:pt-28 pb-12">
          <Breadcrumbs light items={[{ label: 'Home', to: '/' }, { label: 'Knowledge Centre' }]} />
          <p className="eyebrow eyebrow-light mt-6 mb-3">Knowledge Centre</p>
          <h1 className="font-display text-4xl sm:text-5xl font-semibold text-cream-50 max-w-3xl text-balance">Understand the ritual before you book it</h1>
          <p className="text-cream-100/80 mt-4 max-w-2xl leading-relaxed">Guides to the meaning, steps and samagri of each puja, and plain answers about how booking with PujaNow works.</p>
          <label className="mt-8 max-w-xl bg-cream-50 rounded-full shadow-luxe p-1.5 flex items-center gap-2">
            <Search size={18} className="text-primary-600 ml-4 shrink-0" />
            <span className="sr-only">Search guides</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a puja or occasion, e.g. ‘new home’"
              className="flex-1 min-w-0 py-3 bg-transparent text-charcoal-800 placeholder-charcoal-400 focus:outline-none text-[15px]" />
          </label>
        </div>
      </section>

      <div className="section py-12 lg:py-16 space-y-16">
        <section aria-labelledby="guides-h">
          <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
            <div>
              <p className="eyebrow mb-2">Ritual guides</p>
              <h2 id="guides-h" className="font-display text-3xl sm:text-4xl font-semibold text-charcoal-800">Puja guides</h2>
            </div>
          </div>
          <div className="flex gap-2 overflow-x-auto scrollbar-hide mask-fade-edges -mx-4 px-4 pb-1 mb-6">
            <button onClick={() => setCat('')} className={cn('chip shrink-0', !cat && 'chip-active')}>All</button>
            {categories.map((c) => <button key={c.id} onClick={() => setCat(c.id)} className={cn('chip shrink-0', cat === c.id && 'chip-active')}>{c.name}</button>)}
          </div>
          {pujas === null ? (
            <SkeletonGrid count={6} kind="puja" className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5" />
          ) : shown.length === 0 ? (
            <div className="card"><EmptyState icon={<BookOpenText size={28} />} title="No guides match" description="Try another word, such as an occasion or a deity." /></div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {shown.map((p, i) => {
                const Icon = categoryIcon(p.category?.icon);
                const steps = p.ritual_steps?.length || 0;
                return (
                  <Reveal key={p.id} delay={Math.min(i, 6) * 50}>
                    <Link to={`/pujas/${p.slug}`} className="group card-hover p-5 h-full flex flex-col">
                      <div className="flex items-center gap-3">
                        <span className="w-10 h-10 rounded-xl bg-primary-50 text-primary-700 flex items-center justify-center shrink-0 group-hover:bg-primary-700 group-hover:text-cream-50 transition-colors"><Icon size={18} /></span>
                        <span className="text-[11px] uppercase tracking-[.14em] text-accent-700 font-semibold truncate">{p.category?.name || 'Puja'}</span>
                        <ArrowUpRight size={16} className="ml-auto text-charcoal-300 group-hover:text-primary-700 transition-colors" />
                      </div>
                      <h3 className="font-display text-xl font-semibold text-charcoal-800 mt-4 group-hover:text-primary-700">{p.name}</h3>
                      <p className="text-sm text-charcoal-600 mt-1.5 line-clamp-3 flex-1">{p.significance || p.short_description || p.description}</p>
                      <p className="text-xs text-charcoal-500 mt-4 flex flex-wrap gap-x-4 gap-y-1">
                        <span className="flex items-center gap-1"><Clock size={12} /> {formatDuration(p.duration_mins)}</span>
                        {steps > 0 && <span className="flex items-center gap-1"><ListChecks size={12} /> {steps} ritual steps</span>}
                        {(p.samagri_items?.length || 0) > 0 && <span>{p.samagri_items!.length} samagri items</span>}
                      </p>
                    </Link>
                  </Reveal>
                );
              })}
            </div>
          )}
        </section>

        <section aria-labelledby="faq-h" className="grid lg:grid-cols-[240px_minmax(0,1fr)] gap-8 items-start">
          <nav className="lg:sticky lg:top-28" aria-label="FAQ sections">
            <p className="eyebrow mb-2">FAQs</p>
            <h2 id="faq-h" className="font-display text-3xl font-semibold text-charcoal-800">Common questions</h2>
            <ul className="mt-4 flex lg:flex-col gap-2 flex-wrap">
              {sections.map((s) => <li key={s.id}><a href={`#faq-${s.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(`faq-${s.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className="chip">{s.title}</a></li>)}
            </ul>
          </nav>
          <div className="space-y-10 min-w-0">
            {sections.map((s) => (
              <div key={s.id} id={`faq-${s.id}`} className="scroll-mt-28">
                <h3 className="font-display text-2xl font-semibold text-charcoal-800 mb-4">{s.title}</h3>
                <FaqAccordion items={s.items} />
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="local-h">
          <h2 id="local-h" className="font-display text-2xl font-semibold text-charcoal-800 mb-4 flex items-center gap-2"><MapPin size={20} className="text-primary-600" /> Book a pandit near you</h2>
          <div className="flex flex-wrap gap-2">
            {localCities.map((c) => <Link key={c.slug} to={`/pandit-in/${c.slug}`} className="chip">Pandit in {c.display}</Link>)}
          </div>
        </section>
      </div>
    </div>
  );
}
