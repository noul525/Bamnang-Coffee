import { supabaseConfig } from "./config";
import { getPhnomPenhDayBoundsIso } from "./format";
import { getSupabaseClient } from "./supabase";
import type {
  Customer,
  CustomerSummary,
  IntegrationHealth,
  LoyaltyEntry,
  MenuItem,
  Order,
  OrderStatus,
  OrderWithCustomer,
  SalesReport,
  ShopSettings,
} from "./types";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png"]);

export function validateImageUpload(file: File): string | null {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return "Only JPEG and PNG images are allowed.";
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return "Image file must be 5 MB or smaller.";
  }
  return null;
}

function fileExtensionForMime(mime: string): "jpg" | "png" {
  return mime === "image/png" ? "png" : "jpg";
}

export function getPublicMenuPhotoUrl(photoPath: string | null): string | null {
  if (!photoPath || !supabaseConfig.configured) return null;
  const supabase = getSupabaseClient();
  const { data } = supabase.storage.from("menu-photos").getPublicUrl(photoPath);
  return data.publicUrl;
}

export async function uploadMenuPhoto(file: File): Promise<string> {
  const validationError = validateImageUpload(file);
  if (validationError) {
    throw new Error(validationError);
  }
  const supabase = getSupabaseClient();
  const ext = fileExtensionForMime(file.type);
  const path = `items/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("menu-photos").upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) {
    throw new Error(`Photo upload failed: ${error.message}`);
  }
  return path;
}

export async function uploadKhqrPhoto(file: File): Promise<string> {
  const validationError = validateImageUpload(file);
  if (validationError) {
    throw new Error(validationError);
  }
  const supabase = getSupabaseClient();
  const ext = fileExtensionForMime(file.type);
  const path = `khqr/merchant-khqr-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from("shop-assets").upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) {
    throw new Error(`KHQR upload failed: ${error.message}`);
  }
  return path;
}

export async function fetchKhqrPreviewObjectUrl(path: string): Promise<string> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.storage.from("shop-assets").download(path);
  if (error || !data) {
    throw new Error(error?.message ?? "Could not load KHQR preview.");
  }
  return URL.createObjectURL(data);
}

export async function fetchShopSettings(): Promise<ShopSettings> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("shop_settings")
    .select("*")
    .eq("id", 1)
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to load shop settings.");
  }
  return data as ShopSettings;
}

export async function updateShopSettings(patch: {
  shop_name: string;
  pickup_instructions: string;
  khqr_photo_path: string | null;
}): Promise<ShopSettings> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("shop_settings")
    .update({
      shop_name: patch.shop_name.trim(),
      pickup_instructions: patch.pickup_instructions.trim(),
      khqr_photo_path: patch.khqr_photo_path,
    })
    .eq("id", 1)
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to save shop settings.");
  }
  return data as ShopSettings;
}

export async function fetchMenuItems(): Promise<MenuItem[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("menu_items")
    .select("*")
    .order("is_available", { ascending: false })
    .order("name", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as MenuItem[];
}

export async function saveMenuItem(input: {
  id?: string;
  name: string;
  description: string;
  price_cents: number;
  photo_path: string | null;
  is_available: boolean;
}): Promise<MenuItem> {
  const supabase = getSupabaseClient();
  const payload = {
    name: input.name.trim(),
    description: input.description.trim(),
    price_cents: input.price_cents,
    photo_path: input.photo_path,
    is_available: input.is_available,
  };

  if (input.id) {
    const { data, error } = await supabase
      .from("menu_items")
      .update(payload)
      .eq("id", input.id)
      .select("*")
      .single();
    if (error || !data) {
      throw new Error(error?.message ?? "Failed to update menu item.");
    }
    return data as MenuItem;
  }

  const { data, error } = await supabase
    .from("menu_items")
    .insert(payload)
    .select("*")
    .single();
  if (error || !data) {
    throw new Error(error?.message ?? "Failed to create menu item.");
  }
  return data as MenuItem;
}

export async function toggleMenuItemAvailability(
  id: string,
  nextAvailable: boolean,
): Promise<MenuItem> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("menu_items")
    .update({ is_available: nextAvailable })
    .eq("id", id)
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to update item availability.");
  }
  return data as MenuItem;
}

export async function fetchOrders(params: {
  status: "all" | OrderStatus;
  date: string;
  page: number;
  pageSize: number;
}): Promise<{ items: OrderWithCustomer[]; total: number }> {
  const supabase = getSupabaseClient();
  const from = params.page * params.pageSize;
  const to = from + params.pageSize - 1;

  let query = supabase
    .from("orders")
    .select(
      "*, customers(id, first_name, last_name, username, telegram_user_id, stamps)",
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .range(from, to);

  if (params.status !== "all") {
    query = query.eq("status", params.status);
  }

  if (params.date) {
    const { startIso, endIso } = getPhnomPenhDayBoundsIso(params.date);
    query = query.gte("created_at", startIso).lt("created_at", endIso);
  }

  const { data, count, error } = await query;
  if (error) {
    throw new Error(error.message);
  }

  return {
    items: (data ?? []) as OrderWithCustomer[],
    total: count ?? 0,
  };
}

export async function fetchRecentOrders(limit = 8): Promise<OrderWithCustomer[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("orders")
    .select("*, customers(id, first_name, last_name, username, telegram_user_id, stamps)")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as OrderWithCustomer[];
}

export async function fetchPendingOrdersCount(): Promise<number> {
  const supabase = getSupabaseClient();
  const { count, error } = await supabase
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");

  if (error) {
    throw new Error(error.message);
  }
  return count ?? 0;
}

export async function fetchOrderDetail(id: string): Promise<OrderWithCustomer | null> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("orders")
    .select("*, customers(id, first_name, last_name, username, telegram_user_id, stamps)")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    if (error.code === "22P02") {
      return null;
    }
    throw new Error(error.message);
  }
  return (data as OrderWithCustomer | null) ?? null;
}

export async function fetchCustomers(params: {
  search: string;
  page: number;
  pageSize: number;
}): Promise<{ items: CustomerSummary[]; total: number }> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("list_customers_summary", {
    p_search: params.search.trim(),
    p_limit: params.pageSize,
    p_offset: params.page * params.pageSize,
  });

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to load customers.");
  }

  const result = data as { total: number; items: CustomerSummary[] };
  return {
    total: result.total ?? 0,
    items: result.items ?? [],
  };
}

export async function fetchCustomerDetail(
  id: string,
  page: number,
  pageSize: number,
): Promise<{
  customer: Customer | null;
  orders: Order[];
  ordersTotal: number;
  loyaltyEntries: LoyaltyEntry[];
}> {
  const supabase = getSupabaseClient();
  const { data: customerData, error: customerErr } = await supabase
    .from("customers")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (customerErr) {
    if (customerErr.code === "22P02") {
      return { customer: null, orders: [], ordersTotal: 0, loyaltyEntries: [] };
    }
    throw new Error(customerErr.message);
  }

  if (!customerData) {
    return { customer: null, orders: [], ordersTotal: 0, loyaltyEntries: [] };
  }

  const from = page * pageSize;
  const to = from + pageSize - 1;

  const [ordersRes, loyaltyRes] = await Promise.all([
    supabase
      .from("orders")
      .select("*", { count: "exact" })
      .eq("customer_id", id)
      .order("created_at", { ascending: false })
      .range(from, to),
    supabase
      .from("loyalty_entries")
      .select("*")
      .eq("customer_id", id)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  if (ordersRes.error) {
    throw new Error(ordersRes.error.message);
  }
  if (loyaltyRes.error) {
    throw new Error(loyaltyRes.error.message);
  }

  return {
    customer: customerData as Customer,
    orders: (ordersRes.data ?? []) as Order[],
    ordersTotal: ordersRes.count ?? 0,
    loyaltyEntries: (loyaltyRes.data ?? []) as LoyaltyEntry[],
  };
}

export async function fetchSalesReport(
  startDate: string,
  period: "day" | "week",
): Promise<SalesReport> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("get_sales_report", {
    p_start_date: startDate,
    p_period: period,
  });

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to load sales report.");
  }
  return data as SalesReport;
}

export async function fetchIntegrationHealth(): Promise<IntegrationHealth> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("get_integration_health");

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to load integration status.");
  }
  return data as IntegrationHealth;
}

async function getAccessToken(): Promise<string> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) {
    throw new Error("Your session has expired. Please sign in again.");
  }
  return data.session.access_token;
}

export async function callAdminAction<T = Record<string, unknown>>(
  payload: Record<string, unknown>,
): Promise<T> {
  if (!supabaseConfig.configured) {
    throw new Error("Supabase is not configured.");
  }

  const token = await getAccessToken();
  const response = await fetch(`${supabaseConfig.url}/functions/v1/admin-actions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      apikey: supabaseConfig.anonKey,
    },
    body: JSON.stringify(payload),
  });

  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response
  }

  if (!response.ok) {
    const message =
      typeof data.error === "string"
        ? data.error
        : `Request failed with status ${response.status}.`;
    throw new Error(message);
  }

  return data as T;
}

export async function fetchOrderSlipObjectUrl(orderId: string): Promise<string> {
  if (!supabaseConfig.configured) {
    throw new Error("Supabase is not configured.");
  }

  const token = await getAccessToken();
  const response = await fetch(`${supabaseConfig.url}/functions/v1/admin-actions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      apikey: supabaseConfig.anonKey,
    },
    body: JSON.stringify({
      action: "get_slip",
      order_id: orderId,
    }),
  });

  if (!response.ok) {
    let message = `Unable to load payment slip (HTTP ${response.status}).`;
    try {
      const errData = (await response.json()) as { error?: string };
      if (errData.error) message = errData.error;
    } catch {
      // Ignore parse errors
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  return URL.createObjectURL(blob);
}
