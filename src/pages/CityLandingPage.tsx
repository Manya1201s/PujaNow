import { useEffect, useMemo, useState } from 'react';
import { Link, useRouter } from '@/lib/router';
import { useCity } from '@/lib/city';
import { useDocumentMeta, siteUrl } from '@/lib/seo';
import { fetchLocalCityData, type LocalCityData } from '@/lib/guides';
import localCities from '@/content/local-cities.json';
import { PanditCard, PujaCard } from '@/components/cards';
import { FaqAccordion, faqJsonLd } from '@/components/Accordion';
import { Breadcrumbs, ErrorState, Reveal, SkeletonGrid, Stars } from '@/components/ui';
import { StatusPage } from '@/components/RouteGuard';
import { uniqueLabels } from '@/lib/utils';
import type { FaqItem } from '@/types';
import { Calendar, Users, MapPin, Lightbulb, ArrowRight, Languages, Flower2 } from 'lucide-react';

/** Crawlable local page, e.g. /pandit-in/noida/. Pandits, pujas and reviews are real rows for that city. */
export function CityLandingPage({ slug }: { slug: string }) {
  const cfg = localCities.find((c) => c.slug === slug);
  const { navigate } = useRouter();
  const { setCity } = useCity();
  const [data, setData] = useState<LocalCityData | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!cfg) return;
    setData(null); setError('');
    fetchLocalCityData(cfg.cityName).then(setData).catch((e) => setError(e?.message || 'Could not load this page.'));
  }, [cfg]);

  const languages = useMemo(() => uniqueLabels((data?.pandits || []).flatMap((p) => p.languages)), [data]);

  const faqs: FaqItem[] = cfg ? [
    { question: `How do I book a pandit in ${cfg.display}?`, answer: `Choose a puja, pick a package and a language, then select a verified pandit who serves ${cfg.display} (or ask us to match one), choose a date and time, and confirm. You see the full price breakdown before you confirm, and the pandit accepts the request before the date.` },
    { question: `Which languages do pandits in ${cfg.display} speak?`, answer: languages.length
        ? `Pandits currently serving ${cfg.display} on PujaNow list ${languages.join(', ')}. You can choose your language while booking.`
        : `Pandits list their languages on their profiles. You can choose your language while booking once pandits are serving ${cfg.display}.` },
    { question: 'Who arranges the samagri?', answer: 'Each puja page has a samagri checklist. You can arrange the items yourself, add available items from the PujaNow store, or choose a Standard or Premium package where it includes a samagri kit.' },
    { question: 'How are pandits verified?', answer: 'Every pandit profile is reviewed by the PujaNow team before it is shown to devotees. Ratings come only from devotees who completed a booking.' },
  ] : [];

  useDocumentMeta(cfg ? {
    title: cfg.title,
    description: cfg.description,
    path: `/pandit-in/${cfg.slug}`,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'Service', name: `Pandit booking in ${cfg.display}`, serviceType: 'Hindu puja ceremonies at home', areaServed: { '@type': 'City', name: cfg.cityName }, provider: { '@type': 'Organization', name: 'PujaNow' } },
        { '@type': 'BreadcrumbList', itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl()}/` },
          { '@type': 'ListItem', position: 2, name: `Pandit in ${cfg.display}`, item: `${siteUrl()}/pandit-in/${cfg.slug}/` },
        ] },
        faqJsonLd(faqs),
      ],
    },
  } : null);

  if (!cfg) {
    return <StatusPage code="404" title="This city page doesn't exist" message="We have local pages for a few cities so far." action={<Link to="/guides" className="btn-primary">Browse Ritual Guides</Link>} />;
  }

  const go = (to: string) => { if (data?.city) setCity(data.city); navigate(to); };
  const hasPandits = (data?.pandits.length || 0) > 0;

  return (
    <div>
      <section className="surface-dark">
        <div className="section relative pt-24 lg:pt-28 pb-12 lg:pb-16">
          <Breadcrumbs light items={[{ label: 'Home', to: '/' }, { label: 'Knowledge Centre', to: '/guides' }, { label: `Pandit in ${cfg.display}` }]} />
          <p className="eyebrow eyebrow-light mt-6 mb-3"><MapPin size={13} className="inline -mt-0.5" /> {cfg.region}</p>
          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-semibold text-cream-50 text-balance max-w-3xl">{cfg.title}</h1>
          <p className="text-cream-100/80 text-base sm:text-lg mt-5 max-w-2xl leading-relaxed">{cfg.intro}</p>
          <div className="flex flex-wrap gap-3 mt-8">
            <button onClick={() => go('/booking')} className="btn-accent btn-lg" disabled={!data?.city}><Calendar size={17} /> Book a Puja in {cfg.display.split(' (')[0]}</button>
            <button onClick={() => go('/pandits')} className="btn-light btn-lg" disabled={!data?.city}><Users size={17} /> Browse Pandits</button>
          </div>
          {data && hasPandits && (
            <dl className="flex flex-wrap gap-x-10 gap-y-4 mt-10 text-cream-50">
              <div><dt className="text-xs text-cream-100/70">Verified pandits serving {cfg.display.split(' (')[0]}</dt><dd className="font-display text-3xl font-semibold">{data.pandits.length}</dd></div>
              <div><dt className="text-xs text-cream-100/70">Pujas offered here</dt><dd className="font-display text-3xl font-semibold">{data.pujas.length}</dd></div>
              <div><dt className="text-xs text-cream-100/70">Languages</dt><dd className="font-display text-3xl font-semibold">{languages.length}</dd></div>
            </dl>
          )}
        </div>
      </section>

      <div className="section py-14 lg:py-20 space-y-16">
        {error ? (
          <ErrorState message={error} onRetry={() => window.location.reload()} />
        ) : !data ? (
          <SkeletonGrid count={3} kind="pandit" className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6" />
        ) : !hasPandits ? (
          <div className="card p-8 text-center max-w-2xl mx-auto">
            <Flower2 size={28} className="mx-auto text-accent-600" />
            <h2 className="font-display text-2xl font-semibold text-charcoal-800 mt-3">No verified pandits in {cfg.display} yet</h2>
            <p className="text-sm text-charcoal-500 mt-2">
              We only show pandits who have been reviewed and have chosen to serve {cfg.display}. None have been approved here yet. You can explore our ritual guides, or check a nearby city below.
            </p>
            <Link to="/guides" className="btn-outline mt-5">Read Ritual Guides</Link>
          </div>
        ) : (
          <>
            <Reveal>
              <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
                <div>
                  <p className="eyebrow mb-2">Verified and serving {cfg.display.split(' (')[0]}</p>
                  <h2 className="font-display text-3xl sm:text-4xl font-semibold text-charcoal-800">Pandits in {cfg.display}</h2>
                </div>
                <button onClick={() => go('/pandits')} className="link-arrow">See all with filters <ArrowRight size={14} /></button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {data.pandits.slice(0, 6).map((p, i) => <PanditCard key={p.id} pandit={p} index={i} />)}
              </div>
              {languages.length > 0 && (
                <p className="text-sm text-charcoal-500 mt-5 flex items-center gap-2 flex-wrap"><Languages size={15} className="text-primary-600" /> Languages offered: {languages.join(', ')}</p>
              )}
            </Reveal>

            {data.pujas.length > 0 && (
              <Reveal>
                <p className="eyebrow mb-2">Bookable in {cfg.display.split(' (')[0]}</p>
                <h2 className="font-display text-3xl sm:text-4xl font-semibold text-charcoal-800 mb-6">Pujas performed here</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {data.pujas.slice(0, 6).map((p, i) => <PujaCard key={p.id} puja={p} index={i} />)}
                </div>
              </Reveal>
            )}

            {data.reviews.length > 0 && (
              <Reveal>
                <h2 className="font-display text-3xl font-semibold text-charcoal-800 mb-6">What devotees say</h2>
                <div className="grid md:grid-cols-2 gap-4">
                  {data.reviews.map((r) => (
                    <figure key={r.id} className="card p-5">
                      <Stars rating={r.rating} size={13} />
                      <blockquote className="text-sm text-charcoal-700 mt-2 leading-relaxed">{r.comment}</blockquote>
                      <figcaption className="text-xs text-charcoal-500 mt-3">Review for {r.pandit_name}</figcaption>
                    </figure>
                  ))}
                </div>
              </Reveal>
            )}
          </>
        )}

        <Reveal>
          <div className="rounded-3xl bg-gradient-to-br from-accent-50 to-cream-50 border border-accent-200 p-6 sm:p-8">
            <h2 className="font-display text-2xl font-semibold text-charcoal-800 flex items-center gap-2"><Lightbulb size={20} className="text-accent-700" /> Planning a puja in {cfg.display}</h2>
            <ul className="mt-4 space-y-3">
              {cfg.tips.map((t) => <li key={t} className="flex gap-3 text-sm text-charcoal-700 leading-relaxed"><span className="w-1.5 h-1.5 rounded-full bg-accent-500 mt-2 shrink-0" />{t}</li>)}
            </ul>
          </div>
        </Reveal>

        <Reveal>
          <h2 className="font-display text-3xl font-semibold text-charcoal-800 mb-6">Questions about booking in {cfg.display}</h2>
          <FaqAccordion items={faqs} defaultOpen={0} />
        </Reveal>

        <Reveal>
          <p className="text-sm font-semibold text-charcoal-800 mb-3">Nearby cities</p>
          <div className="flex flex-wrap gap-2">
            {cfg.nearby.map((s) => {
              const n = localCities.find((c) => c.slug === s);
              return n ? <Link key={s} to={`/pandit-in/${s}`} className="chip">Pandit in {n.display}</Link> : null;
            })}
          </div>
        </Reveal>
      </div>
    </div>
  );
}
