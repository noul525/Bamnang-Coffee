import type { CustomerRow, OrderRow, SalesReport } from "./types.ts";

export const BUSINESS_TIMEZONE = "Asia/Phnom_Penh";

export function formatUsd(cents: number): string {
  const safe = Number.isFinite(cents) ? cents : 0;
  return `$${(safe / 100).toFixed(2)}`;
}

export function formatTemperature(temp: "hot" | "iced"): string {
  return temp === "hot" ? "Hot" : "Iced";
}

export function formatFulfillment(fulfillment: "pickup" | "delivery"): string {
  return fulfillment === "pickup" ? "Pickup" : "Delivery";
}

export function formatCustomerDisplayName(customer: Pick<CustomerRow, "first_name" | "last_name" | "username">): string {
  const name = [customer.first_name, customer.last_name].filter(Boolean).join(" ").trim();
  if (customer.username) {
    return `${name} (@${customer.username})`;
  }
  return name;
}

export function isValidCoordinates(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function buildMapsLink(lat: number, lng: number): string {
  if (!isValidCoordinates(lat, lng)) {
    throw new Error("Invalid coordinates");
  }
  return `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

export function todayPhnomPenh(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(now);
}

export function formatPhnomPenhTime(iso: string): string {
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

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const day = String(dt.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatPaymentStatusLabel(status: OrderRow["payment_status"]): string {
  switch (status) {
    case "submitted":
      return "Slip submitted (verify payment record)";
    case "approved":
      return "Payment approved";
    case "replacement_requested":
      return "Replacement slip requested";
    case "not_required":
      return "Free reward (no payment required)";
  }
}

export function formatOrderStatusLabel(status: OrderRow["status"]): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "preparing":
      return "Preparing";
    case "done":
      return "Done";
  }
}

export function formatStaffOrderText(
  order: OrderRow,
  customer: Pick<CustomerRow, "first_name" | "last_name" | "username" | "telegram_user_id">,
  shopName: string,
): string {
  const lines: string[] = [
    `${shopName} — Order #${order.order_number}`,
    `Status: ${formatOrderStatusLabel(order.status)}`,
    `Payment: ${formatPaymentStatusLabel(order.payment_status)}`,
    "",
    `Customer: ${formatCustomerDisplayName(customer)}`,
    `Drink: ${order.item_name}`,
    `Options: ${formatTemperature(order.temperature)}, Sugar ${order.sugar_percent}%, Qty ${order.quantity}`,
    `Unit Price: ${formatUsd(order.unit_price_cents)}`,
  ];

  if (order.redeemed_cups > 0) {
    lines.push(`Reward: 1 free cup redeemed (-10 stamps)`);
  }

  lines.push(`Total Due: ${formatUsd(order.total_cents)}`);
  lines.push(`Fulfillment: ${formatFulfillment(order.fulfillment)}`);

  if (order.fulfillment === "delivery" && order.latitude !== null && order.longitude !== null) {
    lines.push(`Map: ${buildMapsLink(order.latitude, order.longitude)}`);
  }

  if (order.payment_status === "replacement_requested" && order.replacement_reason) {
    lines.push(`Replacement note: ${order.replacement_reason}`);
  }

  lines.push(`Placed: ${formatPhnomPenhTime(order.created_at)} (Phnom Penh)`);

  if (order.status === "pending" && order.payment_status === "submitted") {
    lines.push("");
    lines.push("Tapping Approve confirms you checked the merchant payment record.");
  }

  return lines.join("\n");
}

export function formatOwnerSummaryMessages(
  report: SalesReport,
  shopName: string,
  previewLabel?: string,
): string[] {
  const headerLines: string[] = [];
  if (previewLabel) {
    headerLines.push(previewLabel);
  }
  headerLines.push(`${shopName} — Daily Sales Summary`);
  headerLines.push(`Business Date: ${report.start_date} (Asia/Phnom_Penh)`);
  headerLines.push("");
  headerLines.push(`Completed Orders: ${report.completed_orders}`);
  headerLines.push(`Total Cups: ${report.total_cups} (${report.redeemed_cups} redeemed)`);
  headerLines.push(`Net Revenue: ${formatUsd(report.revenue_cents)}`);
  if (report.top_drink) {
    headerLines.push(`Top Drink: ${report.top_drink.name} (${report.top_drink.cups} cups)`);
  } else {
    headerLines.push("Top Drink: None (no completed orders)");
  }

  if (report.items.length === 0) {
    headerLines.push("");
    headerLines.push("No completed orders recorded for this business day.");
    return [headerLines.join("\n")];
  }

  headerLines.push("");
  headerLines.push("Per-Drink Breakdown:");

  const itemLines = report.items.map((item) => {
    const freeNote = item.redeemed_cups > 0 ? `, ${item.redeemed_cups} free` : "";
    return `- ${item.name}: ${item.cups} cups${freeNote} — ${formatUsd(item.revenue_cents)}`;
  });

  const maxLen = 3800;
  const messages: string[] = [];
  let current = headerLines.join("\n");

  for (const line of itemLines) {
    if (current.length + line.length + 1 > maxLen) {
      messages.push(current);
      current = `${shopName} — Sales Breakdown (${report.start_date}, cont.):\n${line}`;
    } else {
      current = `${current}\n${line}`;
    }
  }

  messages.push(current);
  return messages;
}
