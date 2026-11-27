/**
 * Razorpay checkout. The browser never decides that a payment succeeded:
 *   1. create-payment-order (Edge Function) creates an order for the amount stored on the booking.
 *   2. Razorpay Checkout collects the payment (card details never touch PujaNow).
 *   3. verify-payment (Edge Function) checks Razorpay's signature with the secret key and records it.
 *   The razorpay-webhook function records captured payments even if this page is closed.
 */
import { supabase } from '@/lib/supabase';
import type { Booking } from '@/types';

const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

type RazorpayResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayInstance = { open: () => void; on: (event: string, cb: (r: { error?: { description?: string } }) => void) => void };
declare global {
  interface Window { Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance }
}

export class PaymentCancelledError extends Error {
  constructor() { super('Payment was cancelled. Your booking is saved and you can pay later from My Bookings.'); this.name = 'PaymentCancelledError'; }
}

function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${CHECKOUT_SRC}"]`);
    const script = existing || document.createElement('script');
    script.addEventListener('load', () => resolve());
    script.addEventListener('error', () => reject(new Error('Could not load the payment window. Check your connection and try again.')));
    if (!existing) { script.src = CHECKOUT_SRC; script.async = true; document.body.appendChild(script); }
  });
}

async function invoke<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    // Supabase wraps non-2xx responses; surface the function's own message when there is one.
    const ctx = (error as { context?: Response }).context;
    let message = error.message;
    try { const j = ctx ? await ctx.json() : null; if (j?.error) message = j.error; } catch { /* keep default */ }
    if (/failed to send|fetch/i.test(message)) message = 'Online payment is not available right now. Your booking is saved; you can pay later from My Bookings.';
    throw new Error(message);
  }
  return data as T;
}

/** Opens Razorpay for whatever the database says is due on this booking. Resolves with the updated booking. */
export async function payForBooking(booking: Pick<Booking, 'id'>): Promise<Booking> {
  const order = await invoke<{
    order_id: string; amount: number; currency: string; key_id: string; description: string; booking_ref: string;
    prefill: { name?: string; email?: string; contact?: string };
  }>('create-payment-order', { booking_id: booking.id });

  await loadCheckout();
  if (!window.Razorpay) throw new Error('Could not load the payment window.');

  const response = await new Promise<RazorpayResponse>((resolve, reject) => {
    // Razorpay keeps its window open after a failed attempt so the devotee can retry,
    // so a failure is reported only when they close the window.
    let lastFailure = '';
    const rzp = new window.Razorpay!({
      key: order.key_id,
      order_id: order.order_id,
      amount: order.amount,
      currency: order.currency,
      name: 'PujaNow',
      description: `${order.description} (${order.booking_ref})`,
      prefill: order.prefill,
      theme: { color: '#641E2B' },
      handler: (r: RazorpayResponse) => resolve(r),
      modal: {
        ondismiss: () => reject(lastFailure
          ? new Error(`${lastFailure} Your booking is saved; you can try again from My Bookings.`)
          : new PaymentCancelledError()),
      },
    });
    rzp.on('payment.failed', (r) => { lastFailure = r.error?.description || 'The payment failed.'; });
    rzp.open();
  });

  const verified = await invoke<{ ok: boolean; booking: Booking }>('verify-payment', { ...response });
  return verified.booking;
}
