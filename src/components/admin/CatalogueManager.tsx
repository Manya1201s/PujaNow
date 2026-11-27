import { useEffect, useId, useMemo, useState } from 'react';
import { useToast } from '@/lib/toast';
import {
  fetchAllPujasAdmin, savePuja, setPujaActive, fetchPackagesAdmin, savePackage, fetchPujaPanditIds, assignPanditToPuja,
  unassignPanditFromPuja, fetchAllCategoriesAdmin, saveCategory, saveCity, savePricingSettings, saveCancellationRule,
  fetchSamagriLinksAdmin, addSamagriLink, removeSamagriLink, fetchAllProductsAdmin,
  type PujaInput,
} from '@/lib/admin';
import {
  fetchAllCitiesForAdmin, fetchPricingSettings, fetchCancellationRules, marketplaceErrorMessage, TIER_LABEL,
} from '@/lib/marketplace';
import { fetchAllPanditsForAdmin } from '@/lib/data';
import type { CancellationRule, Category, City, Pandit, PricingSettings, Puja, PujaPackage, PackageTier, PujaSamagriLink, SamagriProduct } from '@/types';
import { SectionTitle } from '@/components/DashboardShell';
import { ServiceCities } from '@/components/pandit/ServiceCities';
import { Badge, ErrorState, LoadingState, Modal } from '@/components/ui';
import { cn, formatDuration, formatINR } from '@/lib/utils';
import { Plus, Pencil, Search } from 'lucide-react';

type Sub = 'pujas' | 'categories' | 'cities' | 'pandits' | 'pricing';
const SUBS: { id: Sub; label: string }[] = [
  { id: 'pujas', label: 'Pujas & Packages' },
  { id: 'categories', label: 'Categories' },
  { id: 'cities', label: 'Cities' },
  { id: 'pandits', label: 'Pandit Cities' },
  { id: 'pricing', label: 'Pricing & Refunds' },
];

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

export function CatalogueManager() {
  const [sub, setSub] = useState<Sub>('pujas');
  return (
    <div>
      <SectionTitle title="Catalogue & Pricing" subtitle="Services, packages, categories, cities and the rules used to price every booking." />
      <div className="flex flex-wrap gap-2 mb-4">
        {SUBS.map((s) => <button key={s.id} onClick={() => setSub(s.id)} className={cn('chip', sub === s.id && 'chip-active')}>{s.label}</button>)}
      </div>
      {sub === 'pujas' && <PujasAdmin />}
      {sub === 'categories' && <CategoriesAdmin />}
      {sub === 'cities' && <CitiesAdmin />}
      {sub === 'pandits' && <PanditCitiesAdmin />}
      {sub === 'pricing' && <PricingAdmin />}
    </div>
  );
}

// ---------------------------------------------------------------- Pujas
function PujasAdmin() {
  const { show } = useToast();
  const [pujas, setPujas] = useState<Puja[] | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Puja | 'new' | null>(null);

  const load = () => {
    Promise.all([fetchAllPujasAdmin(), fetchAllCategoriesAdmin()])
      .then(([p, c]) => { setPujas(p); setCategories(c); })
      .catch((e) => { setPujas([]); setError(marketplaceErrorMessage(e)); });
  };
  useEffect(load, []);

  const toggle = async (p: Puja) => {
    try {
      await setPujaActive(p.id, !p.is_active);
      setPujas((prev) => (prev || []).map((x) => (x.id === p.id ? { ...x, is_active: !p.is_active } : x)));
      show(p.is_active ? `${p.name} hidden from devotees` : `${p.name} is now bookable`, 'success');
    } catch (e) { show(marketplaceErrorMessage(e), 'error'); }
  };

  const shown = (pujas || []).filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()));

  if (pujas === null) return <div className="card"><LoadingState label="Loading pujas…" /></div>;
  if (error) return <div className="card"><ErrorState message={error} onRetry={load} /></div>;

  return (
    <div>
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <label className="relative flex-1">
          <span className="sr-only">Search pujas</span>
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-charcoal-400 pointer-events-none" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pujas" className="input pl-10 py-2" />
        </label>
        <button onClick={() => setEditing('new')} className="btn-primary"><Plus size={15} /> New Puja</button>
      </div>
      <div className="card divide-y divide-cream-200 overflow-hidden">
        {shown.map((p) => (
          <div key={p.id} className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-charcoal-800 truncate">{p.name}</p>
              <p className="text-xs text-charcoal-500 truncate">{p.category?.name || 'No category'} · {formatDuration(p.duration_mins)} · {p.starting_price > 0 ? `from ${formatINR(p.starting_price)}` : 'no package yet'}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Badge variant={p.is_active ? 'success' : 'default'}>{p.is_active ? 'Active' : 'Draft'}</Badge>
              <button onClick={() => toggle(p)} className="btn-ghost py-1.5 px-3 text-sm">{p.is_active ? 'Deactivate' : 'Activate'}</button>
              <button onClick={() => setEditing(p)} className="btn-outline py-1.5 px-3 text-sm"><Pencil size={13} /> Edit</button>
            </div>
          </div>
        ))}
      </div>
      {editing && (
        <PujaEditor
          puja={editing === 'new' ? null : editing}
          categories={categories}
          guidesAvailable={(pujas || []).some((p) => 'ritual_steps' in p)}
          onClose={() => setEditing(null)}
          onSaved={(p) => { setPujas((prev) => { const list = prev || []; return list.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? p : x)) : [p, ...list]; }); setEditing(p); }}
          onPackagesChanged={load}
        />
      )}
    </div>
  );
}

function SamagriLinksEditor({ puja }: { puja: Puja }) {
  const [links, setLinks] = useState<PujaSamagriLink[] | null>(null);
  const [products, setProducts] = useState<SamagriProduct[]>([]);
  const [f, setF] = useState({ product: '', label: '', qty: '1' });
  const [error, setError] = useState('');
  const load = () => fetchSamagriLinksAdmin(puja.id).then(setLinks).catch((e) => { setLinks([]); setError(marketplaceErrorMessage(e)); });
  useEffect(() => { load(); fetchAllProductsAdmin().then(setProducts).catch(() => {}); }, [puja.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    setError('');
    const qty = Number(f.qty);
    if (!f.product) return setError('Choose a product.');
    if (f.label.trim().length < 2) return setError('Enter the checklist item this product covers.');
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) return setError('Quantity must be 1 to 20.');
    try { await addSamagriLink(puja.id, f.product, f.label.trim(), qty, (links?.length || 0) + 1); setF({ product: '', label: '', qty: '1' }); load(); }
    catch (e) { setError(marketplaceErrorMessage(e)); }
  };

  if (links === null) return <LoadingState label="Loading samagri links…" />;
  const linked = new Set(links.map((l) => l.product_id));
  return (
    <div className="pt-4 border-t border-cream-300">
      <p className="font-display text-lg font-semibold text-charcoal-800">Samagri checklist products</p>
      <p className="text-xs text-charcoal-500">Link checklist items to store products so devotees can add them to their cart from the puja page.</p>
      <ul className="mt-3 divide-y divide-cream-200">
        {links.length === 0 && <li className="text-xs text-charcoal-500 py-2">No products linked yet.</li>}
        {links.map((l) => (
          <li key={l.id} className="py-2 flex items-center gap-3 text-sm">
            <span className="flex-1 min-w-0 truncate"><b>{l.item_label}</b> → {l.product?.name || 'Removed product'}{l.quantity > 1 ? ` × ${l.quantity}` : ''}{l.product && !l.product.is_active ? ' (inactive)' : ''}</span>
            <button onClick={() => removeSamagriLink(l.id).then(load).catch((e) => setError(marketplaceErrorMessage(e)))} className="btn-ghost py-1 px-2 text-xs text-error-700">Remove</button>
          </li>
        ))}
      </ul>
      <div className="grid sm:grid-cols-[1fr_1fr_80px_auto] gap-2 mt-3 items-end">
        <div>
          <label className="label" htmlFor={`sl-item-${puja.id}`}>Checklist item</label>
          <input id={`sl-item-${puja.id}`} list={`sl-items-${puja.id}`} className="input py-2" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} />
          <datalist id={`sl-items-${puja.id}`}>{(puja.samagri_items || []).map((s) => <option key={s} value={s} />)}</datalist>
        </div>
        <div>
          <label className="label" htmlFor={`sl-prod-${puja.id}`}>Product</label>
          <select id={`sl-prod-${puja.id}`} className="input py-2" value={f.product} onChange={(e) => setF({ ...f, product: e.target.value })}>
            <option value="">Choose…</option>
            {products.filter((p) => !linked.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}{p.is_active ? '' : ' (inactive)'}</option>)}
          </select>
        </div>
        <Input label="Qty" type="number" value={f.qty} onChange={(v) => setF({ ...f, qty: v })} />
        <button onClick={add} className="btn-primary py-2 px-4"><Plus size={14} /> Link</button>
      </div>
      {error && <p className="text-xs text-error-700 mt-2" role="alert">{error}</p>}
    </div>
  );
}

function PujaEditor({ puja, categories, guidesAvailable, onClose, onSaved, onPackagesChanged }: {
  puja: Puja | null; categories: Category[]; guidesAvailable: boolean; onClose: () => void; onSaved: (p: Puja) => void; onPackagesChanged: () => void;
}) {
  const { show } = useToast();
  // Guide fields exist once the guides migration is applied (select * then returns them).
  const guidesEnabled = guidesAvailable || Boolean(puja && 'ritual_steps' in puja);
  const [form, setForm] = useState({
    name: puja?.name || '', short_description: puja?.short_description || '', description: puja?.description || '',
    category_id: puja?.category_id || '', image_url: puja?.image_url || '', duration_mins: String(puja?.duration_mins || 90),
    is_featured: puja?.is_featured || false, benefits: (puja?.benefits || []).join('\n'), samagri_items: (puja?.samagri_items || []).join('\n'),
    significance: puja?.significance || '',
    steps: (puja?.ritual_steps || []).map((s) => `${s.title} | ${s.description}`).join('\n'),
    faqs: (puja?.faqs || []).map((f) => `${f.question} | ${f.answer}`).join('\n'),
    occasions: (puja?.occasions || []).join(', '),
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setError('');
    const duration = Number(form.duration_mins);
    if (form.name.trim().length < 3) return setError('Enter a name.');
    if (form.description.trim().length < 20) return setError('Write a description of at least 20 characters.');
    if (!Number.isInteger(duration) || duration < 15 || duration > 1440) return setError('Duration must be between 15 and 1440 minutes.');
    if (form.image_url && !/^https:\/\//.test(form.image_url.trim())) return setError('Image URL must start with https://');
    const pairs = (text: string, a: string, b: string) => lines(text).map((l) => {
      const i = l.indexOf('|');
      return i < 0 ? null : { [a]: l.slice(0, i).trim(), [b]: l.slice(i + 1).trim() };
    });
    const steps = pairs(form.steps, 'title', 'description');
    const faqs = pairs(form.faqs, 'question', 'answer');
    if (guidesEnabled) {
      if (steps.some((s) => !s || Object.values(s).some((v) => v.length < 2))) return setError('Write each ritual step as "Title | Description" on its own line.');
      if (faqs.some((f) => !f || Object.values(f).some((v) => v.length < 2))) return setError('Write each FAQ as "Question | Answer" on its own line.');
      if (steps.length > 20 || faqs.length > 20) return setError('Up to 20 ritual steps and 20 FAQs.');
      if ([...steps, ...faqs].some((x) => Object.values(x!).some((v, i) => (i === 0 ? v.length > 200 : v.length > 1500)))) return setError('Titles and questions up to 200 characters; descriptions and answers up to 1500.');
      if (form.significance.length > 2000) return setError('Significance can be up to 2000 characters.');
    }
    setSaving(true);
    try {
      const input: PujaInput = {
        name: form.name.trim(), short_description: form.short_description, description: form.description.trim(),
        category_id: form.category_id || null, image_url: form.image_url, duration_mins: duration, is_featured: form.is_featured,
        benefits: lines(form.benefits), samagri_items: lines(form.samagri_items),
        ...(guidesEnabled ? {
          significance: form.significance.trim() || null,
          ritual_steps: steps as unknown as PujaInput['ritual_steps'],
          faqs: faqs as unknown as PujaInput['faqs'],
          occasions: form.occasions.split(',').map((o) => o.trim().toLowerCase()).filter(Boolean).slice(0, 30),
        } : {}),
      };
      const saved = await savePuja(puja?.id || null, input);
      onSaved(saved);
      show(puja ? 'Puja updated' : 'Puja created as a draft. Add a package, then activate it.', 'success');
    } catch (e) { setError(marketplaceErrorMessage(e)); }
    setSaving(false);
  };

  return (
    <Modal open onClose={() => !saving && onClose()} title={puja ? `Edit ${puja.name}` : 'New puja'} size="lg">
      <div className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <Input label="Name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
          <div>
            <label className="label" htmlFor="pe-cat">Category</label>
            <select id="pe-cat" className="input" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}>
              <option value="">No category</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}{c.is_active === false ? ' (hidden)' : ''}</option>)}
            </select>
          </div>
          <Input label="Short description" value={form.short_description} onChange={(v) => setForm({ ...form, short_description: v })} className="sm:col-span-2" />
          <div className="sm:col-span-2">
            <label className="label" htmlFor="pe-desc">Description</label>
            <textarea id="pe-desc" rows={4} className="input resize-none" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <Input label="Duration (minutes)" type="number" value={form.duration_mins} onChange={(v) => setForm({ ...form, duration_mins: v })} />
          <Input label="Image URL (https)" value={form.image_url} onChange={(v) => setForm({ ...form, image_url: v })} />
          <TextList label="Benefits (one per line)" value={form.benefits} onChange={(v) => setForm({ ...form, benefits: v })} />
          <TextList label="Samagri items (one per line)" value={form.samagri_items} onChange={(v) => setForm({ ...form, samagri_items: v })} />
          <label className="flex items-center gap-2 text-sm text-charcoal-700 sm:col-span-2">
            <input type="checkbox" className="w-4 h-4 accent-primary-700" checked={form.is_featured} onChange={(e) => setForm({ ...form, is_featured: e.target.checked })} /> Featured on the homepage
          </label>
          {guidesEnabled && (
            <>
              <div className="sm:col-span-2 pt-2 border-t border-cream-300">
                <p className="font-display text-lg font-semibold text-charcoal-800">Puja guide</p>
                <p className="text-xs text-charcoal-500">Shown on the public puja page and in the Knowledge Centre.</p>
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor="pe-sig">Significance</label>
                <textarea id="pe-sig" rows={3} maxLength={2000} className="input resize-none" value={form.significance} onChange={(e) => setForm({ ...form, significance: e.target.value })} />
              </div>
              <TextList label="Ritual steps (Title | Description, one per line)" value={form.steps} onChange={(v) => setForm({ ...form, steps: v })} />
              <TextList label="FAQs (Question | Answer, one per line)" value={form.faqs} onChange={(v) => setForm({ ...form, faqs: v })} />
              <Input label="Occasions for search (comma separated)" value={form.occasions} onChange={(v) => setForm({ ...form, occasions: v })} className="sm:col-span-2" />
            </>
          )}
        </div>
        {error && <p className="text-sm text-error-700" role="alert">{error}</p>}
        <div className="flex justify-end"><button onClick={save} disabled={saving} className="btn-primary">{saving ? 'Saving…' : 'Save Details'}</button></div>

        {puja && <PackagesEditor pujaId={puja.id} onChanged={onPackagesChanged} />}
        {puja && guidesEnabled && <SamagriLinksEditor puja={puja} />}
        {puja && <PujaPanditsEditor pujaId={puja.id} />}
      </div>
    </Modal>
  );
}

const TIERS: PackageTier[] = ['basic', 'standard', 'premium'];
const TIER_HINT: Record<PackageTier, string> = {
  basic: 'Pandit dakshina and basic ritual requirements.',
  standard: 'Dakshina, complete samagri kit and the standard ritual.',
  premium: 'Dakshina, premium samagri kit and additional rituals where applicable.',
};

function PackagesEditor({ pujaId, onChanged }: { pujaId: string; onChanged: () => void }) {
  const [packages, setPackages] = useState<PujaPackage[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { fetchPackagesAdmin(pujaId).then(setPackages).catch((e) => { setPackages([]); setError(marketplaceErrorMessage(e)); }); }, [pujaId]);
  if (packages === null) return <LoadingState label="Loading packages…" />;
  return (
    <div className="pt-4 border-t border-cream-300">
      <p className="font-display text-lg font-semibold text-charcoal-800">Packages</p>
      <p className="text-xs text-charcoal-500">Prices are whole rupees. A puja can be activated once at least one package is active. The lowest active package becomes the "from" price.</p>
      {error && <p className="text-sm text-error-700 mt-2">{error}</p>}
      <div className="space-y-3 mt-3">
        {TIERS.map((t) => (
          <PackageRow key={t} pujaId={pujaId} tier={t} pkg={packages.find((p) => p.tier === t) || null}
            onSaved={(p) => { setPackages((prev) => [...(prev || []).filter((x) => x.tier !== t), p]); onChanged(); }} />
        ))}
      </div>
    </div>
  );
}

function PackageRow({ pujaId, tier, pkg, onSaved }: { pujaId: string; tier: PackageTier; pkg: PujaPackage | null; onSaved: (p: PujaPackage) => void }) {
  const { show } = useToast();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    name: pkg?.name || TIER_LABEL[tier], description: pkg?.description || '', dakshina: String(pkg?.dakshina ?? ''),
    samagri: String(pkg?.samagri_charge ?? 0), inclusions: (pkg?.inclusions || []).join('\n'), exclusions: (pkg?.exclusions || []).join('\n'),
    active: pkg?.is_active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setError('');
    const dakshina = Number(f.dakshina); const samagri = Number(f.samagri);
    if (!Number.isInteger(dakshina) || dakshina <= 0 || dakshina > 1_000_000) return setError('Dakshina must be a whole amount between ₹1 and ₹10,00,000.');
    if (!Number.isInteger(samagri) || samagri < 0 || samagri > 1_000_000) return setError('Samagri charge must be a whole amount (0 if not included).');
    if (lines(f.inclusions).length === 0) return setError('List at least one thing that is included.');
    setBusy(true);
    try {
      const saved = await savePackage(pujaId, tier, {
        name: f.name.trim() || TIER_LABEL[tier], description: f.description.trim() || null, dakshina, samagri_charge: samagri,
        inclusions: lines(f.inclusions), exclusions: lines(f.exclusions), is_active: f.active,
      });
      onSaved(saved);
      show(`${TIER_LABEL[tier]} package saved`, 'success');
      setOpen(false);
    } catch (e) { setError(marketplaceErrorMessage(e)); }
    setBusy(false);
  };

  return (
    <div className="rounded-2xl border border-cream-300 p-4">
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-charcoal-800">{TIER_LABEL[tier]} {pkg && !pkg.is_active && <Badge>Inactive</Badge>}</p>
          <p className="text-xs text-charcoal-500">{pkg ? `${formatINR(pkg.dakshina + pkg.samagri_charge)} · dakshina ${formatINR(pkg.dakshina)}${pkg.samagri_charge ? ` + samagri ${formatINR(pkg.samagri_charge)}` : ''}` : TIER_HINT[tier]}</p>
        </div>
        <button onClick={() => setOpen((v) => !v)} className="btn-outline py-1.5 px-3 text-sm">{pkg ? 'Edit' : 'Set Up'}</button>
      </div>
      {open && (
        <div className="grid sm:grid-cols-2 gap-3 mt-4">
          <Input label="Name" value={f.name} onChange={(v) => setF({ ...f, name: v })} />
          <Input label="Description" value={f.description} onChange={(v) => setF({ ...f, description: v })} />
          <Input label="Pandit dakshina (₹)" type="number" value={f.dakshina} onChange={(v) => setF({ ...f, dakshina: v })} />
          <Input label="Samagri charge (₹, 0 if none)" type="number" value={f.samagri} onChange={(v) => setF({ ...f, samagri: v })} />
          <TextList label="Included (one per line)" value={f.inclusions} onChange={(v) => setF({ ...f, inclusions: v })} />
          <TextList label="Not included (one per line)" value={f.exclusions} onChange={(v) => setF({ ...f, exclusions: v })} />
          <label className="flex items-center gap-2 text-sm text-charcoal-700">
            <input type="checkbox" className="w-4 h-4 accent-primary-700" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active
          </label>
          {error && <p className="text-sm text-error-700 sm:col-span-2" role="alert">{error}</p>}
          <div className="sm:col-span-2 flex justify-end"><button onClick={save} disabled={busy} className="btn-primary">{busy ? 'Saving…' : 'Save Package'}</button></div>
        </div>
      )}
    </div>
  );
}

function PujaPanditsEditor({ pujaId }: { pujaId: string }) {
  const [pandits, setPandits] = useState<Pandit[]>([]);
  const [assigned, setAssigned] = useState<string[] | null>(null);
  const [pick, setPick] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    Promise.all([fetchAllPanditsForAdmin(), fetchPujaPanditIds(pujaId)])
      .then(([p, a]) => { setPandits(p.filter((x) => x.verification_status === 'verified')); setAssigned(a); })
      .catch((e) => { setAssigned([]); setError(marketplaceErrorMessage(e)); });
  }, [pujaId]);

  const add = async () => {
    if (!pick) return;
    try { await assignPanditToPuja(pujaId, pick); setAssigned((prev) => [...(prev || []), pick]); setPick(''); }
    catch (e) { setError(marketplaceErrorMessage(e)); }
  };
  const remove = async (id: string) => {
    try { await unassignPanditFromPuja(pujaId, id); setAssigned((prev) => (prev || []).filter((x) => x !== id)); }
    catch (e) { setError(marketplaceErrorMessage(e)); }
  };

  if (assigned === null) return <LoadingState label="Loading pandits…" />;
  const available = pandits.filter((p) => !assigned.includes(p.id));
  return (
    <div className="pt-4 border-t border-cream-300">
      <p className="font-display text-lg font-semibold text-charcoal-800">Pandits who perform this puja</p>
      <div className="flex flex-wrap gap-2 mt-3">
        {assigned.length === 0 && <p className="text-xs text-warning-700">No pandits assigned. Devotees can't book this puja until at least one verified pandit offers it.</p>}
        {assigned.map((id) => {
          const p = pandits.find((x) => x.id === id);
          return (
            <span key={id} className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full bg-primary-50 border border-primary-200 text-primary-800 text-xs font-medium">
              {p?.display_name || 'Unverified pandit'}
              <button onClick={() => remove(id)} className="w-5 h-5 rounded-full hover:bg-primary-100" aria-label={`Remove ${p?.display_name || 'pandit'}`}>×</button>
            </span>
          );
        })}
      </div>
      <div className="flex gap-2 mt-3">
        <select className="input py-2 flex-1" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Add a verified pandit">
          <option value="">{available.length ? 'Add a verified pandit…' : 'All verified pandits assigned'}</option>
          {available.map((p) => <option key={p.id} value={p.id}>{p.display_name} · {p.location}</option>)}
        </select>
        <button onClick={add} disabled={!pick} className="btn-primary py-2 px-4"><Plus size={14} /> Add</button>
      </div>
      {error && <p className="text-xs text-error-700 mt-2">{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Categories
function CategoriesAdmin() {
  const { show } = useToast();
  const [list, setList] = useState<Category[] | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState({ name: '', description: '', icon: '' });
  useEffect(() => { fetchAllCategoriesAdmin().then(setList).catch((e) => { setList([]); setError(marketplaceErrorMessage(e)); }); }, []);

  const update = async (c: Category, patch: Partial<Category>) => {
    try {
      const saved = await saveCategory(c.id, { name: c.name, description: c.description, icon: c.icon, sort_order: c.sort_order, is_active: c.is_active !== false, ...patch });
      setList((prev) => (prev || []).map((x) => (x.id === saved.id ? saved : x)));
    } catch (e) { show(marketplaceErrorMessage(e), 'error'); }
  };
  const add = async () => {
    if (draft.name.trim().length < 3) return show('Enter a category name', 'info');
    try {
      const saved = await saveCategory(null, { name: draft.name.trim(), description: draft.description.trim() || null, icon: draft.icon.trim() || null, sort_order: 50, is_active: true });
      setList((prev) => [...(prev || []), saved]);
      setDraft({ name: '', description: '', icon: '' });
    } catch (e) { show(marketplaceErrorMessage(e), 'error'); }
  };

  if (list === null) return <div className="card"><LoadingState /></div>;
  return (
    <div className="space-y-4">
      {error && <ErrorState message={error} />}
      <div className="card divide-y divide-cream-200">
        {list.map((c) => (
          <div key={c.id} className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-charcoal-800">{c.name}</p>
              <p className="text-xs text-charcoal-500 truncate">{c.description}</p>
            </div>
            <Badge variant={c.is_active === false ? 'default' : 'success'}>{c.is_active === false ? 'Hidden' : 'Shown'}</Badge>
            <button onClick={() => update(c, { is_active: c.is_active === false })} className="btn-ghost py-1.5 px-3 text-sm">{c.is_active === false ? 'Show' : 'Hide'}</button>
          </div>
        ))}
      </div>
      <div className="card p-4 grid sm:grid-cols-[1fr_1fr_140px_auto] gap-2 items-end">
        <Input label="New category" value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} />
        <Input label="Description" value={draft.description} onChange={(v) => setDraft({ ...draft, description: v })} />
        <Input label="Icon name" value={draft.icon} onChange={(v) => setDraft({ ...draft, icon: v })} />
        <button onClick={add} className="btn-primary"><Plus size={14} /> Add</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Cities
function CitiesAdmin() {
  const { show } = useToast();
  const [list, setList] = useState<City[] | null>(null);
  const [draft, setDraft] = useState({ name: '', state: '', lat: '', lng: '' });
  useEffect(() => { fetchAllCitiesForAdmin().then(setList).catch((e) => { setList([]); show(marketplaceErrorMessage(e), 'error'); }); }, [show]);

  const update = async (c: City, patch: Partial<City>) => {
    try {
      const saved = await saveCity(c.id, { name: c.name, state: c.state, is_popular: c.is_popular, is_active: c.is_active, sort_order: c.sort_order, latitude: c.latitude, longitude: c.longitude, ...patch });
      setList((prev) => (prev || []).map((x) => (x.id === saved.id ? saved : x)));
    } catch (e) { show(marketplaceErrorMessage(e), 'error'); }
  };
  const add = async () => {
    const lat = draft.lat ? Number(draft.lat) : null; const lng = draft.lng ? Number(draft.lng) : null;
    if (draft.name.trim().length < 2) return show('Enter a city name', 'info');
    if ((lat != null && (lat < 6 || lat > 37)) || (lng != null && (lng < 68 || lng > 98))) return show('Coordinates must be inside India', 'info');
    try {
      const saved = await saveCity(null, { name: draft.name.trim(), state: draft.state.trim() || null, is_popular: false, is_active: true, sort_order: 50, latitude: lat, longitude: lng });
      setList((prev) => [...(prev || []), saved]);
      setDraft({ name: '', state: '', lat: '', lng: '' });
    } catch (e) { show(marketplaceErrorMessage(e), 'error'); }
  };

  if (list === null) return <div className="card"><LoadingState /></div>;
  return (
    <div className="space-y-4">
      <div className="card divide-y divide-cream-200">
        {list.map((c) => (
          <div key={c.id} className="p-3.5 flex flex-wrap items-center gap-2">
            <p className="flex-1 min-w-[10rem] text-sm font-semibold text-charcoal-800">{c.name}<span className="font-normal text-charcoal-500">{c.state ? `, ${c.state}` : ''}</span></p>
            <button onClick={() => update(c, { is_popular: !c.is_popular })} className={cn('chip text-xs', c.is_popular && 'chip-active')}>Popular</button>
            <button onClick={() => update(c, { is_active: !c.is_active })} className={cn('chip text-xs', c.is_active && 'chip-active')}>{c.is_active ? 'Active' : 'Inactive'}</button>
          </div>
        ))}
      </div>
      <div className="card p-4 grid sm:grid-cols-[1fr_1fr_110px_110px_auto] gap-2 items-end">
        <Input label="New city" value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} />
        <Input label="State" value={draft.state} onChange={(v) => setDraft({ ...draft, state: v })} />
        <Input label="Latitude" value={draft.lat} onChange={(v) => setDraft({ ...draft, lat: v })} />
        <Input label="Longitude" value={draft.lng} onChange={(v) => setDraft({ ...draft, lng: v })} />
        <button onClick={add} className="btn-primary"><Plus size={14} /> Add</button>
      </div>
      <p className="text-xs text-charcoal-500">Coordinates are used only for "Use my location" in the city picker.</p>
    </div>
  );
}

function PanditCitiesAdmin() {
  const [pandits, setPandits] = useState<Pandit[] | null>(null);
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => { fetchAllPanditsForAdmin().then(setPandits).catch(() => setPandits([])); }, []);
  const shown = useMemo(() => (pandits || []).filter((p) => !q.trim() || p.display_name.toLowerCase().includes(q.trim().toLowerCase())), [pandits, q]);
  if (pandits === null) return <div className="card"><LoadingState /></div>;
  return (
    <div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pandits" className="input py-2 mb-3" aria-label="Search pandits" />
      <div className="card divide-y divide-cream-200">
        {shown.map((p) => (
          <div key={p.id} className="p-4">
            <div className="flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-charcoal-800 truncate">{p.display_name}</p>
                <p className="text-xs text-charcoal-500 truncate">{p.location} · {p.verification_status}</p>
              </div>
              <button onClick={() => setOpenId(openId === p.id ? null : p.id)} className="btn-outline py-1.5 px-3 text-sm">{openId === p.id ? 'Close' : 'Service Cities'}</button>
            </div>
            {openId === p.id && <div className="mt-3"><ServiceCities panditId={p.id} title={`Cities ${p.display_name} serves`} compact /></div>}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Pricing + refunds
function PricingAdmin() {
  const { show } = useToast();
  const [s, setS] = useState<PricingSettings | null>(null);
  const [rules, setRules] = useState<CancellationRule[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    Promise.all([fetchPricingSettings(), fetchCancellationRules()])
      .then(([a, b]) => { setS(a); setRules(b); })
      .catch((e) => setError(marketplaceErrorMessage(e)));
  }, []);

  if (error) return <div className="card"><ErrorState message={error} /></div>;
  if (!s) return <div className="card"><LoadingState /></div>;

  const num = (v: string) => (v === '' ? 0 : Number(v));
  const saveSettings = async () => {
    const bad = [s.platform_fee_flat, s.platform_fee_percent, s.tax_percent, s.advance_percent].some((n) => !Number.isFinite(n) || n < 0);
    if (bad || s.platform_fee_percent > 50 || s.tax_percent > 50 || s.advance_percent < 10 || s.advance_percent > 100 || !Number.isInteger(s.platform_fee_flat)) {
      return show('Check the values: fees and tax up to 50%, advance between 10% and 100%.', 'error');
    }
    if (!s.online_payments_enabled && !s.allow_pay_later) return show('Allow at least one payment option.', 'error');
    setBusy(true);
    try { await savePricingSettings(s); show('Pricing settings saved', 'success'); } catch (e) { show(marketplaceErrorMessage(e), 'error'); }
    setBusy(false);
  };
  const saveRule = async (r: CancellationRule) => {
    try { await saveCancellationRule(r); show(`${r.label} saved`, 'success'); } catch (e) { show(marketplaceErrorMessage(e), 'error'); }
  };

  return (
    <div className="space-y-5">
      <div className="card p-5">
        <p className="font-display text-lg font-semibold text-charcoal-800">Booking charges</p>
        <p className="text-xs text-charcoal-500 mt-1">Applied by the database to every new booking. Confirm tax treatment with your accountant before setting a tax rate.</p>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-4">
          <Input label="Platform fee, flat (₹)" type="number" value={String(s.platform_fee_flat)} onChange={(v) => setS({ ...s, platform_fee_flat: num(v) })} />
          <Input label="Platform fee (%)" type="number" value={String(s.platform_fee_percent)} onChange={(v) => setS({ ...s, platform_fee_percent: num(v) })} />
          <Input label="Tax on fee and samagri (%)" type="number" value={String(s.tax_percent)} onChange={(v) => setS({ ...s, tax_percent: num(v) })} />
          <Input label="Advance payment (%)" type="number" value={String(s.advance_percent)} onChange={(v) => setS({ ...s, advance_percent: num(v) })} />
        </div>
        <div className="flex flex-col gap-2 mt-4 text-sm text-charcoal-700">
          <label className="flex items-center gap-2"><input type="checkbox" className="w-4 h-4 accent-primary-700" checked={s.allow_pay_later} onChange={(e) => setS({ ...s, allow_pay_later: e.target.checked })} /> Allow "Pay after the puja"</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="w-4 h-4 accent-primary-700" checked={s.online_payments_enabled} onChange={(e) => setS({ ...s, online_payments_enabled: e.target.checked })} /> Online payments (Razorpay)</label>
          {s.online_payments_enabled && <p className="text-xs text-warning-700">Turn this on only after the Razorpay keys are set and the payment functions are deployed, otherwise devotees will see a payment error.</p>}
        </div>
        <div className="flex justify-end mt-4"><button onClick={saveSettings} disabled={busy} className="btn-primary">{busy ? 'Saving…' : 'Save Settings'}</button></div>
      </div>

      <div className="card p-5">
        <p className="font-display text-lg font-semibold text-charcoal-800">Cancellation and refund rules</p>
        <p className="text-xs text-charcoal-500 mt-1">Shown to devotees before they pay, and used to calculate refund eligibility when they cancel. Refunds are always reviewed before they are issued.</p>
        <div className="divide-y divide-cream-200 mt-3">
          {rules.map((r, i) => (
            <div key={r.stage} className="py-3 grid sm:grid-cols-[1fr_120px_auto] gap-2 items-end">
              <Input label={`Stage ${i + 1}`} value={r.label} onChange={(v) => setRules(rules.map((x) => (x.stage === r.stage ? { ...x, label: v } : x)))} />
              <Input label="Refund %" type="number" value={String(r.refund_percent)} onChange={(v) => setRules(rules.map((x) => (x.stage === r.stage ? { ...x, refund_percent: Math.max(0, Math.min(100, Math.round(num(v)))) } : x)))} />
              <button onClick={() => saveRule(r)} className="btn-outline">Save</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- inputs
function Input({ label, value, onChange, type = 'text', className }: { label: string; value: string; onChange: (v: string) => void; type?: string; className?: string }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="label">{label}</label>
      <input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} className="input py-2" />
    </div>
  );
}

function TextList({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <textarea id={id} rows={4} value={value} onChange={(e) => onChange(e.target.value)} className="input resize-none" />
    </div>
  );
}
