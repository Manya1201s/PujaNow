export type UserRole = 'customer' | 'pandit' | 'admin';

export interface Profile {
  id: string;
  email: string;
  role: UserRole;
  full_name: string | null;
  phone: string | null;
  avatar_url: string | null;
  location: string | null;
  bio: string | null;
  /** Devotee's chosen city (marketplace migration). */
  city_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
  sort_order: number;
  /** Hidden categories stay in the database but aren't listed (marketplace migration). */
  is_active?: boolean;
}

/** public.cities */
export interface City {
  id: string;
  name: string;
  slug: string;
  state: string | null;
  latitude: number | null;
  longitude: number | null;
  is_popular: boolean;
  is_active: boolean;
  sort_order: number;
}

export type PackageTier = 'basic' | 'standard' | 'premium';

/** public.puja_packages */
export interface PujaPackage {
  id: string;
  puja_id: string;
  tier: PackageTier;
  name: string;
  description: string | null;
  dakshina: number;
  samagri_charge: number;
  inclusions: string[];
  exclusions: string[];
  is_active: boolean;
  sort_order: number;
}

/** public.pricing_settings (single row) */
export interface PricingSettings {
  platform_fee_flat: number;
  platform_fee_percent: number;
  tax_percent: number;
  advance_percent: number;
  online_payments_enabled: boolean;
  allow_pay_later: boolean;
}

export type CancellationStage = 'before_assignment' | 'after_assignment' | 'pandit_travelling' | 'after_arrival' | 'after_puja_start';

/** public.cancellation_rules */
export interface CancellationRule {
  stage: CancellationStage;
  label: string;
  refund_percent: number;
  description: string | null;
  sort_order: number;
}

export type PaymentPlan = 'full' | 'advance' | 'pay_later';

/** Result of public.pujanow_quote(), the server's price breakdown. */
export interface PriceQuote {
  dakshina: number;
  samagri: number;
  platform_fee: number;
  tax: number;
  discount: number;
  total: number;
  due_now: number;
  advance_percent: number;
}

/** public.payments (written only by the server). */
export interface Payment {
  id: string;
  booking_id: string;
  purpose: 'full' | 'advance' | 'balance';
  amount: number;
  currency: string;
  status: 'created' | 'paid' | 'failed';
  razorpay_order_id: string;
  razorpay_payment_id: string | null;
  failure_reason: string | null;
  created_at: string;
}

export interface Puja {
  id: string;
  name: string;
  slug: string;
  description: string;
  short_description: string | null;
  category_id: string | null;
  image_url: string | null;
  starting_price: number;
  duration_mins: number;
  popularity: number;
  benefits: string[] | null;
  samagri_items: string[] | null;
  is_featured: boolean;
  is_active: boolean;
  category?: Category | null;
  // Puja guide (guides migration). Empty until the migration is applied or an admin writes them.
  significance?: string | null;
  ritual_steps?: RitualStep[];
  faqs?: FaqItem[];
  occasions?: string[];
}

export interface RitualStep { title: string; description: string }
export interface FaqItem { question: string; answer: string }

/** public.puja_samagri_products: a checklist line linked to a store product. */
export interface PujaSamagriLink {
  id: string;
  puja_id: string;
  product_id: string;
  item_label: string;
  quantity: number;
  sort_order: number;
  product?: SamagriProduct | null;
}

export interface Pandit {
  id: string;
  profile_id: string | null;
  display_name: string;
  photo_url: string | null;
  experience_years: number;
  languages: string[];
  specializations: string[];
  location: string;
  service_radius_km: number;
  rating: number;
  total_reviews: number;
  total_bookings: number;
  base_price: number;
  verification_status: VerificationStatus;
  is_available: boolean;
  bio: string | null;
  // Phase 2 (pandit management). Written only by admins / the pn_pandits_guard trigger.
  rejection_reason?: string | null;
  reviewed_at?: string | null;
  submitted_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export type VerificationStatus = 'pending' | 'verified' | 'rejected';

/** A puja the pandit offers (public.puja_pandits) with the puja's catalogue details. */
export interface PanditService {
  id: string;
  puja_id: string;
  pandit_id: string;
  custom_price: number | null;
  puja?: Pick<Puja, 'id' | 'name' | 'slug' | 'starting_price' | 'duration_mins' | 'is_active'> | null;
}

/** public.pandit_weekly_availability. weekday: 0 = Sunday … 6 = Saturday. Times are 'HH:MM:SS'. */
export interface WeeklySlot {
  id: string;
  pandit_id: string;
  weekday: number;
  start_time: string;
  end_time: string;
}

/** public.pandit_blocked_dates. blocked_date is 'YYYY-MM-DD'. */
export interface BlockedDate {
  id: string;
  pandit_id: string;
  blocked_date: string;
  note: string | null;
}

/** public.pandit_verification_events (admins only). */
export interface VerificationEvent {
  id: string;
  pandit_id: string;
  from_status: string | null;
  to_status: VerificationStatus;
  reason: string | null;
  actor_id: string | null;
  created_at: string;
  actor?: { full_name: string | null; email: string } | null;
}

export interface PujaPandit {
  id: string;
  puja_id: string;
  pandit_id: string;
  custom_price: number | null;
  pandit?: Pandit;
  puja?: Puja;
}

export type BookingStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'rejected';
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded';

export interface Booking {
  id: string;
  customer_id: string;
  pandit_id: string | null;
  puja_id: string | null;
  puja_name: string;
  pandit_name: string | null;
  scheduled_date: string;
  scheduled_time: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  address: string;
  city: string;
  pincode: string | null;
  instructions: string | null;
  amount: number;
  status: BookingStatus;
  payment_status: PaymentStatus;
  payment_method: string | null;
  booking_ref: string;
  /** Why the pandit declined (booking-requests migration). */
  rejection_reason?: string | null;
  /** When the pandit accepted or declined (set by the server). */
  responded_at?: string | null;
  // Marketplace migration. Amounts are calculated by the database, never the browser.
  city_id?: string | null;
  package_id?: string | null;
  package_tier?: PackageTier | null;
  language?: string | null;
  ritual_preference?: string | null;
  gotra?: string | null;
  muhurat_preference?: string | null;
  samagri_option?: 'included' | 'separate' | 'own' | null;
  dakshina_amount?: number | null;
  samagri_amount?: number | null;
  platform_fee?: number | null;
  tax_amount?: number | null;
  discount_amount?: number;
  payment_plan?: PaymentPlan | null;
  advance_amount?: number | null;
  amount_paid?: number;
  cancellation_reason?: string | null;
  cancelled_at?: string | null;
  refund_percent?: number | null;
  refund_amount?: number | null;
  refund_status?: 'not_applicable' | 'pending_review' | 'initiated' | 'completed' | 'rejected' | null;
  refund_reference?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Review {
  id: string;
  booking_id: string;
  customer_id: string;
  pandit_id: string;
  rating: number;
  comment: string | null;
  is_published: boolean;
  created_at: string;
}

export type NotificationType =
  | 'booking_request' | 'booking_accepted' | 'booking_rejected'
  | 'booking_confirmed' | 'booking_cancelled' | 'payment_status'
  | 'reminder' | 'message' | 'admin_announcement'
  /** Samagri order placed / status changed (20261202140000_notifications.sql). */
  | 'order_update';

export interface Notification {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

export interface SamagriCategory {
  id: string;
  name: string;
  slug: string;
  sort_order: number;
}

export interface SamagriProduct {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  category_id: string | null;
  image_url: string | null;
  price: number;
  unit: string;
  stock: number;
  is_active: boolean;
  category?: SamagriCategory | null;
}

export interface SamagriOrderItem {
  id: string;
  order_id: string;
  product_id: string | null;
  product_name: string;
  product_image: string | null;
  unit_price: number;
  quantity: number;
  subtotal: number;
}

export interface SamagriOrder {
  id: string;
  customer_id: string;
  order_ref: string;
  total: number;
  status: 'pending' | 'paid' | 'shipped' | 'delivered' | 'cancelled';
  payment_method: string | null;
  address: string;
  city: string;
  pincode: string | null;
  created_at: string;
  /** True when the order's stock was reserved by pujanow_create_samagri_order (set by the database). */
  stock_reserved?: boolean;
  items?: SamagriOrderItem[];
}
