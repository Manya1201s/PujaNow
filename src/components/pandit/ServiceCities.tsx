import { useEffect, useState } from 'react';
import { useCity } from '@/lib/city';
import { useToast } from '@/lib/toast';
import { fetchPanditCityIds, addPanditCity, removePanditCity, marketplaceErrorMessage } from '@/lib/marketplace';
import { LoadingState } from '@/components/ui';
import { MapPin, Plus, X } from 'lucide-react';

/**
 * The cities a pandit serves (public.pandit_service_cities). Devotees in a city only see
 * pandits listed here, so a pandit with no cities can't be booked anywhere.
 * Used by the pandit (own profile) and by admins (any pandit); RLS enforces who may edit.
 */
export function ServiceCities({ panditId, title = 'Cities you serve', compact = false }: { panditId: string; title?: string; compact?: boolean }) {
  const { cities } = useCity();
  const { show } = useToast();
  const [selected, setSelected] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSelected(null);
    fetchPanditCityIds(panditId).then(setSelected).catch((e) => { setSelected([]); setError(marketplaceErrorMessage(e, 'Could not load service cities.')); });
  }, [panditId]);

  const add = async () => {
    if (!adding) return;
    setBusy(true); setError('');
    try {
      await addPanditCity(panditId, adding);
      setSelected((prev) => [...(prev || []), adding]);
      setAdding('');
      show('City added', 'success');
    } catch (e) { setError(marketplaceErrorMessage(e, 'Could not add the city.')); }
    setBusy(false);
  };

  const remove = async (cityId: string) => {
    setBusy(true); setError('');
    try {
      await removePanditCity(panditId, cityId);
      setSelected((prev) => (prev || []).filter((c) => c !== cityId));
    } catch (e) { setError(marketplaceErrorMessage(e, 'Could not remove the city.')); }
    setBusy(false);
  };

  const available = cities.filter((c) => !(selected || []).includes(c.id));

  return (
    <div className={compact ? '' : 'card p-5 mb-5'}>
      <p className="text-sm font-semibold text-charcoal-800 flex items-center gap-2"><MapPin size={15} className="text-primary-600" /> {title}</p>
      {!compact && <p className="text-xs text-charcoal-500 mt-1">Devotees only see you in the cities listed here.</p>}
      {selected === null ? (
        <LoadingState label="Loading cities…" />
      ) : (
        <>
          <div className="flex flex-wrap gap-2 mt-3">
            {selected.length === 0 && <p className="text-xs text-warning-700">No cities yet, so devotees can't book you. Add at least one.</p>}
            {selected.map((id) => {
              const c = cities.find((x) => x.id === id);
              return (
                <span key={id} className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full bg-primary-50 border border-primary-200 text-primary-800 text-xs font-medium">
                  {c?.name || 'Inactive city'}
                  <button onClick={() => remove(id)} disabled={busy} className="w-5 h-5 rounded-full hover:bg-primary-100 flex items-center justify-center" aria-label={`Remove ${c?.name || 'city'}`}><X size={12} /></button>
                </span>
              );
            })}
          </div>
          <div className="flex gap-2 mt-3">
            <label className="sr-only" htmlFor={`add-city-${panditId}`}>Add a city</label>
            <select id={`add-city-${panditId}`} className="input py-2 flex-1" value={adding} onChange={(e) => setAdding(e.target.value)} disabled={available.length === 0}>
              <option value="">{available.length === 0 ? 'All cities added' : 'Add a city…'}</option>
              {available.map((c) => <option key={c.id} value={c.id}>{c.name}{c.state ? `, ${c.state}` : ''}</option>)}
            </select>
            <button onClick={add} disabled={!adding || busy} className="btn-primary py-2 px-4"><Plus size={14} /> Add</button>
          </div>
        </>
      )}
      {error && <p className="text-xs text-error-700 mt-2" role="alert">{error}</p>}
    </div>
  );
}
