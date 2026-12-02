import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  getTelegramOwnerChatId,
  getTelegramStaffChatId,
  sanitizeError,
} from "./env.ts";
import {
  buildMapsLink,
  formatFulfillment,
  formatOwnerSummaryMessages,
  formatStaffOrderText,
  formatTemperature,
  formatUsd,
} from "./format.ts";
import {
  editMessageCaption,
  editMessageText,
  sendMessage,
  sendPhotoByRef,
  TelegramApiError,
  type InlineKeyboardMarkup,
} from "./telegram.ts";
import type {
  CustomerRow,
  NotificationJobRow,
  OrderRow,
  SalesReport,
  ShopSettingsRow,
} from "./types.ts";

export function buildStaffOrderKeyboard(order: OrderRow): InlineKeyboardMarkup {
  if (order.status === "done" || order.payment_status === "replacement_requested") {
    return { inline_keyboard: [] };
  }

  if (order.status === "preparing") {
    return {
      inline_keyboard: [[{ text: "Mark as Done", callback_data: `st:dn:${order.id}` }]],
    };
  }

  if (order.payment_status === "submitted") {
    return {
      inline_keyboard: [
        [{ text: "Approve & Mark as Done", callback_data: `st:ad:${order.id}` }],
        [{ text: "Approve & Prepare", callback_data: `st:ap:${order.id}` }],
      ],
    };
  }

  return {
    inline_keyboard: [
      [{ text: "Mark as Done", callback_data: `st:dn:${order.id}` }],
      [{ text: "Start Preparing", callback_data: `st:pr:${order.id}` }],
    ],
  };
}

async function loadShopSettings(supabase: SupabaseClient): Promise<ShopSettingsRow> {
  const { data } = await supabase
    .from("shop_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  return (
    (data as ShopSettingsRow | null) ?? {
      id: 1,
      shop_name: "Bamnang Coffee",
      pickup_instructions: "",
      khqr_photo_path: null,
      updated_at: new Date().toISOString(),
    }
  );
}

async function loadOrderAndCustomer(
  supabase: SupabaseClient,
  orderId: string,
): Promise<{ order: OrderRow; customer: CustomerRow }> {
  const { data: orderData, error: orderErr } = await supabase
    .from("orders")
    .select("*")
    .eq("id", orderId)
    .single();

  if (orderErr || !orderData) {
    throw new Error("Order record not found for notification job.");
  }

  const order = orderData as OrderRow;

  const { data: customerData, error: customerErr } = await supabase
    .from("customers")
    .select("*")
    .eq("id", order.customer_id)
    .single();

  if (customerErr || !customerData) {
    throw new Error("Customer record not found for notification job.");
  }

  return { order, customer: customerData as CustomerRow };
}

async function deliverJob(
  supabase: SupabaseClient,
  job: NotificationJobRow,
): Promise<number | null> {
  const settings = await loadShopSettings(supabase);

  switch (job.kind) {
    case "staff_order": {
      const orderId = String(job.payload.order_id ?? "");
      const { order, customer } = await loadOrderAndCustomer(supabase, orderId);
      const staffChatId = getTelegramStaffChatId();
      const text = formatStaffOrderText(order, customer, settings.shop_name);
      const keyboard = buildStaffOrderKeyboard(order);

      if (order.slip_file_id) {
        const sent = await sendPhotoByRef(staffChatId, order.slip_file_id, text, keyboard);
        return sent.message_id;
      }

      const sent = await sendMessage(staffChatId, text, keyboard);
      return sent.message_id;
    }

    case "staff_refresh": {
      const orderId = String(job.payload.order_id ?? "");
      const replacementSubmitted = Boolean(job.payload.replacement_submitted);
      const { order, customer } = await loadOrderAndCustomer(supabase, orderId);
      const staffChatId = getTelegramStaffChatId();

      const { data: latestStaffJobs } = await supabase
        .from("notification_jobs")
        .select("telegram_message_id, dedupe_key, sent_at")
        .or(`dedupe_key.eq.staff_order:${order.id},dedupe_key.like.staff_refresh:${order.id}:repl_sub:%`)
        .eq("state", "sent")
        .not("telegram_message_id", "is", null)
        .order("sent_at", { ascending: false })
        .limit(1);

      const latestStaffJob = latestStaffJobs?.[0] ?? null;
      const text = formatStaffOrderText(order, customer, settings.shop_name);
      const keyboard = buildStaffOrderKeyboard(order);

      // When a customer uploads a replacement slip, send the new slip photo to the staff group
      // so staff can inspect the actual replacement image before approving.
      if (replacementSubmitted && order.slip_file_id) {
        const replCaption = [
          `Replacement Slip Submitted — Order #${order.order_number}`,
          `Original Charge: ${formatUsd(order.total_cents)}`,
          "",
          text,
        ].join("\n");
        const sent = await sendPhotoByRef(staffChatId, order.slip_file_id, replCaption, keyboard);

        // Also clear buttons on the previous group message if it exists
        if (latestStaffJob?.telegram_message_id) {
          const updatedNote = `${text}\n\n(Replacement slip submitted — see latest message below.)`;
          try {
            if (order.total_cents > 0) {
              await editMessageCaption(staffChatId, Number(latestStaffJob.telegram_message_id), updatedNote, {
                inline_keyboard: [],
              });
            } else {
              await editMessageText(staffChatId, Number(latestStaffJob.telegram_message_id), updatedNote, {
                inline_keyboard: [],
              });
            }
          } catch {
            // Previous message edit is best-effort once replacement message is posted
          }
        }
        return sent.message_id;
      }

      if (!latestStaffJob?.telegram_message_id) {
        // Original staff_order message has not been sent yet; retry shortly
        throw new Error("Original staff group order message has not been sent yet.");
      }

      const messageId = Number(latestStaffJob.telegram_message_id);
      if (order.total_cents > 0) {
        await editMessageCaption(staffChatId, messageId, text, keyboard);
      } else {
        await editMessageText(staffChatId, messageId, text, keyboard);
      }
      return messageId;
    }

    case "customer_ready": {
      const orderId = String(job.payload.order_id ?? "");
      const earnedStamps = Number(job.payload.earned_stamps ?? 0);
      const { order, customer } = await loadOrderAndCustomer(supabase, orderId);

      const statusPhrase =
        order.fulfillment === "pickup"
          ? "is ready for pickup!"
          : "has been prepared for delivery!";

      const lines: string[] = [
        `${settings.shop_name} — Order #${order.order_number}`,
        `Your order (${order.quantity}x ${order.item_name}, ${formatTemperature(order.temperature)}, Sugar ${order.sugar_percent}%) ${statusPhrase}`,
      ];

      if (order.fulfillment === "pickup" && settings.pickup_instructions.trim()) {
        lines.push("");
        lines.push(`Pickup instructions: ${settings.pickup_instructions.trim()}`);
      }

      lines.push("");
      if (earnedStamps > 0) {
        lines.push(`Stamps earned: +${earnedStamps} (Current balance: ${customer.stamps})`);
      } else {
        lines.push(`Current stamp balance: ${customer.stamps}`);
      }

      const sent = await sendMessage(customer.private_chat_id, lines.join("\n"));
      return sent.message_id;
    }

    case "slip_replacement": {
      const orderId = String(job.payload.order_id ?? "");
      const reason = String(job.payload.reason ?? "Please upload a clearer payment slip.");
      const { order, customer } = await loadOrderAndCustomer(supabase, orderId);

      const lines = [
        `${settings.shop_name} — Payment Slip Update Needed`,
        `Order #${order.order_number} (${formatUsd(order.total_cents)})`,
        "",
        `Staff note: ${reason}`,
        "",
        "Tap the button below to upload a replacement payment slip photo for this same order. Your order number and total remain unchanged.",
      ];

      const sent = await sendMessage(customer.private_chat_id, lines.join("\n"), {
        inline_keyboard: [
          [{ text: "Upload Replacement Slip", callback_data: `rp:${order.id}` }],
        ],
      });
      return sent.message_id;
    }

    case "checkout_exception": {
      const staffChatId = getTelegramStaffChatId();
      const reason = String(job.payload.reason ?? "checkout_mismatch");
      const customerName = String(job.payload.customer_name ?? "Customer");
      const username = job.payload.customer_username
        ? ` (@${String(job.payload.customer_username)})`
        : "";
      const itemName = String(job.payload.item_name ?? "Menu item");
      const expectedCents = Number(job.payload.expected_unit_price_cents ?? 0);
      const currentCents = Number(job.payload.current_unit_price_cents ?? 0);
      const qty = Number(job.payload.quantity ?? 1);
      const useReward = Boolean(job.payload.use_reward);
      const fulfillment = (job.payload.fulfillment === "delivery" ? "delivery" : "pickup") as
        | "pickup"
        | "delivery";
      const slipFileId = String(job.payload.slip_file_id ?? "");
      const checkoutToken = String(job.payload.checkout_token ?? "");

      const lines: string[] = [
        `${settings.shop_name} — Checkout Reconciliation Needed`,
        `Reason: ${reason}`,
        `Reference: ${checkoutToken.slice(0, 8)}`,
        "",
        `Customer: ${customerName}${username}`,
        `Drink: ${itemName} (Qty ${qty}${useReward ? ", reward requested" : ""})`,
        `Quoted unit price: ${formatUsd(expectedCents)} | Current catalog price: ${formatUsd(currentCents)}`,
        `Fulfillment: ${formatFulfillment(fulfillment)}`,
      ];

      const lat = job.payload.latitude;
      const lng = job.payload.longitude;
      if (fulfillment === "delivery" && typeof lat === "number" && typeof lng === "number") {
        lines.push(`Map: ${buildMapsLink(lat, lng)}`);
      }

      lines.push("");
      lines.push("The customer already submitted this payment slip. Contact the customer to reconcile without asking them to pay again.");

      if (slipFileId) {
        const sent = await sendPhotoByRef(staffChatId, slipFileId, lines.join("\n"));
        return sent.message_id;
      }

      const sent = await sendMessage(staffChatId, lines.join("\n"));
      return sent.message_id;
    }

    case "owner_summary": {
      const dateStr = String(job.payload.date ?? "");
      const ownerChatId = getTelegramOwnerChatId();

      const { data: reportData, error: reportErr } = await supabase.rpc("get_sales_report", {
        p_start_date: dateStr,
        p_period: "day",
      });

      if (reportErr || !reportData) {
        throw new Error(`Failed to build daily sales report: ${reportErr?.message ?? "no data"}`);
      }

      const messages = formatOwnerSummaryMessages(reportData as SalesReport, settings.shop_name);
      let firstMessageId: number | null = null;
      for (const msg of messages) {
        const sent = await sendMessage(ownerChatId, msg);
        if (firstMessageId === null) {
          firstMessageId = sent.message_id;
        }
      }
      return firstMessageId;
    }
  }
}

export interface DrainSummary {
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
}

export async function drainNotificationJobs(
  supabase: SupabaseClient,
  options?: { limit?: number; jobIds?: string[] },
): Promise<DrainSummary> {
  const limit = options?.limit ?? 20;
  const jobIds = options?.jobIds && options.jobIds.length > 0 ? options.jobIds : null;

  const { data: claimedData, error: claimErr } = await supabase.rpc("claim_notification_jobs", {
    p_limit: limit,
    p_lease_seconds: 60,
    p_job_ids: jobIds,
  });

  if (claimErr) {
    throw new Error(`Failed to claim notification jobs: ${sanitizeError(claimErr.message)}`);
  }

  const jobs = (claimedData ?? []) as NotificationJobRow[];
  const summary: DrainSummary = {
    claimed: jobs.length,
    sent: 0,
    retried: 0,
    failed: 0,
  };

  for (const job of jobs) {
    try {
      const messageId = await deliverJob(supabase, job);
      const { error: finishErr } = await supabase.rpc("finish_notification_job", {
        p_job_id: job.id,
        p_telegram_message_id: messageId,
      });
      if (finishErr) {
        console.error("Failed to record sent state for job", job.id, sanitizeError(finishErr.message));
      } else {
        summary.sent += 1;
      }
    } catch (err) {
      const isTgErr = err instanceof TelegramApiError;
      const retryAfter = isTgErr ? err.retryAfterSeconds ?? null : null;
      const isPermanent = isTgErr ? err.isPermanent : false;
      const cleanErr = sanitizeError(err);

      await supabase.rpc("fail_notification_job", {
        p_job_id: job.id,
        p_error: cleanErr,
        p_retry_after_seconds: retryAfter,
        p_permanent: isPermanent,
        p_max_attempts: 8,
      });

      if (isPermanent || job.attempts >= 8) {
        summary.failed += 1;
      } else {
        summary.retried += 1;
      }
    }
  }

  return summary;
}
