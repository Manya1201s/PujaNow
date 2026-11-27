import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { fetchCities, fetchCityAvailability, saveProfileCity, type CityAvailability } from '@/lib/marketplace';
import type { City } from '@/types';

const CITY_KEY = 'pujanow.city';
const PROMPTED_KEY = 'pujanow.cityPrompted';

function readStorage(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function writeStorage(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* private mode: keep it in memory only */ }
}

type CityContextType = {
  cities: City[];
  city: City | null;
  /** Verified pandits and pujas available in the selected city (null until loaded / no city). */
  availability: CityAvailability | null;
  /** True once cities have loaded (or failed to). */
  ready: boolean;
  /** True when the cities table isn't available (database update not applied). */
  unavailable: boolean;
  setCity: (city: City) => void;
  pickerOpen: boolean;
  openPicker: () => void;
  closePicker: () => void;
  /** Whether the first-visit prompt has already been shown or answered. */
  prompted: boolean;
};

const CityContext = createContext<CityContextType | null>(null);

export function CityProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const [cities, setCities] = useState<City[]>([]);
  const [city, setCityState] = useState<City | null>(null);
  const [availability, setAvailability] = useState<CityAvailability | null>(null);
  const [ready, setReady] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [prompted, setPrompted] = useState(() => readStorage(PROMPTED_KEY) === '1');

  useEffect(() => {
    fetchCities()
      .then((list) => {
        setCities(list);
        const saved = readStorage(CITY_KEY);
        const found = saved ? list.find((c) => c.slug === saved) : undefined;
        if (found) setCityState(found);
      })
      .catch(() => setUnavailable(true))
      .finally(() => setReady(true));
  }, []);

  // A signed-in devotee's saved city wins over this browser's choice.
  useEffect(() => {
    if (!profile?.city_id || cities.length === 0) return;
    const fromProfile = cities.find((c) => c.id === profile.city_id);
    if (fromProfile) {
      setCityState(fromProfile);
      writeStorage(CITY_KEY, fromProfile.slug);
    }
  }, [profile?.city_id, cities]);

  useEffect(() => {
    if (!city) { setAvailability(null); return; }
    let cancelled = false;
    setAvailability(null);
    fetchCityAvailability(city.id)
      .then((a) => { if (!cancelled) setAvailability(a); })
      .catch(() => { if (!cancelled) setAvailability({ panditIds: new Set(), pujaIds: new Set() }); });
    return () => { cancelled = true; };
  }, [city]);

  const markPrompted = useCallback(() => { setPrompted(true); writeStorage(PROMPTED_KEY, '1'); }, []);

  const setCity = useCallback((c: City) => {
    setCityState(c);
    writeStorage(CITY_KEY, c.slug);
    markPrompted();
    setPickerOpen(false);
    if (profile && profile.role === 'customer' && profile.city_id !== c.id) {
      saveProfileCity(profile.id, c.id).catch(() => { /* still saved on this device */ });
    }
  }, [profile, markPrompted]);

  const value = useMemo<CityContextType>(() => ({
    cities, city, availability, ready, unavailable, setCity, prompted,
    pickerOpen,
    openPicker: () => setPickerOpen(true),
    closePicker: () => { setPickerOpen(false); markPrompted(); },
  }), [cities, city, availability, ready, unavailable, setCity, pickerOpen, prompted, markPrompted]);

  return <CityContext.Provider value={value}>{children}</CityContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCity() {
  const ctx = useContext(CityContext);
  if (!ctx) throw new Error('useCity must be used within CityProvider');
  return ctx;
}
