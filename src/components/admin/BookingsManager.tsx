import { useEffect, useMemo, useState } from 'react';
import { useToast } from '@/lib/toast';
import {
  fetchBookingsAdmin, fetchReplacementCandidates, panditBusyAt, assignPanditToBooking, adminSetBookingStatus, updateRefund,
} from '@/lib/admin';
import { marketplaceErrorMessage, TIER_LABEL } from '@/lib/marketplace';
import { BOOKING_STATUS_LABEL } from '@/lib/bookingRequests';
import type { Booking, BookingStatus, Pandit } from '@/types';
import { SectionTitle } from '@/components/DashboardShell';
import { Badge, EmptyState, ErrorState, LoadingState, Modal } from '@/components/ui';
import { cn, formatDateTime, formatINR } from '@/lib/utils';
import { CalendarCheck, Search, UserCheck, AlertTriangle, RefreshCw } from 'lucide-react';

const statusVariant: Record<BookingStatus, 'warning' | 'success' | 'default' | 'error'> = {
  pending: 'warning', confirmed: 'success', completed: 'default', cancelled: 'error', rejected: 'error',
};

export function BookingsManager({ initialBookingId }: { initialBookingId?: string }) {
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<BookingStatus | 'all' | 'attention'>('attention');
  const [city, setCity] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(initialBookingId || null);

  const load = () => {
    setError('');
    fetchBookingsAdmin().then(setBookings).catch((e) => { setBookings([]); setError(marketplaceErrorMessage(e, 'Could not load bookings.')); });
  };
  useEffect(load, []);

  const needsAttention = (b: Booking) =>
    (b.status === 'pending' && !b.pandit_id) || (b.status === 'rejected') || b.refund_status === 'pending_review';

  const cities = useMemo(() => [...new Set((bookings || []).map((b) => b.city))].sort(), [bookings]);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (bookings || []).filter((b) =>
      (status === 'all' || (status === 'attention' ? needsAttention(b) : b.status === status))
      && (!city || b.city === city)
      && (!from || b.scheduled_date >= from)
      && (!to || b.scheduled_date <= to)
      && (!s || b.booking_ref.toLowerCase().includes(s) || b.customer_name.toLowerCase().includes(s)
        || b.puja_name.toLowerCase().includes(s) || (b.pandit_name || '').toLowerCase().includes(s)));
  }, [bookings, status, city, from, to, q]);

  const open = (bookings || []).find((b) => b.id === openId) || null;
  const replace = (u: Booking) => setBookings((prev) => (prev || []).map((b) => (b.id === u.id ? u : b)));

  return (
    <div>
      <SectionTitle title="Bookings" subtitle="Every booking on PujaNow, with assignment, cancellation and refund controls."
        action={<button onClick={load} className="btn-ghost"><RefreshCw size={15} /> Refresh</button>} />
      <div className="card p-4 mb-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {(['attention', 'pending', 'confirmed', 'completed', 'cancelled', 'rejected', 'all'] as const).map((s) => (
            <button key={s} onClick={() => setStatus(s)} className={cn('chip', status === s && 'chip-active')}>
              {s === 'attention' ? 'Needs attention' : s === 'all' ? 'All' : BOOKING_STATUS_LABEL[s]}
              {s === 'attention' && bookings && <span className="ml-1 text-[11px]">({bookings.filter(needsAttention).length})</span>}
            </button>
          ))}
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="relative">
            <span className="sr-only">Search bookings</span>
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-charcoal-400 pointer-events-none" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ID, devotee, puja, pandit" className="input pl-10 py-2" />
          </label>
          <select value={city} onChange={(e) => setCity(e.target.value)} className="input py-2" aria-label="City">
            <option value="">All cities</option>
            {cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input py-2" aria-label="From date" />
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input py-2" aria-label="To date" />
        </div>
      </div>

      {bookings === null ? (
        <div className="card"><LoadingState label="Loading bookings…" /></div>
      ) : error ? (
        <div className="card"><ErrorState message={error} onRetry={load} /></div>
      ) : filtered.length === 0 ? (
        <div className="card"><EmptyState icon={<CalendarCheck size={26} />} title="No bookings match" description="Try another status, city or date range." /></div>
      ) : (
        <div className="card divide-y divide-cream-200 overflow-hidden">
          {filtered.map((b) => (
            <button key={b.id} onClick={() => setOpenId(b.id)} className="w-full text-left p-4 hover:bg-cream-100 transition-colors flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-charcoal-800 truncate">{b.puja_name} <span className="font-normal text-charcoal-500">· {b.booking_ref}</span></p>
                <p className="text-xs text-charcoal-500 truncate">{b.scheduled_date} {b.scheduled_time} · {b.city} · {b.customer_name} · {b.pandit_name || 'No pandit assigned'}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {needsAttention(b) && <AlertTriangle size={15} className="text-warning-600" aria-label="Needs attention" />}
                <span className="text-sm font-semibold text-charcoal-800">{formatINR(b.amount)}</span>
                <Badge variant={statusVariant[b.status]}>{BOOKING_STATUS_LABEL[b.status]}</Badge>
              </div>
            </button>
          ))}
        </div>
      )}

      {open && <AdminBookingModal booking={open} onClose={() => setOpenId(null)} onUpdated={replace} />}
    </div>
  );
}

function AdminBookingModal({ booking: b, onClose, onUpdated }: { booking: Booking; onClose: () => void; onUpdated: (b: Booking) => void }) {
  const { show } = useToast();
  const [candidates, setCandidates] = useState<(Pandit & { busy: boolean })[] | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [refund, setRefund] = useState({ status: b.refund_status || 'pending_review', amount: String(b.refund_amount ?? b.amount_paid ?? 0), ref: b.refund_reference || '' });

  const canReassign = b.status === 'pending' || b.status === 'confirmed' || b.status === 'rejected';

  const findCandidates = async () => {
    setError(''); setCandidates(null); setBusy('find');
    try {
      const list = await fetchReplacementCandidates(b);
      const withBusy = await Promise.all(list.map(async (p) => ({ ...p, busy: await panditBusyAt(p.id, b.scheduled_date, b.scheduled_time) })));
      setCandidates(withBusy);
    } catch (e) { setError(marketplaceErrorMessage(e)); setCandidates([]); }
    setBusy('');
  };

  const run = async (key: string, fn: () => Promise<Booking>, ok: string) => {
    setError(''); setBusy(key);
    try { const u = await fn(); onUpdated(u); show(ok, 'success'); }
    catch (e) { setError(marketplaceErrorMessage(e)); }
    setBusy('');
  };

  const rows: [string, string][] = [
    ['Date and time', `${b.scheduled_date} at ${b.scheduled_time}`],
    ['City', `${b.city}${b.pincode ? ` ${b.pincode}` : ''}`],
    ['Address', b.address],
    ['Devotee', `${b.customer_name} · ${b.customer_phone}${b.customer_email ? ` · ${b.customer_email}` : ''}`],
    ['Pandit', b.pandit_name || 'Not assigned'],
    ['Package', b.package_tier ? TIER_LABEL[b.package_tier] : 'Not recorded'],
    ['Language', b.language || 'Not specified'],
    ['Ritual preference', b.ritual_preference || 'None'],
    ['Payment', `${b.payment_plan || b.payment_method || 'n/a'} · paid ${formatINR(b.amount_paid || 0)} of ${formatINR(b.amount)}`],
    ['Created', formatDateTime(b.created_at)],
  ];
  if (b.rejection_reason) rows.push(['Decline reason', b.rejection_reason]);
  if (b.cancellation_reason) rows.push(['Cancellation reason', b.cancellation_reason]);

  return (
    <Modal open onClose={() => !busy && onClose()} title={`Booking ${b.booking_ref}`} size="lg">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-display text-xl font-semibold text-charcoal-800">{b.puja_name}</p>
          <Badge variant={statusVariant[b.status]}>{BOOKING_STATUS_LABEL[b.status]}</Badge>
        </div>
        <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3 text-sm rounded-2xl bg-cream-100/70 border border-cream-300 p-4">
          {rows.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-[11px] uppercase tracking-wider text-charcoal-500">{k}</dt><dd className="text-charcoal-800 break-words">{v}</dd></div>)}
        </dl>

        {error && <p className="text-sm text-error-700 bg-error-50 border border-error-200 rounded-xl px-3 py-2" role="alert">{error}</p>}

        {canReassign && (
          <div className="rounded-2xl border border-cream-300 p-4">
            <p className="text-sm font-semibold text-charcoal-800 flex items-center gap-2"><UserCheck size={15} /> {b.pandit_id ? 'Replace pandit' : 'Assign a pandit'}</p>
            <p className="text-xs text-charcoal-500 mt-1">Only verified, available pandits who offer this puja, serve {b.city}{b.language ? ` and speak ${b.language}` : ''} are listed. The booking returns to "Awaiting response" until the new pandit accepts.</p>
            {candidates === null ? (
              <button onClick={findCandidates} disabled={busy === 'find'} className="btn-outline mt-3">{busy === 'find' ? 'Searching…' : 'Find Suitable Pandits'}</button>
            ) : candidates.length === 0 ? (
              <p className="text-sm text-warning-700 mt-3">No suitable pandit was found. Consider contacting the devotee to change the date, language or city.</p>
            ) : (
              <ul className="mt-3 divide-y divide-cream-200">
                {candidates.map((p) => (
                  <li key={p.id} className="py-2.5 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-charcoal-800 truncate">{p.display_name}</p>
                      <p className="text-xs text-charcoal-500 truncate">{p.experience_years} yrs · {p.languages.join(', ')}{p.busy ? ' · already confirmed at this time' : ''}</p>
                    </div>
                    <button onClick={() => run(`assign-${p.id}`, () => assignPanditToBooking(b, p), `${p.display_name} assigned and notified`)}
                      disabled={p.busy || !!busy} className="btn-primary py-1.5 px-3 text-sm">{busy === `assign-${p.id}` ? 'Assigning…' : 'Assign'}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {(b.status === 'pending' || b.status === 'confirmed') && (
          <div className="rounded-2xl border border-cream-300 p-4 space-y-3">
            <p className="text-sm font-semibold text-charcoal-800">Status</p>
            <div className="flex flex-wrap gap-2">
              {b.status === 'pending' && b.pandit_id && (
                <button onClick={() => run('confirm', () => adminSetBookingStatus(b, 'confirmed'), 'Booking confirmed')} disabled={!!busy} className="btn-outline">Confirm on Pandit's Behalf</button>
              )}
              {b.status === 'confirmed' && (
                <button onClick={() => run('complete', () => adminSetBookingStatus(b, 'completed'), 'Marked as completed')} disabled={!!busy} className="btn-outline">Mark as Completed</button>
              )}
            </div>
            <label htmlFor="admin-cancel" className="label">Cancel with reason</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input id="admin-cancel" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} maxLength={500} placeholder="Reason shown to the devotee" className="input py-2 flex-1" />
              <button onClick={() => run('cancel', () => adminSetBookingStatus(b, 'cancelled', cancelReason), 'Booking cancelled')} disabled={!!busy || cancelReason.trim().length < 5} className="btn-danger">Cancel Booking</button>
            </div>
          </div>
        )}

        {(b.status === 'cancelled' || b.status === 'rejected') && (b.amount_paid || 0) > 0 && (
          <div className="rounded-2xl border border-cream-300 p-4 space-y-3">
            <p className="text-sm font-semibold text-charcoal-800">Refund</p>
            <p className="text-xs text-charcoal-500">Issue the refund in the Razorpay dashboard first, then record it here. The devotee is notified of each change. Policy suggests {formatINR(b.refund_amount || 0)} ({b.refund_percent ?? 0}%).</p>
            <div className="grid sm:grid-cols-3 gap-2">
              <select value={refund.status} onChange={(e) => setRefund({ ...refund, status: e.target.value as NonNullable<Booking['refund_status']> })} className="input py-2" aria-label="Refund status">
                <option value="pending_review">Under review</option>
                <option value="initiated">Initiated</option>
                <option value="completed">Completed</option>
                <option value="rejected">Not approved</option>
              </select>
              <input type="number" min={0} max={b.amount_paid || 0} value={refund.amount} onChange={(e) => setRefund({ ...refund, amount: e.target.value })} className="input py-2" aria-label="Refund amount" />
              <input value={refund.ref} onChange={(e) => setRefund({ ...refund, ref: e.target.value })} placeholder="Razorpay refund ID" maxLength={120} className="input py-2" aria-label="Refund reference" />
            </div>
            <button
              onClick={() => {
                const amount = Number(refund.amount);
                if (!Number.isInteger(amount) || amount < 0 || amount > (b.amount_paid || 0)) { setError(`Refund must be a whole amount up to ${formatINR(b.amount_paid || 0)}.`); return; }
                if ((refund.status === 'initiated' || refund.status === 'completed') && !refund.ref.trim()) { setError('Enter the Razorpay refund ID.'); return; }
                run('refund', () => updateRefund(b, { refund_status: refund.status, refund_amount: amount, refund_reference: refund.ref.trim() || null }), 'Refund updated');
              }}
              disabled={!!busy} className="btn-primary">Save Refund</button>
          </div>
        )}
      </div>
    </Modal>
  );
}
