// Display formatting. Money arrives as integer paise; times are shown in IST,
// the business's clock, whatever the viewer's time zone.

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const count = new Intl.NumberFormat("en-IN");
const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const timeFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Kolkata",
});
const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** ₹54,80,521.05 (Indian digit grouping). */
export const rupees = (paise: number) => inr.format(paise / 100);

export const num = (n: number) => count.format(n);

/** "92.8%": one decimal, for shares of a whole. */
export const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "–");

/** Axis ticks in the units finance reads: "₹0", "₹10L", "₹1.5Cr". Takes rupees. */
export const lakhTick = (rupeesValue: number) => {
  if (rupeesValue === 0) return "₹0";
  if (rupeesValue >= 1e7) return `₹${+(rupeesValue / 1e7).toFixed(2)}Cr`;
  if (rupeesValue >= 1e5) return `₹${+(rupeesValue / 1e5).toFixed(2)}L`;
  return `₹${+(rupeesValue / 1e3).toFixed(1)}k`;
};

/** "13 Nov 2026" in IST. */
export const day = (iso: string | null | undefined) => (iso ? dayFormat.format(new Date(iso)) : "–");

/** "1 Nov 2026, 00:02" in IST. */
export const dateTime = (iso: string | null | undefined) => (iso ? `${timeFormat.format(new Date(iso))} IST` : "–");

/** "2026-11" -> "November 2026". */
export const monthName = (label: string) => monthFormat.format(new Date(`${label}-01T00:00:00Z`));

const FILE_KINDS: Record<string, string> = {
  STORE_ORDERS: "Store orders",
  RAZORPAY_PAYMENTS: "Razorpay payments",
  CASHFREE_PAYMENTS: "Cashfree payments",
  REFUNDS: "Refunds",
  CHARGEBACKS: "Chargebacks",
  RAZORPAY_SETTLEMENTS: "Razorpay settlements",
  CASHFREE_SETTLEMENTS: "Cashfree settlements",
  COD_REMITTANCES: "COD remittances",
  BANK_STATEMENT: "Bank statement",
};
export const fileKindName = (kind: string | null) => (kind ? (FILE_KINDS[kind] ?? kind) : "Unrecognised");

const GATEWAYS: Record<string, string> = { RAZORPAY: "Razorpay", CASHFREE: "Cashfree" };
export const gatewayName = (gateway: string | null | undefined) => (gateway ? (GATEWAYS[gateway] ?? gateway) : "–");

/** "PROCESSED" -> "Processed", "partially_refunded" -> "Partially refunded". */
export const sentence = (value: string | null | undefined) =>
  value ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase().replaceAll("_", " ") : "–";
