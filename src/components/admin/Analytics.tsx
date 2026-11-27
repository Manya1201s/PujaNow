import { useMemo } from 'react';
import type { Booking } from '@/types';
import type { PanditWithOwner } from '@/lib/panditManagement';
import { formatINR } from '@/lib/utils';

/** Metrics computed from real booking rows (nothing here is sample data). */
export function Analytics({ bookings, pandits }: { bookings: Booking[]; pandits: PanditWithOwner[] }) {
  const m = useMemo(() => {
    const count = (s: Booking['status']) => bookings.filter((b) => b.status === s).length;
    const collected = bookings.reduce((sum, b) => sum + (b.amount_paid || 0), 0);
    const refunded = bookings.filter((b) => b.refund_status === 'completed').reduce((sum, b) => sum + (b.refund_amount || 0), 0);
    const completedValue = bookings.filter((b) => b.status === 'completed').reduce((sum, b) => sum + b.amount, 0);

    const byCity = new Map<string, number>();
    const byPuja = new Map<string, number>();
    bookings.forEach((b) => {
      byCity.set(b.city, (byCity.get(b.city) || 0) + 1);
      byPuja.set(b.puja_name, (byPuja.get(b.puja_name) || 0) + 1);
    });
    const top = (map: Map<string, number>) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);

    // Completed booking value per month for the last 6 months (by ceremony date).
    const months: { key: string; label: string; value: number }[] = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({ key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: d.toLocaleDateString('en-IN', { month: 'short' }), value: 0 });
    }
    bookings.filter((b) => b.status === 'completed').forEach((b) => {
      const month = months.find((x) => b.scheduled_date.startsWith(x.key));
      if (month) month.value += b.amount;
    });

    return {
      total: bookings.length, completed: count('completed'), pending: count('pending'), confirmed: count('confirmed'),
      cancelled: count('cancelled') + count('rejected'), collected: collected - refunded, completedValue,
      cities: top(byCity), pujas: top(byPuja), months,
      activePandits: pandits.filter((p) => p.verification_status === 'verified' && p.is_available).length,
    };
  }, [bookings, pandits]);

  const maxMonth = Math.max(1, ...m.months.map((x) => x.value));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          ['Total bookings', m.total], ['Completed', m.completed], ['Pending or confirmed', m.pending + m.confirmed], ['Cancelled or declined', m.cancelled],
          ['Collected online (net of refunds)', formatINR(m.collected)], ['Completed booking value', formatINR(m.completedValue)], ['Active pandits', m.activePandits],
        ].map(([label, value]) => (
          <div key={label as string} className="card p-5">
            <p className="font-display text-2xl font-semibold text-charcoal-800 truncate">{value}</p>
            <p className="text-xs text-charcoal-500">{label}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="card p-5">
          <p className="text-sm font-semibold text-charcoal-800">Completed booking value by month</p>
          <div className="flex items-end gap-2 h-36 mt-4" role="img" aria-label={m.months.map((x) => `${x.label} ${formatINR(x.value)}`).join(', ')}>
            {m.months.map((x) => (
              <div key={x.key} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                <div className="w-full rounded-t-md bg-primary-600" style={{ height: `${Math.max(2, (x.value / maxMonth) * 100)}%` }} title={formatINR(x.value)} />
                <span className="text-[11px] text-charcoal-500">{x.label}</span>
              </div>
            ))}
          </div>
        </div>
        <RankList title="Bookings by city" rows={m.cities} />
        <RankList title="Popular pujas" rows={m.pujas} />
      </div>
    </div>
  );
}

function RankList({ title, rows }: { title: string; rows: [string, number][] }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="card p-5">
      <p className="text-sm font-semibold text-charcoal-800">{title}</p>
      {rows.length === 0 ? <p className="text-xs text-charcoal-500 mt-3">No bookings yet.</p> : (
        <ul className="mt-3 space-y-2">
          {rows.map(([name, n]) => (
            <li key={name} className="text-xs">
              <div className="flex justify-between gap-2 text-charcoal-700"><span className="truncate">{name}</span><span className="font-semibold">{n}</span></div>
              <div className="h-1.5 rounded-full bg-cream-200 mt-1"><div className="h-full rounded-full bg-accent-500" style={{ width: `${(n / max) * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
