// Database row shapes (snake_case) matching the Supabase schema.
// These mirror supabase/migrations/001_schema.sql.

import type { Tone } from "./types";

export type ProductStatus = "active" | "draft" | "archived";
export type OrderStatus =
  | "pending"
  | "paid"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled";
export type UserRole = "customer" | "admin";

export interface DBCategory {
  id: string;
  slug: string;
  name: string;
  tone: Tone | null;
  icon: string | null;
  blurb: string | null;
  sort_order: number;
  created_at: string;
}

export interface DBProductSize {
  id: string;
  product_id: string;
  label: string;
  /** IDR, per size. The authoritative price for a line item. */
  price: number;
  stock: number;
  /** Packed shipping weight of one unit, grams (023). */
  weight_grams: number;
  sku: string | null;
}

export interface DBProductImage {
  id: string;
  product_id: string;
  url: string;
  alt: string | null;
  sort_order: number;
  created_at: string;
}

export interface DBProduct {
  id: string;
  slug: string;
  name: string;
  subtitle: string | null;
  category_id: string;
  /** Derived "from" price — see the note on `Product.price` in lib/types.ts. */
  price: number;
  rating: number;
  reviews_count: number;
  tone: Tone | null;
  best_seller: boolean;
  short: string | null;
  benefits: string[];
  features: string[];
  mascot: string | null;
  ingredients: string | null;
  howto: string | null;
  status: ProductStatus;
  created_at: string;
  // joined
  category?: DBCategory;
  sizes?: DBProductSize[];
  images?: DBProductImage[];
}

export interface DBAddress {
  id: string;
  user_id: string;
  label: string;
  full_name: string;
  phone: string;
  street: string;
  city: string;
  province: string;
  postal_code: string;
  is_default: boolean;
  created_at: string;
}

export interface DBCartItem {
  id: string;
  user_id: string;
  product_id: string;
  size_id: string;
  qty: number;
  updated_at: string;
  // joined
  product?: DBProduct;
  size?: DBProductSize;
}

export interface DBOrderItem {
  id: string;
  order_id: string;
  product_id: string;
  product_name: string;
  size_label: string;
  qty: number;
  unit_price: number;
}

export interface DBOrder {
  id: string;
  /** null once the customer's account is deleted. */
  user_id: string | null;
  status: OrderStatus;
  subtotal: number;
  shipping_fee: number;
  total: number;
  shipping_address: {
    full_name: string;
    phone: string;
    street: string;
    city: string;
    province: string;
    postal_code: string;
    /** Biteship area; absent on orders placed before Biteship. */
    area_name?: string;
    area_id?: string;
    /** Pinned map location; present when the customer chose an instant courier. */
    latitude?: number;
    longitude?: number;
  };
  payment_method: string | null;
  payment_ref: string | null;
  notes: string | null;
  courier_code: string | null;
  courier_service: string | null;
  shipping_etd: string | null;
  shipping_weight_grams: number | null;
  tracking_number: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  payment_token: string | null;
  payment_url: string | null;
  payment_expires_at: string | null;
  paid_email_sent_at: string | null;
  shipped_email_sent_at: string | null;
  biteship_order_id: string | null;
  biteship_status: string | null;
  biteship_synced_at: string | null;
  created_at: string;
  updated_at: string;
  // joined
  items?: DBOrderItem[];
}

export interface DBReview {
  id: string;
  author_name: string;
  pet_name: string | null;
  rating: number;
  body: string;
  photo_url: string | null;
  product_id: string | null;
  tone: Tone | null;
  featured: boolean;
  published: boolean;
  sort_order: number;
  created_at: string;
  // joined
  product?: Pick<DBProduct, "slug" | "name"> | null;
}
