
import { useEffect, useMemo, useState } from 'react';
import { useToast } from '@/lib/toast';
import {
  fetchSamagriOrdersAdmin,
  adminSetSamagriOrderStatus,
} from '@/lib/admin';
import type { SamagriOrder } from '@/types';
import { SectionTitle } from '@/components/DashboardShell';
import { Badge, EmptyState, ErrorState, LoadingState } from '@/components/ui';
import { cn, formatDateTime, formatINR } from '@/lib/utils';
import { Package, Search, RefreshCw, MapPin } from 'lucide-react';

type OrderStatus = SamagriOrder['status'];
type StatusFilter = OrderStatus | 'all';

const statuses: OrderStatus[] = [
  'pending', 'paid', 'shipped', 'delivered', 'cancelled',
];

const statusLabels: Record<OrderStatus, string> = {
  pending: 'Pending',
  paid: 'Paid',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const statusVariant: Record<OrderStatus, 'warning' | 'success' | 'default' | 'error'> = {
  pending: 'warning',
  paid: 'success',
  shipped: 'primary' as 'success',
  delivered: 'default',
  cancelled: 'error',
};

export function SamagriOrdersManager() {
  const [orders, setOrders] = useState<SamagriOrder[] | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const { show } = useToast();

  const load = async () => {
    setError('');
    try {
      const result = await fetchSamagriOrdersAdmin();
      setOrders(result);
    } catch (e) {
      setOrders([]);
      setError(e instanceof Error ? e.message : 'Could not load orders.');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();

    return (orders || []).filter((order) =>
      (status === 'all' || order.status === status) &&
      (!q ||
        order.order_ref.toLowerCase().includes(q) ||
        order.customer_id.toLowerCase().includes(q) ||
        order.city.toLowerCase().includes(q) ||
        order.address.toLowerCase().includes(q))
    );
  }, [orders, status, query]);

  const updateStatus = async (order: SamagriOrder, nextStatus: OrderStatus) => {
    if (order.status === nextStatus) return;

    setUpdatingId(order.id);
    try {
      const updated = await adminSetSamagriOrderStatus(order, nextStatus);
      setOrders((prev) =>
        (prev || []).map((item) => item.id === updated.id ? updated : item)
      );
      show(`Order ${order.order_ref} updated to ${statusLabels[nextStatus]}.`, 'success');
    } catch (e) {
      show(e instanceof Error ? e.message : 'Could not update order.', 'error');
      await load();
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div>
      <SectionTitle
        title="Samagri Orders"
        subtitle="View customer orders, delivery details and manage order status."
        action={
          <button onClick={() => void load()} className="btn-ghost">
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />

      <div className="card p-4 mb-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {(['all', ...statuses] as const).map((s) => (
            <button
              key={s}
              onClick={() => setStatus(s)}
              className={cn('chip', status === s && 'chip-active')}
            >
              {s === 'all' ? 'All orders' : statusLabels[s]}
              {s !== 'all' && orders && (
                <span className="ml-1 text-[11px]">
                  ({orders.filter((o) => o.status === s).length})
                </span>
              )}
            </button>
          ))}
        </div>

        <label className="relative block">
          <span className="sr-only">Search orders</span>
          <Search
            size={15}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-charcoal-400"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search order ID, customer ID, city or address"
            className="input pl-10 py-2"
          />
        </label>
      </div>

      {orders === null ? (
        <div className="card">
          <LoadingState label="Loading Samagri orders..." />
        </div>
      ) : error ? (
        <div className="card">
          <ErrorState message={error} onRetry={() => void load()} />
        </div>
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Package size={26} />}
            title="No orders found"
            description="Orders will appear here when customers place them."
          />
        </div>
      ) : (
        <div className="card divide-y divide-cream-200 overflow-hidden">
          {filtered.map((order) => (
            <div key={order.id} className="p-4 space-y-3">
              <button
                onClick={() => setOpenId(openId === order.id ? null : order.id)}
                className="w-full text-left flex flex-col sm:flex-row sm:items-center gap-3"
              >
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-sm text-charcoal-800">
                    {order.order_ref}
                  </p>
                  <p className="text-xs text-charcoal-500 mt-1">
                    {formatDateTime(order.created_at)} · {order.city}
                  </p>
                  <p className="text-xs text-charcoal-500 mt-1">
                    Customer ID: {order.customer_id}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-semibold text-charcoal-800">
                    {formatINR(order.total)}
                  </span>
                  <Badge variant={statusVariant[order.status]}>
                    {statusLabels[order.status]}
                  </Badge>
                </div>
              </button>

              {openId === order.id && (
                <div className="rounded-xl bg-cream-100 p-4 space-y-4">
                  <div>
                    <p className="text-xs font-semibold uppercase text-charcoal-500 mb-2">
                      Ordered products
                    </p>
                    <div className="space-y-3">
                      {(order.items || []).map((item) => (
                        <div key={item.id} className="flex items-center gap-3">
                          {item.product_image ? (
                            <img
                              src={item.product_image}
                              alt={item.product_name}
                              className="w-12 h-12 rounded-lg object-cover"
                            />
                          ) : (
                            <div className="w-12 h-12 rounded-lg bg-cream-300 flex items-center justify-center">
                              <Package size={18} />
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-charcoal-800">
                              {item.product_name}
                            </p>
                            <p className="text-xs text-charcoal-500">
                              {item.quantity} × {formatINR(item.unit_price)}
                            </p>
                          </div>
                          <p className="text-sm font-semibold">
                            {formatINR(item.subtotal)}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-cream-300 pt-3">
                    <p className="text-xs font-semibold uppercase text-charcoal-500 mb-2">
                      Delivery details
                    </p>
                    <p className="text-sm text-charcoal-700 flex gap-2">
                      <MapPin size={16} className="shrink-0 mt-0.5" />
                      {order.address}, {order.city}
                      {order.pincode ? ` - ${order.pincode}` : ''}
                    </p>
                    <p className="text-xs text-charcoal-500 mt-2">
                      Payment method: {order.payment_method || 'Not specified'}
                    </p>
                  </div>

                  <div className="border-t border-cream-300 pt-3">
                    <label className="block text-xs font-semibold text-charcoal-600 mb-2">
                      Update order status
                    </label>
                    <select
                      value={order.status}
                      disabled={updatingId === order.id}
                      onChange={(e) =>
                        void updateStatus(order, e.target.value as OrderStatus)
                      }
                      className="input py-2"
                    >
                      {statuses.map((s) => (
                        <option key={s} value={s}>
                          {statusLabels[s]}
                        </option>
                      ))}
                    </select>
                    {updatingId === order.id && (
                      <p className="text-xs text-charcoal-500 mt-2">
                        Updating order...
                      </p>
                    )}
                  </div>

                  <div className="flex justify-between items-center border-t border-cream-300 pt-3">
                    <span className="text-sm font-semibold">Order total</span>
                    <span className="text-lg font-bold text-charcoal-800">
                      {formatINR(order.total)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

