
/**
 * Admin operations. Every call here succeeds only because RLS sees the caller's stored
 * profile role as 'admin' (pujanow_is_admin()); for anyone else the database refuses it.
 */
import { supabase } from '@/lib/supabase';
import type {
  Booking,
  CancellationRule,
  Category,
  City,
  Pandit,
  PricingSettings,
  Puja,
  PujaPackage,
  PackageTier,
  RitualStep,
  FaqItem,
  PujaSamagriLink,
  SamagriProduct,
  SamagriOrder,
  SamagriOrderItem,
} from '@/types';
import { slugify } from '@/lib/utils';

// ---------------------------------------------------------------- Pujas

export async function fetchAllPujasAdmin(): Promise<Puja[]> {
  const { data, error } = await supabase
    .from('pujas')
    .select('*, category:categories(*)')
    .order('name');

  if (error) throw error;
  return data as Puja[];
}

export type PujaInput = Pick<
  Puja,
  'name' | 'description' | 'short_description' | 'category_id' |
  'image_url' | 'duration_mins' | 'is_featured'
> & {
  benefits: string[];
  samagri_items: string[];

  // Guide fields. Omitted when the columns don't exist yet.
  significance?: string | null;
  ritual_steps?: RitualStep[];
  faqs?: FaqItem[];
  occasions?: string[];
};

// ---------------------------------------------------------------- Samagri checklist links

export async function fetchSamagriLinksAdmin(
  pujaId: string,
): Promise<PujaSamagriLink[]> {
  const { data, error } = await supabase
    .from('puja_samagri_products')
    .select('*, product:samagri_products(*)')
    .eq('puja_id', pujaId)
    .order('sort_order');

  if (error) throw error;
  return data as PujaSamagriLink[];
}

export async function addSamagriLink(
  pujaId: string,
  productId: string,
  label: string,
  quantity: number,
  sortOrder: number,
): Promise<void> {
  const { error } = await supabase
    .from('puja_samagri_products')
    .insert({
      puja_id: pujaId,
      product_id: productId,
      item_label: label,
      quantity,
      sort_order: sortOrder,
    });

  if (error) throw error;
}

export async function removeSamagriLink(id: string): Promise<void> {
  const { error } = await supabase
    .from('puja_samagri_products')
    .delete()
    .eq('id', id);

  if (error) throw error;
}

// ---------------------------------------------------------------- Samagri orders

export async function fetchSamagriOrdersAdmin(): Promise<SamagriOrder[]> {
  const { data: orders, error } = await supabase
    .from('samagri_orders')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(1000);

  if (error) throw error;
  if (!orders?.length) return [];

  const orderIds = orders.map((order) => order.id);

  const { data: items, error: itemsError } = await supabase
    .from('samagri_order_items')
    .select('*')
    .in('order_id', orderIds);

  if (itemsError) throw itemsError;

  const itemsByOrder = new Map<string, SamagriOrderItem[]>();

  for (const item of (items || []) as SamagriOrderItem[]) {
    const existing = itemsByOrder.get(item.order_id) || [];
    existing.push(item);
    itemsByOrder.set(item.order_id, existing);
  }

  return orders.map((order) => ({
    ...order,
    items: itemsByOrder.get(order.id) || [],
  })) as SamagriOrder[];
}

export async function adminSetSamagriOrderStatus(
  order: SamagriOrder,
  status: SamagriOrder['status'],
): Promise<SamagriOrder> {
  const { data, error } = await supabase
    .from('samagri_orders')
    .update({ status })
    .eq('id', order.id)
    .eq('status', order.status)
    .select('*');

  if (error) throw error;

  if (!data || data.length !== 1) {
    throw new Error(
      'This order changed in the meantime. Refresh and try again.',
    );
  }

  return {
    ...data[0],
    items: order.items || [],
  } as SamagriOrder;
}

// ---------------------------------------------------------------- Samagri products

export async function fetchAllProductsAdmin(): Promise<SamagriProduct[]> {
  const { data, error } = await supabase
    .from('samagri_products')
    .select('*')
    .order('name');

  if (error) throw error;
  return data as SamagriProduct[];
}

// ---------------------------------------------------------------- Puja management

export async function savePuja(
  id: string | null,
  input: PujaInput,
): Promise<Puja> {
  const row = {
    ...input,
    image_url: input.image_url?.trim() || null,
    short_description: input.short_description?.trim() || null,
  };

  if (id) {
    const { data, error } = await supabase
      .from('pujas')
      .update(row)
      .eq('id', id)
      .select('*, category:categories(*)')
      .single();

    if (error) throw error;
    return data as Puja;
  }

  // New pujas start inactive: add a package, then activate.
  const { data, error } = await supabase
    .from('pujas')
    .insert({
      ...row,
      slug: slugify(input.name),
      is_active: false,
      starting_price: 0,
    })
    .select('*, category:categories(*)')
    .single();

  if (error) throw error;
  return data as Puja;
}

export async function setPujaActive(
  id: string,
  active: boolean,
): Promise<void> {
  const { error } = await supabase
    .from('pujas')
    .update({ is_active: active })
    .eq('id', id);

  if (error) throw error;
}

// ---------------------------------------------------------------- Packages

export async function fetchPackagesAdmin(
  pujaId: string,
): Promise<PujaPackage[]> {
  const { data, error } = await supabase
    .from('puja_packages')
    .select('*')
    .eq('puja_id', pujaId)
    .order('sort_order');

  if (error) throw error;
  return data as PujaPackage[];
}

export type PackageInput = Pick<
  PujaPackage,
  'name' | 'description' | 'dakshina' | 'samagri_charge' |
  'inclusions' | 'exclusions' | 'is_active'
>;

const TIER_ORDER: Record<PackageTier, number> = {
  basic: 1,
  standard: 2,
  premium: 3,
};

export async function savePackage(
  pujaId: string,
  tier: PackageTier,
  input: PackageInput,
): Promise<PujaPackage> {
  const { data, error } = await supabase
    .from('puja_packages')
    .upsert(
      {
        puja_id: pujaId,
        tier,
        sort_order: TIER_ORDER[tier],
        ...input,
      },
      { onConflict: 'puja_id,tier' },
    )
    .select('*')
    .single();

  if (error) throw error;
  return data as PujaPackage;
}

// ---------------------------------------------------------------- Pandit assignment to pujas

export async function fetchPujaPanditIds(
  pujaId: string,
): Promise<string[]> {
  const { data, error } = await supabase
    .from('puja_pandits')
    .select('pandit_id')
    .eq('puja_id', pujaId);

  if (error) throw error;
  return (data || []).map((r) => r.pandit_id as string);
}

export async function assignPanditToPuja(
  pujaId: string,
  panditId: string,
): Promise<void> {
  const { error } = await supabase
    .from('puja_pandits')
    .insert({ puja_id: pujaId, pandit_id: panditId });

  if (error && error.code !== '23505') throw error;
}

export async function unassignPanditFromPuja(
  pujaId: string,
  panditId: string,
): Promise<void> {
  const { error } = await supabase
    .from('puja_pandits')
    .delete()
    .eq('puja_id', pujaId)
    .eq('pandit_id', panditId);

  if (error) throw error;
}

// ---------------------------------------------------------------- Categories

export async function fetchAllCategoriesAdmin(): Promise<Category[]> {
  const { data, error } = await supabase
    .from('categories')
    .select('*')
    .order('sort_order');

  if (error) throw error;
  return data as Category[];
}

export async function saveCategory(
  id: string | null,
  input: Pick<Category, 'name' | 'description' | 'icon' | 'sort_order'> & {
    is_active: boolean;
  },
): Promise<Category> {
  const q = id
    ? supabase.from('categories').update(input).eq('id', id)
    : supabase.from('categories').insert({
        ...input,
        slug: slugify(input.name),
      });

  const { data, error } = await q.select('*').single();

  if (error) throw error;
  return data as Category;
}

// ---------------------------------------------------------------- Cities

export async function saveCity(
  id: string | null,
  input: Pick<
    City,
    'name' | 'state' | 'is_popular' | 'is_active' | 'sort_order'
  > & {
    latitude: number | null;
    longitude: number | null;
  },
): Promise<City> {
  const q = id
    ? supabase.from('cities').update(input).eq('id', id)
    : supabase.from('cities').insert({
        ...input,
        slug: slugify(input.name),
      });

  const { data, error } = await q.select('*').single();

  if (error) throw error;
  return data as City;
}

// ---------------------------------------------------------------- Pricing + policy

export async function savePricingSettings(
  input: PricingSettings,
): Promise<void> {
  const { error } = await supabase
    .from('pricing_settings')
    .update(input)
    .eq('id', true);

  if (error) throw error;
}

export async function saveCancellationRule(
  rule: Pick<
    CancellationRule,
    'stage' | 'label' | 'refund_percent' | 'description'
  >,
): Promise<void> {
  const { error } = await supabase
    .from('cancellation_rules')
    .update({
      label: rule.label,
      refund_percent: rule.refund_percent,
      description: rule.description,
    })
    .eq('stage', rule.stage);

  if (error) throw error;
}

// ---------------------------------------------------------------- Bookings

export async function fetchBookingsAdmin(): Promise<Booking[]> {
  const { data, error } = await supabase
    .from('bookings')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(1000);

  if (error) throw error;
  return data as Booking[];
}

/** Verified, available pandits who offer the puja, serve the booking's city and speak its language. */
export async function fetchReplacementCandidates(
  b: Booking,
): Promise<Pandit[]> {
  if (!b.puja_id) return [];

  const [{ data: offer, error: e1 }, cityRes] = await Promise.all([
    supabase
      .from('puja_pandits')
      .select('pandit:pandits(*)')
      .eq('puja_id', b.puja_id),

    b.city_id
      ? supabase
          .from('pandit_service_cities')
          .select('pandit_id')
          .eq('city_id', b.city_id)
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (e1) throw e1;

  const inCity = cityRes.data
    ? new Set(cityRes.data.map((r: { pandit_id: string }) => r.pandit_id))
    : null;

  const lang = b.language?.trim().toLowerCase();

  return ((offer || []) as unknown as {
    pandit: Pandit | null;
  }[])
    .map((r) => r.pandit)
    .filter((p): p is Pandit => Boolean(p))
    .filter(
      (p) =>
        p.verification_status === 'verified' &&
        p.is_available &&
        p.id !== b.pandit_id &&
        (!inCity || inCity.has(p.id)) &&
        (!lang ||
          p.languages.some(
            (l) => l.trim().toLowerCase() === lang,
          )),
    );
}

/** Busy check for a replacement on the booking's date (confirmed bookings at the same time). */
export async function panditBusyAt(
  panditId: string,
  date: string,
  time: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from('bookings')
    .select('id')
    .eq('pandit_id', panditId)
    .eq('scheduled_date', date)
    .eq('scheduled_time', time)
    .eq('status', 'confirmed')
    .limit(1);

  if (error) throw error;
  return (data || []).length > 0;
}

/**
 * Assigns or replaces the pandit on a booking. The booking goes back to 'pending' so the new pandit
 * accepts it themselves (never auto-confirmed), and both the devotee and the pandit are notified.
 */
export async function assignPanditToBooking(
  b: Booking,
  p: Pandit,
): Promise<Booking> {
  const { data, error } = await supabase
    .from('bookings')
    .update({
      pandit_id: p.id,
      pandit_name: p.display_name,
      status: 'pending',
      responded_at: null,
      rejection_reason: null,
    })
    .eq('id', b.id)
    .in('status', ['pending', 'confirmed', 'rejected'])
    .select('*');

  if (error) throw error;

  if (!data || data.length !== 1) {
    throw new Error(
      'This booking changed in the meantime. Refresh and try again.',
    );
  }

  // The devotee, the new pandit and any previous pandit are notified by the database
  // (trigger pn_bookings_notify_assignment), only when pandit_id actually changes, so a retried or
  // repeated assignment never sends duplicates.
  return data[0] as Booking;
}

export async function adminSetBookingStatus(
  b: Booking,
  status: 'confirmed' | 'cancelled' | 'completed',
  reason?: string,
): Promise<Booking> {
  const patch: Record<string, unknown> = { status };

  if (status === 'cancelled') {
    patch.cancellation_reason = reason?.trim() || 'Cancelled by PujaNow';
  }

  const { data, error } = await supabase
    .from('bookings')
    .update(patch)
    .eq('id', b.id)
    .eq('status', b.status)
    .select('*');

  if (error) throw error;

  if (!data || data.length !== 1) {
    throw new Error(
      'This booking changed in the meantime. Refresh and try again.',
    );
  }

  return data[0] as Booking;
}

export async function updateRefund(
  b: Booking,
  input: {
    refund_status: NonNullable<Booking['refund_status']>;
    refund_amount: number;
    refund_reference: string | null;
  },
): Promise<Booking> {
  const fullyRefunded =
    input.refund_status === 'completed' &&
    input.refund_amount > 0 &&
    input.refund_amount >= (b.amount_paid || 0);

  const { data, error } = await supabase
    .from('bookings')
    .update(
      fullyRefunded
        ? { ...input, payment_status: 'refunded' }
        : input,
    )
    .eq('id', b.id)
    .select('*')
    .single();

  if (error) throw error;

  if (input.refund_status !== b.refund_status) {
    const label = {
      pending_review: 'is under review',
      initiated: 'has been initiated',
      completed: 'has been completed',
      rejected: 'was not approved',
      not_applicable: 'is not applicable',
    }[input.refund_status];

    await supabase.from('notifications').insert({
      user_id: b.customer_id,
      type: 'payment_status',
      link: '/dashboard/bookings',
      title: 'Refund update',
      body: `Your refund of ₹${input.refund_amount.toLocaleString(
        'en-IN',
      )} for ${b.puja_name} (${b.booking_ref}) ${label}.${
        input.refund_reference
          ? ` Reference: ${input.refund_reference}.`
          : ''
      }`,
    });
  }

  return data as Booking;
}
