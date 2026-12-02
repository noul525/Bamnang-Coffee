import type { Customer, Fulfillment, OrderStatus, PaymentStatus, Temperature } from "./types";

export const BUSINESS_TIMEZONE = "Asia/Phnom_Penh";

export function formatUsd(cents: number): string {
  const safe = Number.isFinite(cents) ? cents : 0;
  return `$${(safe / 100).toFixed(2)}`;
}

export function parseUsdToCents(raw: string): number | null {
  const trimmed = raw.trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const [dollarsPart, centsPart = ""] = trimmed.split(".");
  const dollars = Number(dollarsPart);
  const cents = Number(centsPart.padEnd(2, "0"));
  const total = dollars * 100 + cents;
  if (!Number.isSafeInteger(total) || total <= 0 || total > 100_000) {
    return null;
  }
  return total;
}

export function todayPhnomPenh(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const day = String(dt.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getPhnomPenhDayBoundsIso(dateStr: string): {
  startIso: string;
  endIso: string;
} {
  // Asia/Phnom_Penh is fixed UTC+07:00 with no daylight saving transitions
  const nextDay = shiftIsoDate(dateStr, 1);
  return {
    startIso: `${dateStr}T00:00:00+07:00`,
    endIso: `${nextDay}T00:00:00+07:00`,
  };
}

export function formatPhnomPenhDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: BUSINESS_TIMEZONE,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export function formatPhnomPenhTime(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: BUSINESS_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export function formatPhnomPenhDate(dateStr: string | null): string {
  if (!dateStr) return "—";
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "2-digit",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatCustomerName(
  customer: Pick<Customer, "first_name" | "last_name" | "username"> | null | undefined,
): string {
  if (!customer) return "Unknown customer";
  const full = [customer.first_name, customer.last_name].filter(Boolean).join(" ").trim();
  return full || "Customer";
}

export function formatOrderStatus(status: OrderStatus): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "preparing":
      return "Preparing";
    case "done":
      return "Done";
  }
}

export function formatPaymentStatus(status: PaymentStatus): string {
  switch (status) {
    case "submitted":
      return "Slip submitted";
    case "approved":
      return "Approved";
    case "replacement_requested":
      return "Replacement requested";
    case "not_required":
      return "Free reward";
  }
}

export function formatTemperature(temp: Temperature): string {
  return temp === "hot" ? "Hot" : "Iced";
}

export function formatFulfillment(fulfillment: Fulfillment): string {
  return fulfillment === "pickup" ? "Pickup" : "Delivery";
}

export function buildSafeMapsUrl(lat: number | null, lng: number | null): string | null {
  if (
    typeof lat !== "number" ||
    typeof lng !== "number" ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  return `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}
