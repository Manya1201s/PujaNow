// Creates a Razorpay order for the amount the DATABASE says is due on a booking.
// The browser sends only the booking id; the amount is never taken from the request.
import { adminClient, callerId, corsHeaders, env, json } from '../_shared/common.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const keyId = env('RAZORPAY_KEY_ID');
  const keySecret = env('RAZORPAY_KEY_SECRET');
  if (!keyId || !keySecret) return json({ error: 'Online payments are not set up yet.' }, 503);

  const userId = await callerId(req);
  if (!userId) return json({ error: 'Please sign in again.' }, 401);

  let bookingId = '';
  try {
    bookingId = String((await req.json())?.booking_id || '');
  } catch { /* handled below */ }
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) return json({ error: 'Invalid booking.' }, 400);

  const db = adminClient();
  const { data: settings } = await db.from('pricing_settings').select('online_payments_enabled').maybeSingle();
  if (!settings?.online_payments_enabled) return json({ error: 'Online payments are turned off.' }, 503);

  const { data: booking, error } = await db
    .from('bookings')
    .select('id, customer_id, booking_ref, puja_name, status, amount, amount_paid, advance_amount, payment_plan, customer_name, customer_email, customer_phone')
    .eq('id', bookingId)
    .eq('customer_id', userId)
    .maybeSingle();
  if (error || !booking) return json({ error: 'Booking not found.' }, 404);
  if (!['pending', 'confirmed'].includes(booking.status)) return json({ error: 'This booking can no longer be paid.' }, 409);

  const paid = booking.amount_paid || 0;
  let due: number;
  let purpose: 'full' | 'advance' | 'balance';
  if (booking.payment_plan === 'advance' && paid === 0) {
    due = booking.advance_amount || 0;
    purpose = 'advance';
  } else {
    due = booking.amount - paid;
    purpose = paid > 0 ? 'balance' : 'full';
  }
  if (!Number.isInteger(due) || due <= 0) return json({ error: 'Nothing is due on this booking.' }, 409);

  const rp = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + btoa(`${keyId}:${keySecret}`) },
    body: JSON.stringify({
      amount: due * 100, // paise
      currency: 'INR',
      receipt: String(booking.booking_ref).slice(0, 40),
      notes: { booking_id: booking.id, purpose },
    }),
  });
  const order = await rp.json().catch(() => null);
  if (!rp.ok || !order?.id) {
    console.error('Razorpay order failed', rp.status, order?.error?.description);
    return json({ error: 'Could not start the payment. Please try again.' }, 502);
  }

  const { error: insertError } = await db.from('payments').insert({
    booking_id: booking.id,
    customer_id: userId,
    purpose,
    amount: due,
    razorpay_order_id: order.id,
  });
  if (insertError) {
    console.error('payments insert failed', insertError.message);
    return json({ error: 'Could not start the payment. Please try again.' }, 500);
  }

  return json({
    order_id: order.id,
    amount: due * 100,
    currency: 'INR',
    key_id: keyId, // the public key id; the secret never leaves the server
    purpose,
    booking_ref: booking.booking_ref,
    description: booking.puja_name,
    prefill: { name: booking.customer_name, email: booking.customer_email || undefined, contact: booking.customer_phone },
  });
});
