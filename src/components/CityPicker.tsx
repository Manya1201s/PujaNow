import { useEffect, useMemo, useState } from 'react';
import { useCity } from '@/lib/city';
import { useRouter } from '@/lib/router';
import { nearestCity } from '@/lib/marketplace';
import { Modal } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { City } from '@/types';
import { MapPin, Search, LocateFixed, Check, ChevronDown } from 'lucide-react';

/** Within this distance of a city we serve, a detected location counts as that city. */
const NEAR_KM = 60;

/** The city selection dialog (first visit, or "Change city" in the navbar). */
export function CityPickerModal() {
  const { cities, city, setCity, pickerOpen, closePicker } = useCity();
  const [q, setQ] = useState('');
  const [locating, setLocating] = useState(false);
  const [locateMsg, setLocateMsg] = useState<{ text: string; suggestion?: City } | null>(null);

  useEffect(() => { if (pickerOpen) { setQ(''); setLocateMsg(null); } }, [pickerOpen]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? cities.filter((c) => c.name.toLowerCase().includes(s) || (c.state || '').toLowerCase().includes(s)) : cities;
  }, [cities, q]);
  const popular = cities.filter((c) => c.is_popular);

  const detect = () => {
    if (!('geolocation' in navigator)) {
      setLocateMsg({ text: 'Your browser cannot share its location. Please choose your city below.' });
      return;
    }
    setLocating(true);
    setLocateMsg(null);
    // The position is used only here, in the browser, to find the nearest city. It is not sent or stored.
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const near = nearestCity(cities, pos.coords.latitude, pos.coords.longitude);
        if (!near) { setLocateMsg({ text: 'We could not match your location. Please choose your city below.' }); return; }
        if (near.km <= NEAR_KM) { setCity(near.city); return; }
        setLocateMsg({
          text: `PujaNow doesn't serve your area yet. The nearest city we serve is ${near.city.name}, about ${Math.round(near.km)} km away.`,
          suggestion: near.city,
        });
      },
      (err) => {
        setLocating(false);
        setLocateMsg({
          text: err.code === err.PERMISSION_DENIED
            ? 'Location permission was not given. Please choose your city below.'
            : 'We could not detect your location. Please choose your city below.',
        });
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 },
    );
  };

  return (
    <Modal open={pickerOpen} onClose={closePicker} title="Choose your city" size="lg">
      <p className="text-sm text-charcoal-500 -mt-1">We'll show the pandits and pujas available where your ceremony will take place.</p>

      <div className="flex flex-col sm:flex-row gap-3 mt-5">
        <label className="relative flex-1">
          <span className="sr-only">Search cities</span>
          <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-charcoal-400 pointer-events-none" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for your city" className="input pl-11" />
        </label>
        <button type="button" onClick={detect} disabled={locating || cities.length === 0} className="btn-outline shrink-0">
          <LocateFixed size={16} /> {locating ? 'Detecting…' : 'Use My Location'}
        </button>
      </div>

      {locateMsg && (
        <div className="mt-4 rounded-2xl border border-accent-200 bg-accent-50 px-4 py-3 text-sm text-charcoal-700" role="status">
          {locateMsg.text}
          {locateMsg.suggestion && (
            <button type="button" onClick={() => setCity(locateMsg.suggestion!)} className="block mt-2 font-semibold text-primary-700 hover:underline">
              Choose {locateMsg.suggestion.name}
            </button>
          )}
        </div>
      )}

      {cities.length === 0 ? (
        <p className="text-sm text-charcoal-500 mt-6">Cities could not be loaded. Please try again later.</p>
      ) : (
        <>
          {!q && popular.length > 0 && (
            <div className="mt-6">
              <p className="text-[11px] font-semibold uppercase tracking-[.18em] text-charcoal-400 mb-3">Popular cities</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {popular.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCity(c)}
                    className={cn('flex flex-col items-center gap-1.5 rounded-2xl border-2 px-3 py-3.5 text-sm font-medium transition-colors',
                      city?.id === c.id ? 'border-primary-600 bg-primary-50 text-primary-800' : 'border-cream-300 bg-cream-50 text-charcoal-700 hover:border-accent-300')}
                  >
                    <MapPin size={18} className={city?.id === c.id ? 'text-primary-700' : 'text-accent-600'} />
                    {c.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="mt-6">
            <p className="text-[11px] font-semibold uppercase tracking-[.18em] text-charcoal-400 mb-2">{q ? 'Matching cities' : 'All cities'}</p>
            {filtered.length === 0 ? (
              <p className="text-sm text-charcoal-500 py-3">We don't serve "{q.trim()}" yet. Choose a nearby city or check back soon.</p>
            ) : (
              <ul className="grid sm:grid-cols-2 gap-1 max-h-64 overflow-y-auto pr-1">
                {filtered.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => setCity(c)}
                      className={cn('w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left text-sm transition-colors',
                        city?.id === c.id ? 'bg-primary-50 text-primary-800 font-medium' : 'text-charcoal-700 hover:bg-cream-200/70')}
                    >
                      <span className="min-w-0 truncate">{c.name}{c.state && <span className="text-charcoal-400">, {c.state}</span>}</span>
                      {city?.id === c.id && <Check size={15} className="text-primary-700 shrink-0" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </Modal>
  );
}

/** Opens the picker automatically on a visitor's first page view (not on sign-in or staff consoles). */
export function CityFirstVisitPrompt() {
  const { ready, unavailable, city, prompted, cities, openPicker, pickerOpen } = useCity();
  const { path } = useRouter();
  const clean = path.split('?')[0];
  const skip = clean.startsWith('/auth') || clean.startsWith('/admin') || clean.startsWith('/pandit-dashboard');

  useEffect(() => {
    if (!ready || unavailable || city || prompted || skip || pickerOpen || cities.length === 0) return;
    const t = window.setTimeout(openPicker, 600);
    return () => window.clearTimeout(t);
  }, [ready, unavailable, city, prompted, skip, pickerOpen, cities.length, openPicker]);

  return null;
}

/** Compact "📍 City" control for the navbar. */
export function CityButton({ light, className }: { light?: boolean; className?: string }) {
  const { city, unavailable, openPicker } = useCity();
  if (unavailable) return null;
  return (
    <button
      type="button"
      onClick={openPicker}
      className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition-colors min-w-0',
        light ? 'text-cream-50 hover:bg-cream-50/10' : 'text-charcoal-700 hover:bg-cream-200/70', className)}
      aria-label={city ? `City: ${city.name}. Change city` : 'Choose your city'}
    >
      <MapPin size={15} className={light ? 'text-accent-300 shrink-0' : 'text-primary-600 shrink-0'} />
      <span className="truncate">{city ? city.name : 'Choose City'}</span>
      <ChevronDown size={14} className="shrink-0 opacity-70" />
    </button>
  );
}
