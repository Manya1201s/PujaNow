import { useEffect, useMemo, useState } from 'react';
import { Link } from '@/lib/router';
import { useCart } from '@/lib/cart';
import { useToast } from '@/lib/toast';
import { fetchSamagriLinks, linkForItem } from '@/lib/guides';
import type { Puja, PujaSamagriLink } from '@/types';
import { formatINR, cn } from '@/lib/utils';
import { Check, ShoppingBag, Plus, PackageCheck } from 'lucide-react';

/**
 * The puja's samagri list as a checklist. Lines linked to a store product (puja_samagri_products)
 * show the real product, price and stock, with Add to Cart; "Add all available" adds every
 * in-stock linked product that isn't already in the cart. Ticks ("I have this") stay on this page only.
 */
export function SamagriChecklist({ puja }: { puja: Puja }) {
  const { items: cart, addItem } = useCart();
  const { show } = useToast();
  const [links, setLinks] = useState<PujaSamagriLink[] | null>(null);
  const [have, setHave] = useState<Set<string>>(new Set());

  useEffect(() => { fetchSamagriLinks(puja.id).then(setLinks).catch(() => setLinks([])); }, [puja.id]);

  // Checklist lines from the puja, plus linked products that aren't named in the list.
  const rows = useMemo(() => {
    const list = puja.samagri_items || [];
    const used = new Set<string>();
    const out = list.map((item) => {
      const link = links ? linkForItem(item, links) : undefined;
      if (link) used.add(link.id);
      return { item, link };
    });
    (links || []).filter((l) => !used.has(l.id)).forEach((l) => out.push({ item: l.item_label, link: l }));
    return out;
  }, [puja.samagri_items, links]);

  const inCart = (productId: string) => cart.some((c) => c.product.id === productId);
  const addable = rows.filter((r) => r.link?.product && r.link.product.stock > 0 && !inCart(r.link.product.id) && !have.has(r.item));
  const addableTotal = addable.reduce((s, r) => s + r.link!.product!.price * r.link!.quantity, 0);

  const addOne = (l: PujaSamagriLink) => {
    if (!l.product || l.product.stock <= 0) return;
    addItem(l.product, Math.min(l.quantity, l.product.stock));
    show(`${l.product.name} added to cart`, 'success');
  };
  const addAll = () => {
    addable.forEach((r) => addItem(r.link!.product!, Math.min(r.link!.quantity, r.link!.product!.stock)));
    show(`${addable.length} item${addable.length === 1 ? '' : 's'} added to cart`, 'success');
  };
  const toggleHave = (item: string) => setHave((prev) => { const n = new Set(prev); if (n.has(item)) n.delete(item); else n.add(item); return n; });

  if (rows.length === 0) return null;

  return (
    <div className="rounded-3xl bg-gradient-to-br from-accent-50 to-cream-50 border border-accent-200 p-5 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow mb-3">Preparation</p>
          <h2 className="font-display text-3xl font-semibold text-charcoal-800">Samagri checklist</h2>
          <p className="text-sm text-charcoal-500 mt-1">
            {rows.length} items. Tick what you already have{links && links.length > 0 ? ', and add the rest from our store.' : '.'}
          </p>
        </div>
        {addable.length > 0 && (
          <button onClick={addAll} className="btn-primary">
            <ShoppingBag size={15} /> Add All Available ({addable.length}) · {formatINR(addableTotal)}
          </button>
        )}
      </div>

      <ul className="mt-6 divide-y divide-accent-200/70 rounded-2xl bg-cream-50/80 border border-accent-200/70">
        {rows.map(({ item, link }) => {
          const p = link?.product;
          const owned = have.has(item);
          const added = p ? inCart(p.id) : false;
          return (
            <li key={item} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 px-4 py-3">
              <label className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer">
                <input type="checkbox" checked={owned} onChange={() => toggleHave(item)} className="w-4 h-4 accent-primary-700 shrink-0" />
                <span className={cn('text-sm', owned ? 'text-charcoal-400 line-through' : 'text-charcoal-800')}>{item}</span>
              </label>
              {p ? (
                <div className="flex items-center gap-3 pl-7 sm:pl-0 min-w-0">
                  <Link to={`/samagri/${p.slug}`} className="min-w-0 flex flex-col text-xs text-charcoal-600 hover:text-primary-700 max-w-[14rem]">
                    <span className="truncate">{p.name}{link!.quantity > 1 ? ` × ${link!.quantity}` : ''}</span>
                    <b className="text-primary-700">{formatINR(p.price * link!.quantity)}</b>
                  </Link>
                  {p.stock <= 0 ? (
                    <span className="text-xs text-charcoal-500 shrink-0">Out of stock</span>
                  ) : added ? (
                    <span className="text-xs text-success-700 font-medium flex items-center gap-1 shrink-0"><Check size={13} /> In cart</span>
                  ) : (
                    <button onClick={() => addOne(link!)} disabled={owned} className="btn-outline py-1.5 px-3 text-xs shrink-0 disabled:opacity-40" aria-label={`Add ${p.name} to cart`}>
                      <Plus size={13} /> Add to Cart
                    </button>
                  )}
                </div>
              ) : (
                <span className="text-xs text-charcoal-500 pl-7 sm:pl-0">Arrange locally</span>
              )}
            </li>
          );
        })}
      </ul>
      {cart.length > 0 && (
        <Link to="/cart" className="link-arrow mt-4 inline-flex"><PackageCheck size={15} /> View cart ({cart.length})</Link>
      )}
    </div>
  );
}
