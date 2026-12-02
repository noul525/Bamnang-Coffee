export type Temperature = "hot" | "iced";
export type SugarPercent = 0 | 50 | 100;
export type Fulfillment = "pickup" | "delivery";
export type OrderStatus = "pending" | "preparing" | "done";
export type PaymentStatus =
  | "submitted"
  | "approved"
  | "replacement_requested"
  | "not_required";

export interface ShopSettings {
  id: number;
  shop_name: string;
  pickup_instructions: string;
  khqr_photo_path: string | null;
  updated_at: string;
}

export interface MenuItem {
  id: string;
  name: string;
  description: string;
  price_cents: number;
  photo_path: string | null;
  is_available: boolean;
  created_at: string;
  updated_at: string;
}

export interface Customer {
  id: string;
  telegram_user_id: number;
  private_chat_id: number;
  first_name: string;
  last_name: string | null;
  username: string | null;
  stamps: number;
  created_at: string;
  updated_at: string;
}

export interface CustomerSummary {
  id: string;
  telegram_user_id: number;
  first_name: string;
  last_name: string | null;
  username: string | null;
  stamps: number;
  created_at: string;
  completed_orders: number;
  last_order_at: string | null;
}

export interface Order {
  id: string;
  order_number: number;
  checkout_token: string;
  customer_id: string;
  menu_item_id: string;
  item_name: string;
  unit_price_cents: number;
  temperature: Temperature;
  sugar_percent: SugarPercent;
  quantity: number;
  redeemed_cups: number;
  total_cents: number;
  fulfillment: Fulfillment;
  latitude: number | null;
  longitude: number | null;
  status: OrderStatus;
  payment_status: PaymentStatus;
  slip_file_id: string | null;
  replacement_reason: string | null;
  created_at: string;
  preparing_at: string | null;
  completed_at: string | null;
  updated_at: string;
}

export interface OrderWithCustomer extends Order {
  customers: Pick<
    Customer,
    "id" | "first_name" | "last_name" | "username" | "telegram_user_id" | "stamps"
  > | null;
}

export interface LoyaltyEntry {
  id: string;
  customer_id: string;
  order_id: string;
  kind: "redeem" | "earn";
  delta: number;
  created_at: string;
}

export interface SalesReportItem {
  menu_item_id: string;
  name: string;
  cups: number;
  redeemed_cups: number;
  paid_cups: number;
  revenue_cents: number;
  orders_count: number;
}

export interface SalesReport {
  period: "day" | "week";
  timezone: string;
  start_date: string;
  end_date_inclusive: string;
  period_start_at: string;
  period_end_at: string;
  completed_orders: number;
  total_cups: number;
  redeemed_cups: number;
  revenue_cents: number;
  top_drink: {
    menu_item_id: string;
    name: string;
    cups: number;
    revenue_cents: number;
  } | null;
  items: SalesReportItem[];
}

export interface IntegrationHealth {
  latest_owner_summary_at: string | null;
  latest_owner_summary_date: string | null;
  failed_notification_count: number;
  pending_notification_count: number;
  checkout_exception_count: number;
}
