// Razorpay webhook: records captured payments even if the devotee closed the browser,
// and marks failed attempts. Deploy with --no-verify-jwt; authenticity is checked with
// the X-Razorpay-Signature header and RAZORPAY_WEBHOOK_SECRET.
import { adminClient, env, hmacSha256Hex, json, safeEqual } from '../_shared/common.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const secret = env('RAZORPAY_WEBHOOK_SECRET');
  if (!secret) return json({ error: 'Webhook not configured' }, 503);

  const raw = await req.text();
  const signature = req.headers.get('X-Razorpay-Signature') || '';
  const expected = await hmacSha256Hex(secret, raw);
  if (!safeEqual(expected, signature.toLowerCase())) return json({ error: 'Invalid signature' }, 401);

  let event: { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string; error_description?: string } } } };
  try { event = JSON.parse(raw); } catch { return json({ error: 'Bad payload' }, 400); }

  const entity = event.payload?.payment?.entity;
  const orderId = entity?.order_id;
  const paymentId = entity?.id;
  if (!orderId || !paymentId) return json({ ok: true, ignored: true });

  const db = adminClient();
  if (event.event === 'payment.captured' || event.event === 'order.paid') {
    const { error } = await db.rpc('pujanow_record_payment', { p_order_id: orderId, p_payment_id: paymentId });
    // Unknown orders (not created by PujaNow) are acknowledged so Razorpay stops retrying.
    if (error && !/Unknown payment order/i.test(error.message)) {
      console.error('record_payment failed', error.message);
      return json({ error: 'retry' }, 500);
    }
  } else if (event.event === 'payment.failed') {
    await db.rpc('pujanow_record_payment_failure', { p_order_id: orderId, p_reason: entity?.error_description || 'Payment failed' });
  }
  return json({ ok: true });
});
