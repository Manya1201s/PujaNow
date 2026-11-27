import type { Booking } from '@/types';
import { formatINR } from '@/lib/utils';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/**
 * Opens a printable receipt (Save as PDF from the print dialog). It only shows what is stored on
 * the booking; amounts come from the database, payments only from verified records.
 */
export function printBookingReceipt(b: Booking): boolean {
  const w = window.open('', '_blank', 'width=720,height=900');
  if (!w) return false;
  const rows: [string, string][] = [
    ['Booking ID', b.booking_ref],
    ['Puja', `${b.puja_name}${b.package_tier ? ` (${b.package_tier[0].toUpperCase()}${b.package_tier.slice(1)} package)` : ''}`],
    ['Pandit', b.pandit_name || 'To be assigned'],
    ['Date and time', `${b.scheduled_date} at ${b.scheduled_time}`],
    ['City', b.city],
    ['Devotee', b.customer_name],
    ['Status', b.status],
  ];
  const money: [string, number | null | undefined][] = [
    ['Pandit dakshina', b.dakshina_amount],
    ['Samagri charges', b.samagri_amount],
    ['Platform fee', b.platform_fee],
    ['Taxes', b.tax_amount],
    ['Discount', b.discount_amount ? -b.discount_amount : null],
  ];
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>PujaNow receipt ${esc(b.booking_ref)}</title>
<style>
 body{font-family:Georgia,serif;color:#25201E;max-width:640px;margin:32px auto;padding:0 20px}
 h1{color:#641E2B;margin:0 0 4px;font-size:28px} .muted{color:#6b625c;font-size:13px}
 table{width:100%;border-collapse:collapse;margin-top:20px;font-family:system-ui,sans-serif;font-size:14px}
 td{padding:8px 0;border-bottom:1px solid #eadfcf} td:last-child{text-align:right}
 .total td{font-weight:700;font-size:16px;border-top:2px solid #C6A15B}
 @media print{button{display:none}}
</style></head><body>
<h1>PujaNow</h1><div class="muted">Booking receipt · generated ${esc(new Date().toLocaleString('en-IN'))}</div>
<table>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(String(v))}</td></tr>`).join('')}</table>
<table>${money.filter(([, v]) => v != null).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${formatINR(v as number)}</td></tr>`).join('')}
<tr class="total"><td>Total</td><td>${formatINR(b.amount)}</td></tr>
<tr><td>Paid online (verified)</td><td>${formatINR(b.amount_paid || 0)}</td></tr>
<tr><td>Balance</td><td>${formatINR(Math.max(0, b.amount - (b.amount_paid || 0)))}</td></tr>
${b.refund_amount ? `<tr><td>Refund (${esc(b.refund_status || '')})</td><td>${formatINR(b.refund_amount)}</td></tr>` : ''}
</table>
<p class="muted" style="margin-top:24px">This receipt reflects the booking as recorded by PujaNow. It is not a tax invoice.</p>
<button onclick="window.print()" style="margin-top:12px;padding:10px 18px">Print or Save as PDF</button>
</body></html>`;
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  return true;
}
