export type Temperature = "hot" | "iced";
export type SugarPercent = 0 | 50 | 100;
export type Fulfillment = "pickup" | "delivery";
export type OrderStatus = "pending" | "preparing" | "done";
export type PaymentStatus =
  | "submitted"
  | "approved"
  | "replacement_requested"
  | "not_required";
export type NotificationKind =
  | "staff_order"
  | "staff_refresh"
  | "customer_ready"
  | "slip_replacement"
  | "owner_summary"
  | "checkout_exception";

export interface ShopSettingsRow {
  id: number;
  shop_name: string;
  pickup_instructions: string;
  khqr_photo_path: string | null;
  updated_at: string;
}

export interface MenuItemRow {
  id: string;
  name: string;
  description: string;
  price_cents: number;
  photo_path: string | null;
  is_available: boolean;
  created_at: string;
  updated_at: string;
}

export interface CustomerRow {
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

export interface OrderRow {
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

export interface NotificationJobRow {
  id: string;
  dedupe_key: string;
  kind: NotificationKind;
  payload: Record<string, unknown>;
  state: "pending" | "sending" | "sent" | "failed";
  attempts: number;
  next_attempt_at: string;
  lease_until: string | null;
  telegram_message_id: number | null;
  last_error: string | null;
  created_at: string;
  sent_at: string | null;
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

export interface UnresolvedCheckoutEvidence {
  checkoutToken: string;
  itemName: string;
  totalCents: number;
  slipFileId: string;
  recordedAt: string;
}

export interface OrderSelectionDraft {
  checkoutToken: string;
  menuItemId: string;
  itemName: string;
  quotedUnitPriceCents: number;
  photoPath: string | null;
  temperature: Temperature;
  sugarPercent: SugarPercent;
  quantity: number;
  useReward: boolean;
  page: number;
}

export type NavMessageKind = "text" | "photo";

export type BotDraft =
  | {
      step: "home";
      navKind?: NavMessageKind;
      unresolvedEvidence?: UnresolvedCheckoutEvidence;
    }
  | {
      step: "browse";
      navKind?: NavMessageKind;
      page: number;
      unresolvedEvidence?: UnresolvedCheckoutEvidence;
    }
  | {
      step: "customize";
      navKind?: NavMessageKind;
      selection: OrderSelectionDraft;
      unresolvedEvidence?: UnresolvedCheckoutEvidence;
    }
  | {
      step: "fulfillment";
      navKind?: NavMessageKind;
      selection: OrderSelectionDraft;
      unresolvedEvidence?: UnresolvedCheckoutEvidence;
    }
  | {
      step: "awaiting_location";
      navKind?: NavMessageKind;
      selection: OrderSelectionDraft;
      unresolvedEvidence?: UnresolvedCheckoutEvidence;
    }
  | {
      step: "confirm_location";
      navKind?: NavMessageKind;
      selection: OrderSelectionDraft;
      latitude: number;
      longitude: number;
      unresolvedEvidence?: UnresolvedCheckoutEvidence;
    }
  | {
      step: "review";
      navKind?: NavMessageKind;
      selection: OrderSelectionDraft;
      fulfillment: Fulfillment;
      latitude: number | null;
      longitude: number | null;
      unresolvedEvidence?: UnresolvedCheckoutEvidence;
    }
  | {
      step: "awaiting_slip";
      navKind?: NavMessageKind;
      selection: OrderSelectionDraft;
      fulfillment: Fulfillment;
      latitude: number | null;
      longitude: number | null;
      unresolvedEvidence?: UnresolvedCheckoutEvidence;
    }
  | {
      step: "confirm_slip";
      navKind?: NavMessageKind;
      selection: OrderSelectionDraft;
      fulfillment: Fulfillment;
      latitude: number | null;
      longitude: number | null;
      slipFileId: string;
      unresolvedEvidence?: UnresolvedCheckoutEvidence;
    }
  | {
      step: "awaiting_replacement_slip";
      navKind?: NavMessageKind;
      replacementOrderId: string;
      replacementOrderNumber: number;
      replacementTotalCents: number;
      unresolvedEvidence?: UnresolvedCheckoutEvidence;
    };

export type BotStep = BotDraft["step"];

export interface BotSessionRow {
  customer_id: string;
  step: BotStep;
  draft: BotDraft;
  revision: number;
  navigation_message_id: number | null;
  updated_at: string;
}
