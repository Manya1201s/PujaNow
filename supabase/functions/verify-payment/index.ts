// Verifies the Razorpay checkout signature on the server and records the payment once.
// A "success" message from the browser is never trusted on its own.
import { adminClient, callerId, corsHeaders, env, hmacSha256Hex, json, safeEqual } from '../_shared/common.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const keySecret = env('RAZORPAY_KEY_SECRET');
  if (!keySecret) return json({ error: 'Online payments are not set up yet.' }, 503);

  const userId = await callerId(req);
  if (!userId) return json({ error: 'Please sign in again.' }, 401);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* handled below */ }
  const orderId = String(body.razorpay_order_id || '');
  const paymentId = String(body.razorpay_payment_id || '');
  const signature = String(body.razorpay_signature || '');
  if (!orderId || !paymentId || !/^[0-9a-f]{64}$/i.test(signature)) return json({ error: 'Invalid payment details.' }, 400);

  const db = adminClient();
  const { data: payment } = await db
    .from('payments')
    .select('id, booking_id, customer_id, status')
    .eq('razorpay_order_id', orderId)
    .maybeSingle();
  if (!payment || payment.customer_id !== userId) return json({ error: 'Payment not found.' }, 404);

  const expected = await hmacSha256Hex(keySecret, `${orderId}|${paymentId}`);
  if (!safeEqual(expected, signature.toLowerCase())) {
    console.warn('Signature mismatch for order', orderId);
    return json({ error: 'We could not verify this payment. If money was deducted, it will be reconciled automatically.' }, 400);
  }

  // Idempotent: a second call (or the webhook) for the same order changes nothing.
  const { data: booking, error } = await db.rpc('pujanow_record_payment', { p_order_id: orderId, p_payment_id: paymentId });
  if (error) {
    console.error('record_payment failed', error.message);
    return json({ error: 'Payment received but not yet recorded. It will be reconciled automatically.' }, 500);
  }
  return json({ ok: true, booking });
});
