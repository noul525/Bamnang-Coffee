import {
  getRequiredEnv,
  getTelegramStaffChatId,
  getTelegramStaffUserIds,
  sanitizeError,
  timingSafeEqual,
} from "../_shared/env.ts";
import { evaluateCors, jsonResponse } from "../_shared/cors.ts";
import { buildPublicMenuPhotoUrl, createServiceClient } from "../_shared/supabase.ts";
import {
  buildMapsLink,
  formatFulfillment,
  formatTemperature,
  formatUsd,
  isValidCoordinates,
} from "../_shared/format.ts";
import {
  answerCallbackQuery,
  editMessageCaption,
  editMessageMediaPhoto,
  editMessageReplyMarkup,
  editMessageText,
  sendMessage,
  sendPhotoByRef,
  sendPhotoBytes,
  type InlineKeyboardMarkup,
} from "../_shared/telegram.ts";
import { drainNotificationJobs } from "../_shared/notifications.ts";
import type {
  BotDraft,
  BotSessionRow,
  CustomerRow,
  Fulfillment,
  MenuItemRow,
  NavMessageKind,
  OrderRow,
  OrderSelectionDraft,
  ShopSettingsRow,
  SugarPercent,
  Temperature,
  UnresolvedCheckoutEvidence,
} from "../_shared/types.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
}

interface TelegramChat {
  id: number;
  type: "private" | "group" | "supergroup" | "channel";
}

interface TelegramPhotoSize {
  file_id: string;
  width: number;
  height: number;
  file_size?: number;
}

interface TelegramLocation {
  latitude: number;
  longitude: number;
}

interface TelegramMessage {
  message_id: number;
  from?: TelegramUser;
  chat: TelegramChat;
  text?: string;
  photo?: TelegramPhotoSize[];
  location?: TelegramLocation;
}

interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

const MENU_PAGE_SIZE = 5;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function computeOrderTotalCents(selection: OrderSelectionDraft): number {
  const redeemed = selection.useReward ? 1 : 0;
  return selection.quotedUnitPriceCents * (selection.quantity - redeemed);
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

function buildHomeView(
  shopName: string,
  rev: number,
  unresolvedEvidence?: UnresolvedCheckoutEvidence,
): { text: string; keyboard: InlineKeyboardMarkup } {
  const lines = [
    `Welcome to ${shopName}!`,
    "Order freshly brewed coffee right here on Telegram.",
    "",
    "Choose an option below:",
  ];

  if (unresolvedEvidence) {
    lines.push("");
    lines.push(
      `Note: Your previous payment slip for ${unresolvedEvidence.itemName} (${formatUsd(unresolvedEvidence.totalCents)}, ref ${unresolvedEvidence.checkoutToken.slice(0, 8)}) is saved for staff review.`,
    );
  }

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "Browse Menu", callback_data: `v${rev}:b:0` }],
        [{ text: "My Stamps", callback_data: `v${rev}:st` }],
        [{ text: "Reorder Last Drink", callback_data: `v${rev}:ro` }],
      ],
    },
  };
}

function buildCustomizeView(
  selection: OrderSelectionDraft,
  description: string,
  customerStamps: number,
  rev: number,
): { caption: string; keyboard: InlineKeyboardMarkup } {
  const totalCents = computeOrderTotalCents(selection);
  const lines: string[] = [
    `${selection.itemName} — ${formatUsd(selection.quotedUnitPriceCents)}`,
  ];
  if (description.trim()) {
    lines.push(description.trim());
  }
  lines.push("");
  lines.push(
    `Selected: ${formatTemperature(selection.temperature)} · Sugar ${selection.sugarPercent}% · Qty ${selection.quantity}`,
  );
  if (selection.useReward) {
    lines.push("Reward: 1 free cup (-10 stamps)");
  }
  lines.push(`Subtotal: ${formatUsd(totalCents)}`);
  lines.push(`Your stamps: ${customerStamps}`);

  const rows: InlineKeyboardMarkup["inline_keyboard"] = [
    [
      {
        text: selection.temperature === "hot" ? "✓ Hot" : "Hot",
        callback_data: `v${rev}:t:h`,
      },
      {
        text: selection.temperature === "iced" ? "✓ Iced" : "Iced",
        callback_data: `v${rev}:t:i`,
      },
    ],
    [
      {
        text: selection.sugarPercent === 0 ? "✓ 0% Sugar" : "0% Sugar",
        callback_data: `v${rev}:s:0`,
      },
      {
        text: selection.sugarPercent === 50 ? "✓ 50%" : "50%",
        callback_data: `v${rev}:s:50`,
      },
      {
        text: selection.sugarPercent === 100 ? "✓ 100%" : "100%",
        callback_data: `v${rev}:s:100`,
      },
    ],
    [1, 2, 3, 4, 5].map((q) => ({
      text: selection.quantity === q ? `✓ ${q}` : `${q}`,
      callback_data: `v${rev}:q:${q}`,
    })),
  ];

  if (customerStamps >= 10) {
    rows.push([
      {
        text: selection.useReward
          ? "✓ Use 10 stamps for 1 free cup"
          : "Use 10 stamps for 1 free cup",
        callback_data: `v${rev}:rw`,
      },
    ]);
  }

  rows.push([
    { text: "Back", callback_data: `v${rev}:b:${selection.page}` },
    { text: "Continue", callback_data: `v${rev}:go:f` },
  ]);

  return {
    caption: lines.join("\n"),
    keyboard: { inline_keyboard: rows },
  };
}

function buildFulfillmentView(
  selection: OrderSelectionDraft,
  rev: number,
): { text: string; keyboard: InlineKeyboardMarkup } {
  const totalCents = computeOrderTotalCents(selection);
  const lines = [
    "Choose Pickup or Delivery",
    "",
    `Drink: ${selection.quantity}x ${selection.itemName} (${formatTemperature(selection.temperature)}, Sugar ${selection.sugarPercent}%)`,
    `Subtotal: ${formatUsd(totalCents)}`,
    "Delivery fee: $0.00 (no additional fee).",
  ];

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [
          { text: "Pickup", callback_data: `v${rev}:fl:p` },
          { text: "Delivery", callback_data: `v${rev}:fl:d` },
        ],
        [
          { text: "Back", callback_data: `v${rev}:bk:c` },
          { text: "Cancel", callback_data: `v${rev}:cx` },
        ],
      ],
    },
  };
}

function buildReviewView(
  selection: OrderSelectionDraft,
  fulfillment: Fulfillment,
  latitude: number | null,
  longitude: number | null,
  pickupInstructions: string,
  rev: number,
  notice?: string,
): { text: string; keyboard: InlineKeyboardMarkup } {
  const totalCents = computeOrderTotalCents(selection);
  const lines: string[] = [];

  if (notice) {
    lines.push(notice);
    lines.push("");
  }

  lines.push("Order Review");
  lines.push("");
  lines.push(`Drink: ${selection.itemName}`);
  lines.push(
    `Options: ${formatTemperature(selection.temperature)}, Sugar ${selection.sugarPercent}%, Qty ${selection.quantity}`,
  );
  lines.push(`Unit Price: ${formatUsd(selection.quotedUnitPriceCents)}`);
  if (selection.useReward) {
    lines.push("Reward: 1 free cup redeemed (-10 stamps)");
  }
  lines.push(`Fulfillment: ${formatFulfillment(fulfillment)}`);
  if (fulfillment === "pickup") {
    if (pickupInstructions.trim()) {
      lines.push(`Pickup Info: ${pickupInstructions.trim()}`);
    }
  } else if (latitude !== null && longitude !== null) {
    lines.push(`Delivery Fee: $0.00 (no additional fee)`);
    lines.push(`Destination: ${buildMapsLink(latitude, longitude)}`);
  }

  lines.push("");
  lines.push(`Amount Due: ${formatUsd(totalCents)}`);

  if (totalCents === 0) {
    lines.push("Your free reward covers this order. No payment slip is needed.");
  } else {
    lines.push("Next step: scan our merchant KHQR, enter the exact USD amount, and send your payment slip photo.");
  }

  const primaryLabel =
    totalCents === 0 ? "Confirm Free Order" : `Pay ${formatUsd(totalCents)} with KHQR`;

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: primaryLabel, callback_data: `v${rev}:pay` }],
        [
          { text: "Back", callback_data: `v${rev}:bk:f` },
          { text: "Cancel", callback_data: `v${rev}:cx` },
        ],
      ],
    },
  };
}

async function casSession(
  supabase: SupabaseClient,
  customerId: string,
  expectedRevision: number,
  nextStep: BotDraft["step"],
  nextDraft: BotDraft,
): Promise<{ updated: boolean; session: BotSessionRow }> {
  const { data, error } = await supabase.rpc("cas_bot_session", {
    p_customer_id: customerId,
    p_expected_revision: expectedRevision,
    p_step: nextStep,
    p_draft: nextDraft,
    p_navigation_message_id: null,
    p_update_nav_message: false,
  });

  if (error || !data) {
    throw new Error(`Session update failed: ${error?.message ?? "no response"}`);
  }

  const result = data as { updated: boolean; session: BotSessionRow };
  return result;
}

async function updateNavMessageId(
  supabase: SupabaseClient,
  customerId: string,
  messageId: number,
): Promise<void> {
  await supabase
    .from("bot_sessions")
    .update({ navigation_message_id: messageId })
    .eq("customer_id", customerId);
}

async function renderNavText(
  supabase: SupabaseClient,
  chatId: number,
  session: BotSessionRow,
  nextDraft: BotDraft,
  text: string,
  keyboard: InlineKeyboardMarkup,
  forceNewMessage = false,
): Promise<{ updated: boolean; session: BotSessionRow }> {
  const draftWithKind: BotDraft = { ...nextDraft, navKind: "text" };
  const cas = await casSession(
    supabase,
    session.customer_id,
    session.revision,
    nextDraft.step,
    draftWithKind,
  );
  if (!cas.updated) return cas;

  const prevKind: NavMessageKind | undefined = session.draft?.navKind;
  const prevMsgId = session.navigation_message_id;

  if (!forceNewMessage && prevMsgId && prevKind === "text") {
    try {
      await editMessageText(chatId, prevMsgId, text, keyboard);
      return cas;
    } catch {
      // Fall through to sending a fresh navigation message
    }
  } else if (prevMsgId) {
    try {
      await editMessageReplyMarkup(chatId, prevMsgId, { inline_keyboard: [] });
    } catch {
      // Clearing old buttons is best-effort
    }
  }

  const sent = await sendMessage(chatId, text, keyboard);
  await updateNavMessageId(supabase, session.customer_id, sent.message_id);
  return {
    updated: true,
    session: { ...cas.session, navigation_message_id: sent.message_id },
  };
}

async function renderNavPhoto(
  supabase: SupabaseClient,
  chatId: number,
  session: BotSessionRow,
  nextDraft: BotDraft,
  photoUrl: string,
  caption: string,
  keyboard: InlineKeyboardMarkup,
  samePhoto: boolean,
): Promise<{ updated: boolean; session: BotSessionRow }> {
  const draftWithKind: BotDraft = { ...nextDraft, navKind: "photo" };
  const cas = await casSession(
    supabase,
    session.customer_id,
    session.revision,
    nextDraft.step,
    draftWithKind,
  );
  if (!cas.updated) return cas;

  const prevKind: NavMessageKind | undefined = session.draft?.navKind;
  const prevMsgId = session.navigation_message_id;

  if (prevMsgId && prevKind === "photo") {
    try {
      if (samePhoto) {
        await editMessageCaption(chatId, prevMsgId, caption, keyboard);
      } else {
        await editMessageMediaPhoto(chatId, prevMsgId, photoUrl, caption, keyboard);
      }
      return cas;
    } catch {
      // Fall through to sending a replacement photo message
    }
  } else if (prevMsgId) {
    try {
      await editMessageReplyMarkup(chatId, prevMsgId, { inline_keyboard: [] });
    } catch {
      // Clearing old buttons is best-effort
    }
  }

  const sent = await sendPhotoByRef(chatId, photoUrl, caption, keyboard);
  await updateNavMessageId(supabase, session.customer_id, sent.message_id);
  return {
    updated: true,
    session: { ...cas.session, navigation_message_id: sent.message_id },
  };
}

async function renderBrowseMenu(
  supabase: SupabaseClient,
  chatId: number,
  session: BotSessionRow,
  page: number,
  notice?: string,
): Promise<void> {
  const safePage = Math.max(0, page);
  const from = safePage * MENU_PAGE_SIZE;
  const to = from + MENU_PAGE_SIZE;

  const { data: itemsData, error } = await supabase
    .from("menu_items")
    .select("*")
    .eq("is_available", true)
    .order("name", { ascending: true })
    .order("id", { ascending: true })
    .range(from, to);

  if (error) {
    throw new Error(`Failed to load menu: ${error.message}`);
  }

  const fetched = (itemsData ?? []) as MenuItemRow[];
  const hasNext = fetched.length > MENU_PAGE_SIZE;
  const pageItems = fetched.slice(0, MENU_PAGE_SIZE);
  const nextRev = session.revision + 1;

  const lines: string[] = [];
  if (notice) {
    lines.push(notice);
    lines.push("");
  }

  if (pageItems.length === 0) {
    lines.push("Our menu currently has no available drinks. Please check back shortly.");
    const draft: BotDraft = {
      step: "browse",
      page: 0,
      unresolvedEvidence: session.draft?.unresolvedEvidence,
    };
    await renderNavText(supabase, chatId, session, draft, lines.join("\n"), {
      inline_keyboard: [[{ text: "Back to Home", callback_data: `v${nextRev}:hm` }]],
    });
    return;
  }

  lines.push(`Menu (Page ${safePage + 1})`);
  lines.push("Select a drink to customize:");

  const rows: InlineKeyboardMarkup["inline_keyboard"] = pageItems.map((item) => [
    {
      text: `${item.name} — ${formatUsd(item.price_cents)}`,
      callback_data: `v${nextRev}:i:${item.id}`,
    },
  ]);

  const pager: InlineKeyboardMarkup["inline_keyboard"][number] = [];
  if (safePage > 0) {
    pager.push({ text: "Previous", callback_data: `v${nextRev}:b:${safePage - 1}` });
  }
  if (hasNext) {
    pager.push({ text: "Next", callback_data: `v${nextRev}:b:${safePage + 1}` });
  }
  if (pager.length > 0) {
    rows.push(pager);
  }
  rows.push([{ text: "Back to Home", callback_data: `v${nextRev}:hm` }]);

  const draft: BotDraft = {
    step: "browse",
    page: safePage,
    unresolvedEvidence: session.draft?.unresolvedEvidence,
  };

  await renderNavText(supabase, chatId, session, draft, lines.join("\n"), {
    inline_keyboard: rows,
  });
}

async function handleStaffCallback(
  supabase: SupabaseClient,
  callback: TelegramCallbackQuery,
): Promise<void> {
  const staffChatId = getTelegramStaffChatId();
  const allowedStaffIds = getTelegramStaffUserIds();
  const chatId = callback.message?.chat.id;
  const userId = callback.from.id;

  if (chatId !== staffChatId || !allowedStaffIds.has(userId)) {
    await answerCallbackQuery(
      callback.id,
      "Only authorized staff inside the staff group can use this button.",
      true,
    );
    return;
  }

  const data = callback.data ?? "";
  const parts = data.split(":");
  if (parts.length !== 3 || parts[0] !== "st" || !UUID_RE.test(parts[2])) {
    await answerCallbackQuery(callback.id, "Unrecognized staff action.", false);
    return;
  }

  const actionCode = parts[1];
  const orderId = parts[2];
  let rpcName: string;
  let approveSubmittedSlip = false;

  switch (actionCode) {
    case "ad":
      rpcName = "complete_order";
      approveSubmittedSlip = true;
      break;
    case "dn":
      rpcName = "complete_order";
      approveSubmittedSlip = false;
      break;
    case "ap":
      rpcName = "start_order_preparing";
      approveSubmittedSlip = true;
      break;
    case "pr":
      rpcName = "start_order_preparing";
      approveSubmittedSlip = false;
      break;
    default:
      await answerCallbackQuery(callback.id, "Unsupported staff action.", false);
      return;
  }

  const { data: rpcData, error: rpcErr } = await supabase.rpc(rpcName, {
    p_order_id: orderId,
    p_approve_submitted_slip: approveSubmittedSlip,
  });

  if (rpcErr || !rpcData) {
    await answerCallbackQuery(callback.id, "Action failed. Please try again.", true);
    return;
  }

  const result = rpcData as {
    status: string;
    message?: string;
    order?: OrderRow;
    earned_stamps?: number;
    notification_job_ids?: string[];
  };

  const jobIds = Array.isArray(result.notification_job_ids)
    ? result.notification_job_ids.filter((id): id is string => typeof id === "string")
    : [];

  if (jobIds.length > 0) {
    try {
      await drainNotificationJobs(supabase, { limit: jobIds.length, jobIds });
    } catch {
      // Remaining jobs stay queued for the 5-minute scheduled retry path
    }
  }

  const orderNum = result.order?.order_number ? `Order #${result.order.order_number}` : "Order";

  switch (result.status) {
    case "completed":
      await answerCallbackQuery(
        callback.id,
        `${orderNum} marked Done. Customer notified (+${result.earned_stamps ?? 0} stamps).`,
      );
      break;
    case "already_done":
      await answerCallbackQuery(
        callback.id,
        `${orderNum} is already marked Done. No additional stamps were awarded.`,
      );
      break;
    case "preparing":
      await answerCallbackQuery(callback.id, `${orderNum} is now Preparing.`);
      break;
    case "already_preparing":
      await answerCallbackQuery(callback.id, `${orderNum} is already Preparing.`);
      break;
    case "awaiting_replacement":
    case "payment_approval_required":
      await answerCallbackQuery(callback.id, result.message ?? "Action not allowed right now.", true);
      break;
    default:
      await answerCallbackQuery(callback.id, result.message ?? "Order not found.", true);
      break;
  }
}

async function handlePrivateMessage(
  supabase: SupabaseClient,
  message: TelegramMessage,
): Promise<void> {
  if (message.chat.type !== "private" || !message.from) {
    return;
  }

  const { data: upsertData, error: upsertErr } = await supabase.rpc(
    "upsert_customer_and_session",
    {
      p_telegram_user_id: message.from.id,
      p_private_chat_id: message.chat.id,
      p_first_name: message.from.first_name,
      p_last_name: message.from.last_name ?? null,
      p_username: message.from.username ?? null,
    },
  );

  if (upsertErr || !upsertData) {
    throw new Error(`Failed to initialize customer session: ${upsertErr?.message ?? "no data"}`);
  }

  const { customer, session } = upsertData as {
    customer: CustomerRow;
    session: BotSessionRow;
  };
  const settings = await loadShopSettings(supabase);
  const text = message.text?.trim() ?? "";

  // /start command — reset abandoned draft while preserving any unresolved paid-checkout evidence
  if (text === "/start" || text.startsWith("/start ")) {
    let unresolvedEvidence = session.draft?.unresolvedEvidence;
    if (
      session.draft?.step === "confirm_slip" &&
      session.draft.slipFileId
    ) {
      unresolvedEvidence = {
        checkoutToken: session.draft.selection.checkoutToken,
        itemName: session.draft.selection.itemName,
        totalCents: computeOrderTotalCents(session.draft.selection),
        slipFileId: session.draft.slipFileId,
        recordedAt: new Date().toISOString(),
      };
    }

    const nextRev = session.revision + 1;
    const home = buildHomeView(settings.shop_name, nextRev, unresolvedEvidence);
    await renderNavText(
      supabase,
      customer.private_chat_id,
      session,
      { step: "home", unresolvedEvidence },
      home.text,
      home.keyboard,
      true,
    );
    return;
  }

  // Delivery native location input
  if (session.draft?.step === "awaiting_location") {
    if (text === "Cancel") {
      await sendMessage(customer.private_chat_id, "Delivery location request canceled.", {
        remove_keyboard: true,
      });
      const nextRev = session.revision + 1;
      const fulView = buildFulfillmentView(session.draft.selection, nextRev);
      await renderNavText(
        supabase,
        customer.private_chat_id,
        session,
        {
          step: "fulfillment",
          selection: session.draft.selection,
          unresolvedEvidence: session.draft.unresolvedEvidence,
        },
        fulView.text,
        fulView.keyboard,
        true,
      );
      return;
    }

    if (message.location) {
      const { latitude, longitude } = message.location;
      if (!isValidCoordinates(latitude, longitude)) {
        await sendMessage(
          customer.private_chat_id,
          "Those coordinates appear invalid. Please tap 'Share Delivery Location' again.",
        );
        return;
      }

      await sendMessage(customer.private_chat_id, "Delivery location received.", {
        remove_keyboard: true,
      });

      const nextRev = session.revision + 1;
      const mapUrl = buildMapsLink(latitude, longitude);
      const confirmText = [
        "Confirm Delivery Destination",
        "",
        `Coordinates: ${latitude.toFixed(6)}, ${longitude.toFixed(6)}`,
        `Map: ${mapUrl}`,
        "",
        "Delivery has no additional fee.",
      ].join("\n");

      await renderNavText(
        supabase,
        customer.private_chat_id,
        session,
        {
          step: "confirm_location",
          selection: session.draft.selection,
          latitude,
          longitude,
          unresolvedEvidence: session.draft.unresolvedEvidence,
        },
        confirmText,
        {
          inline_keyboard: [
            [{ text: "Confirm Destination", callback_data: `v${nextRev}:go:r` }],
            [
              { text: "Share Again", callback_data: `v${nextRev}:fl:d` },
              { text: "Back", callback_data: `v${nextRev}:bk:f` },
            ],
            [{ text: "Cancel", callback_data: `v${nextRev}:cx` }],
          ],
        },
        true,
      );
      return;
    }

    await sendMessage(
      customer.private_chat_id,
      "Please tap the 'Share Delivery Location' button at the bottom of your screen, or tap 'Cancel'.",
    );
    return;
  }

  // Payment slip upload in awaiting_slip
  if (session.draft?.step === "awaiting_slip") {
    if (message.photo && message.photo.length > 0) {
      const largestPhoto = message.photo[message.photo.length - 1];
      const nextRev = session.revision + 1;
      const totalCents = computeOrderTotalCents(session.draft.selection);

      const confirmText = [
        "Payment Slip Received",
        "",
        `Drink: ${session.draft.selection.quantity}x ${session.draft.selection.itemName} (${formatTemperature(session.draft.selection.temperature)}, Sugar ${session.draft.selection.sugarPercent}%)`,
        `Amount Due: ${formatUsd(totalCents)}`,
        `Fulfillment: ${formatFulfillment(session.draft.fulfillment)}`,
        "",
        "Tap Submit Order once to send your order and payment slip to our baristas.",
      ].join("\n");

      await renderNavText(
        supabase,
        customer.private_chat_id,
        session,
        {
          step: "confirm_slip",
          selection: session.draft.selection,
          fulfillment: session.draft.fulfillment,
          latitude: session.draft.latitude,
          longitude: session.draft.longitude,
          slipFileId: largestPhoto.file_id,
          unresolvedEvidence: session.draft.unresolvedEvidence,
        },
        confirmText,
        {
          inline_keyboard: [
            [{ text: `Submit Order (${formatUsd(totalCents)})`, callback_data: `v${nextRev}:sub` }],
            [{ text: "Cancel", callback_data: `v${nextRev}:cx` }],
          ],
        },
        true,
      );
      return;
    }

    await sendMessage(
      customer.private_chat_id,
      "Please send a photo of your payment slip to continue, or tap Cancel on the message above.",
    );
    return;
  }

  // Replacement slip upload for an existing pending order
  if (session.draft?.step === "awaiting_replacement_slip") {
    if (message.photo && message.photo.length > 0) {
      const largestPhoto = message.photo[message.photo.length - 1];
      const { data: rpcData, error: rpcErr } = await supabase.rpc(
        "submit_replacement_slip",
        {
          p_order_id: session.draft.replacementOrderId,
          p_customer_id: customer.id,
          p_slip_file_id: largestPhoto.file_id,
        },
      );

      if (rpcErr || !rpcData) {
        throw new Error(`Replacement slip submission failed: ${rpcErr?.message ?? "no data"}`);
      }

      const result = rpcData as {
        status: string;
        message?: string;
        order?: OrderRow;
        notification_job_id?: string;
      };

      const nextRev = session.revision + 1;

      if (result.status === "ok" && result.order) {
        if (result.notification_job_id) {
          try {
            await drainNotificationJobs(supabase, {
              limit: 1,
              jobIds: [result.notification_job_id],
            });
          } catch {
            // Will retry automatically via scheduled-jobs
          }
        }

        await renderNavText(
          supabase,
          customer.private_chat_id,
          session,
          { step: "home", unresolvedEvidence: session.draft.unresolvedEvidence },
          [
            `Replacement Slip Submitted — Order #${result.order.order_number}`,
            `Amount: ${formatUsd(result.order.total_cents)}`,
            "",
            "Our staff group has received your updated payment slip for review. We will notify you once your order is ready.",
          ].join("\n"),
          {
            inline_keyboard: [[{ text: "Main Menu", callback_data: `v${nextRev}:hm` }]],
          },
          true,
        );
        return;
      }

      await renderNavText(
        supabase,
        customer.private_chat_id,
        session,
        { step: "home", unresolvedEvidence: session.draft.unresolvedEvidence },
        result.message ?? "This order is no longer awaiting a replacement slip.",
        {
          inline_keyboard: [[{ text: "Main Menu", callback_data: `v${nextRev}:hm` }]],
        },
        true,
      );
      return;
    }

    await sendMessage(
      customer.private_chat_id,
      `Please send a photo of your replacement payment slip for Order #${session.draft.replacementOrderNumber} (${formatUsd(session.draft.replacementTotalCents)}), or send /start to cancel.`,
    );
    return;
  }

  // Unsupported input in other steps — give a short, step-appropriate instruction
  await sendMessage(
    customer.private_chat_id,
    "Please use the buttons on the message above, or send /start to open the main menu.",
  );
}

async function handlePrivateCallback(
  supabase: SupabaseClient,
  callback: TelegramCallbackQuery,
): Promise<void> {
  const message = callback.message;
  if (!message || message.chat.type !== "private") {
    await answerCallbackQuery(callback.id, "Please message the bot in a private chat.", true);
    return;
  }

  const { data: upsertData, error: upsertErr } = await supabase.rpc(
    "upsert_customer_and_session",
    {
      p_telegram_user_id: callback.from.id,
      p_private_chat_id: message.chat.id,
      p_first_name: callback.from.first_name,
      p_last_name: callback.from.last_name ?? null,
      p_username: callback.from.username ?? null,
    },
  );

  if (upsertErr || !upsertData) {
    await answerCallbackQuery(callback.id, "Temporary error loading your session. Try again.", true);
    return;
  }

  const { customer, session } = upsertData as {
    customer: CustomerRow;
    session: BotSessionRow;
  };
  const settings = await loadShopSettings(supabase);
  const rawData = callback.data ?? "";

  // Handle replacement slip button from a separate notification message: rp:<order_id>
  if (rawData.startsWith("rp:")) {
    const orderId = rawData.slice(3);
    if (!UUID_RE.test(orderId)) {
      await answerCallbackQuery(callback.id, "Invalid order reference.", true);
      return;
    }

    const { data: orderData } = await supabase
      .from("orders")
      .select("*")
      .eq("id", orderId)
      .eq("customer_id", customer.id)
      .maybeSingle();

    const order = orderData as OrderRow | null;
    if (!order || order.status !== "pending" || order.payment_status !== "replacement_requested") {
      await answerCallbackQuery(
        callback.id,
        "This order is no longer awaiting a replacement slip.",
        true,
      );
      return;
    }

    await answerCallbackQuery(callback.id, "Send your replacement slip photo now.");
    const nextRev = session.revision + 1;
    await renderNavText(
      supabase,
      customer.private_chat_id,
      session,
      {
        step: "awaiting_replacement_slip",
        replacementOrderId: order.id,
        replacementOrderNumber: order.order_number,
        replacementTotalCents: order.total_cents,
        unresolvedEvidence: session.draft?.unresolvedEvidence,
      },
      [
        `Upload Replacement Slip — Order #${order.order_number}`,
        `Exact Charge Amount: ${formatUsd(order.total_cents)}`,
        order.replacement_reason ? `Staff note: ${order.replacement_reason}` : "",
        "",
        "Send a clear photo of your payment slip as a reply in this chat.",
      ]
        .filter(Boolean)
        .join("\n"),
      {
        inline_keyboard: [[{ text: "Cancel", callback_data: `v${nextRev}:cx` }]],
      },
      true,
    );
    return;
  }

  // All normal customer navigation callbacks carry revision prefix: v<rev>:<action>...
  const revMatch = /^v(\d+):(.+)$/.exec(rawData);
  if (!revMatch) {
    await answerCallbackQuery(callback.id, "This button has expired. Send /start to continue.");
    return;
  }

  const buttonRev = Number(revMatch[1]);
  const action = revMatch[2];

  if (buttonRev !== session.revision) {
    await answerCallbackQuery(callback.id, "That screen is outdated. Use the latest message.");
    return;
  }

  const nextRev = session.revision + 1;
  const unresolvedEvidence = session.draft?.unresolvedEvidence;

  // Home / Cancel
  if (action === "hm" || action === "cx") {
    await answerCallbackQuery(callback.id);
    const preservedEvidence =
      session.draft?.step === "confirm_slip" && session.draft.slipFileId
        ? {
            checkoutToken: session.draft.selection.checkoutToken,
            itemName: session.draft.selection.itemName,
            totalCents: computeOrderTotalCents(session.draft.selection),
            slipFileId: session.draft.slipFileId,
            recordedAt: new Date().toISOString(),
          }
        : unresolvedEvidence;
    const home = buildHomeView(settings.shop_name, nextRev, preservedEvidence);
    await renderNavText(
      supabase,
      customer.private_chat_id,
      session,
      { step: "home", unresolvedEvidence: preservedEvidence },
      home.text,
      home.keyboard,
    );
    return;
  }

  // My Stamps
  if (action === "st") {
    await answerCallbackQuery(callback.id);
    const stampsNeeded = Math.max(0, 10 - customer.stamps);
    const lines = [
      `${settings.shop_name} — Loyalty Stamps`,
      "",
      `Available stamps: ${customer.stamps}`,
      "Each completed paid cup earns 1 stamp.",
      "10 stamps redeem 1 free cup (max 1 free cup per order).",
      "",
      customer.stamps >= 10
        ? "You have enough stamps to redeem a free cup on your next order!"
        : `Collect ${stampsNeeded} more stamp${stampsNeeded === 1 ? "" : "s"} for a free cup.`,
    ];

    await renderNavText(
      supabase,
      customer.private_chat_id,
      session,
      { step: "home", unresolvedEvidence },
      lines.join("\n"),
      {
        inline_keyboard: [
          [{ text: "Browse Menu", callback_data: `v${nextRev}:b:0` }],
          [{ text: "Back to Home", callback_data: `v${nextRev}:hm` }],
        ],
      },
    );
    return;
  }

  // Reorder Last Drink (from latest completed order, using CURRENT price and availability)
  if (action === "ro") {
    const { data: lastOrders } = await supabase
      .from("orders")
      .select("*")
      .eq("customer_id", customer.id)
      .eq("status", "done")
      .order("completed_at", { ascending: false })
      .limit(1);

    const lastOrder = (lastOrders?.[0] as OrderRow | undefined) ?? null;
    if (!lastOrder) {
      await answerCallbackQuery(callback.id);
      await renderNavText(
        supabase,
        customer.private_chat_id,
        session,
        { step: "home", unresolvedEvidence },
        "You do not have a completed order yet. Browse our menu to place your first drink order!",
        {
          inline_keyboard: [
            [{ text: "Browse Menu", callback_data: `v${nextRev}:b:0` }],
            [{ text: "Back to Home", callback_data: `v${nextRev}:hm` }],
          ],
        },
      );
      return;
    }

    const { data: itemData } = await supabase
      .from("menu_items")
      .select("*")
      .eq("id", lastOrder.menu_item_id)
      .maybeSingle();

    const item = itemData as MenuItemRow | null;
    if (!item || !item.is_available || !item.photo_path) {
      await answerCallbackQuery(callback.id);
      await renderNavText(
        supabase,
        customer.private_chat_id,
        session,
        { step: "home", unresolvedEvidence },
        `Your last drink (${lastOrder.item_name}) is currently sold out. Please pick another drink from the menu.`,
        {
          inline_keyboard: [
            [{ text: "Browse Menu", callback_data: `v${nextRev}:b:0` }],
            [{ text: "Back to Home", callback_data: `v${nextRev}:hm` }],
          ],
        },
      );
      return;
    }

    await answerCallbackQuery(callback.id);
    const freshSelection: OrderSelectionDraft = {
      checkoutToken: crypto.randomUUID(),
      menuItemId: item.id,
      itemName: item.name,
      quotedUnitPriceCents: item.price_cents,
      photoPath: item.photo_path,
      temperature: lastOrder.temperature,
      sugarPercent: lastOrder.sugar_percent,
      quantity: 1,
      useReward: false,
      page: 0,
    };

    const photoUrl = buildPublicMenuPhotoUrl(item.photo_path);
    const view = buildCustomizeView(
      freshSelection,
      `Reordered at current price (${formatUsd(item.price_cents)}). Confirm quantity, fulfillment, and payment.`,
      customer.stamps,
      nextRev,
    );

    if (photoUrl) {
      await renderNavPhoto(
        supabase,
        customer.private_chat_id,
        session,
        { step: "customize", selection: freshSelection, unresolvedEvidence },
        photoUrl,
        view.caption,
        view.keyboard,
        false,
      );
    } else {
      await renderNavText(
        supabase,
        customer.private_chat_id,
        session,
        { step: "customize", selection: freshSelection, unresolvedEvidence },
        view.caption,
        view.keyboard,
      );
    }
    return;
  }

  // Browse Menu page: b:<page>
  if (action.startsWith("b:")) {
    const page = Number(action.slice(2));
    await answerCallbackQuery(callback.id);
    await renderBrowseMenu(supabase, customer.private_chat_id, session, Number.isFinite(page) ? page : 0);
    return;
  }

  // Select Drink: i:<menu_item_id>
  if (action.startsWith("i:")) {
    const itemId = action.slice(2);
    if (!UUID_RE.test(itemId)) {
      await answerCallbackQuery(callback.id, "Invalid menu item.", true);
      return;
    }

    const { data: itemData } = await supabase
      .from("menu_items")
      .select("*")
      .eq("id", itemId)
      .maybeSingle();

    const item = itemData as MenuItemRow | null;
    if (!item || !item.is_available || !item.photo_path) {
      await answerCallbackQuery(callback.id, "Sorry, that drink is no longer available.", true);
      const currentPage = session.draft?.step === "browse" ? session.draft.page : 0;
      await renderBrowseMenu(
        supabase,
        customer.private_chat_id,
        session,
        currentPage,
        "That drink just sold out. Here is the updated menu:",
      );
      return;
    }

    await answerCallbackQuery(callback.id);
    const page = session.draft?.step === "browse" ? session.draft.page : 0;
    const selection: OrderSelectionDraft = {
      checkoutToken: crypto.randomUUID(),
      menuItemId: item.id,
      itemName: item.name,
      quotedUnitPriceCents: item.price_cents,
      photoPath: item.photo_path,
      temperature: "iced",
      sugarPercent: 50,
      quantity: 1,
      useReward: false,
      page,
    };

    const photoUrl = buildPublicMenuPhotoUrl(item.photo_path)!;
    const view = buildCustomizeView(selection, item.description, customer.stamps, nextRev);
    await renderNavPhoto(
      supabase,
      customer.private_chat_id,
      session,
      { step: "customize", selection, unresolvedEvidence },
      photoUrl,
      view.caption,
      view.keyboard,
      false,
    );
    return;
  }

  // Customize modifiers (temperature, sugar, quantity, reward)
  if (
    session.draft?.step === "customize" &&
    (action.startsWith("t:") ||
      action.startsWith("s:") ||
      action.startsWith("q:") ||
      action === "rw")
  ) {
    const current = session.draft.selection;
    let updatedSelection: OrderSelectionDraft = { ...current };

    if (action === "t:h") updatedSelection.temperature = "hot";
    else if (action === "t:i") updatedSelection.temperature = "iced";
    else if (action === "s:0") updatedSelection.sugarPercent = 0;
    else if (action === "s:50") updatedSelection.sugarPercent = 50;
    else if (action === "s:100") updatedSelection.sugarPercent = 100;
    else if (action.startsWith("q:")) {
      const q = Number(action.slice(2));
      if (q >= 1 && q <= 5) updatedSelection.quantity = q;
    } else if (action === "rw") {
      if (customer.stamps < 10) {
        await answerCallbackQuery(callback.id, "You need 10 stamps to redeem a free cup.", true);
        return;
      }
      updatedSelection.useReward = !updatedSelection.useReward;
    }

    await answerCallbackQuery(callback.id);

    const { data: itemData } = await supabase
      .from("menu_items")
      .select("description, is_available, photo_path, name, price_cents")
      .eq("id", updatedSelection.menuItemId)
      .maybeSingle();

    if (!itemData || !itemData.is_available || !itemData.photo_path) {
      await renderBrowseMenu(
        supabase,
        customer.private_chat_id,
        session,
        updatedSelection.page,
        `${updatedSelection.itemName} just sold out. Please choose another drink:`,
      );
      return;
    }

    updatedSelection = {
      ...updatedSelection,
      itemName: itemData.name,
      quotedUnitPriceCents: itemData.price_cents,
      photoPath: itemData.photo_path,
    };

    const photoUrl = buildPublicMenuPhotoUrl(updatedSelection.photoPath)!;
    const view = buildCustomizeView(updatedSelection, itemData.description ?? "", customer.stamps, nextRev);
    await renderNavPhoto(
      supabase,
      customer.private_chat_id,
      session,
      { step: "customize", selection: updatedSelection, unresolvedEvidence },
      photoUrl,
      view.caption,
      view.keyboard,
      true,
    );
    return;
  }

  // Continue from Customize -> Fulfillment
  if (action === "go:f" && session.draft?.step === "customize") {
    const sel = session.draft.selection;
    const { data: itemData } = await supabase
      .from("menu_items")
      .select("is_available, name, price_cents")
      .eq("id", sel.menuItemId)
      .maybeSingle();

    if (!itemData || !itemData.is_available) {
      await answerCallbackQuery(callback.id, "That drink just sold out.", true);
      await renderBrowseMenu(
        supabase,
        customer.private_chat_id,
        session,
        sel.page,
        `${sel.itemName} is no longer available. Please choose another drink:`,
      );
      return;
    }

    const refreshedSel: OrderSelectionDraft = {
      ...sel,
      itemName: itemData.name,
      quotedUnitPriceCents: itemData.price_cents,
    };

    await answerCallbackQuery(callback.id);
    const fulView = buildFulfillmentView(refreshedSel, nextRev);
    await renderNavText(
      supabase,
      customer.private_chat_id,
      session,
      { step: "fulfillment", selection: refreshedSel, unresolvedEvidence },
      fulView.text,
      fulView.keyboard,
    );
    return;
  }

  // Back to Customize
  if (action === "bk:c" && session.draft && "selection" in session.draft) {
    const sel = session.draft.selection;
    const { data: itemData } = await supabase
      .from("menu_items")
      .select("*")
      .eq("id", sel.menuItemId)
      .maybeSingle();

    const item = itemData as MenuItemRow | null;
    if (!item || !item.is_available || !item.photo_path) {
      await answerCallbackQuery(callback.id, "That drink is no longer available.", true);
      await renderBrowseMenu(supabase, customer.private_chat_id, session, sel.page);
      return;
    }

    await answerCallbackQuery(callback.id);
    const refreshedSel: OrderSelectionDraft = {
      ...sel,
      itemName: item.name,
      quotedUnitPriceCents: item.price_cents,
      photoPath: item.photo_path,
    };
    const photoUrl = buildPublicMenuPhotoUrl(item.photo_path)!;
    const view = buildCustomizeView(refreshedSel, item.description, customer.stamps, nextRev);
    await renderNavPhoto(
      supabase,
      customer.private_chat_id,
      session,
      { step: "customize", selection: refreshedSel, unresolvedEvidence },
      photoUrl,
      view.caption,
      view.keyboard,
      false,
    );
    return;
  }

  // Back to Fulfillment
  if (action === "bk:f" && session.draft && "selection" in session.draft) {
    await answerCallbackQuery(callback.id);
    const fulView = buildFulfillmentView(session.draft.selection, nextRev);
    await renderNavText(
      supabase,
      customer.private_chat_id,
      session,
      { step: "fulfillment", selection: session.draft.selection, unresolvedEvidence },
      fulView.text,
      fulView.keyboard,
    );
    return;
  }

  // Choose Pickup -> Review
  if (action === "fl:p" && session.draft && "selection" in session.draft) {
    await answerCallbackQuery(callback.id);
    const reviewView = buildReviewView(
      session.draft.selection,
      "pickup",
      null,
      null,
      settings.pickup_instructions,
      nextRev,
    );
    await renderNavText(
      supabase,
      customer.private_chat_id,
      session,
      {
        step: "review",
        selection: session.draft.selection,
        fulfillment: "pickup",
        latitude: null,
        longitude: null,
        unresolvedEvidence,
      },
      reviewView.text,
      reviewView.keyboard,
    );
    return;
  }

  // Choose Delivery -> send private-chat native location ReplyKeyboard
  if (action === "fl:d" && session.draft && "selection" in session.draft) {
    await answerCallbackQuery(callback.id);
    const cas = await casSession(
      supabase,
      session.customer_id,
      session.revision,
      "awaiting_location",
      {
        step: "awaiting_location",
        selection: session.draft.selection,
        navKind: session.draft.navKind,
        unresolvedEvidence,
      },
    );
    if (!cas.updated) return;

    if (session.navigation_message_id) {
      try {
        await editMessageReplyMarkup(customer.private_chat_id, session.navigation_message_id, {
          inline_keyboard: [],
        });
      } catch {
        // Best-effort clear
      }
    }

    await sendMessage(
      customer.private_chat_id,
      "Tap 'Share Delivery Location' below to send your real Phnom Penh delivery location. Delivery has no additional fee.",
      {
        keyboard: [
          [{ text: "Share Delivery Location", request_location: true }],
          [{ text: "Cancel" }],
        ],
        resize_keyboard: true,
        one_time_keyboard: true,
      },
    );
    return;
  }

  // Confirm Delivery Location -> Review
  if (action === "go:r" && session.draft?.step === "confirm_location") {
    await answerCallbackQuery(callback.id);
    const reviewView = buildReviewView(
      session.draft.selection,
      "delivery",
      session.draft.latitude,
      session.draft.longitude,
      settings.pickup_instructions,
      nextRev,
    );
    await renderNavText(
      supabase,
      customer.private_chat_id,
      session,
      {
        step: "review",
        selection: session.draft.selection,
        fulfillment: "delivery",
        latitude: session.draft.latitude,
        longitude: session.draft.longitude,
        unresolvedEvidence,
      },
      reviewView.text,
      reviewView.keyboard,
    );
    return;
  }

  // Proceed from Review -> either Free Submit or KHQR Payment
  if (action === "pay" && session.draft?.step === "review") {
    const { selection, fulfillment, latitude, longitude } = session.draft;

    // Recheck live catalog item before asking customer to pay
    const { data: liveItemData } = await supabase
      .from("menu_items")
      .select("*")
      .eq("id", selection.menuItemId)
      .maybeSingle();

    const liveItem = liveItemData as MenuItemRow | null;
    if (!liveItem || !liveItem.is_available) {
      await answerCallbackQuery(callback.id, "That drink just sold out.", true);
      await renderBrowseMenu(
        supabase,
        customer.private_chat_id,
        session,
        selection.page,
        `${selection.itemName} just sold out. Please select another drink:`,
      );
      return;
    }

    if (liveItem.price_cents !== selection.quotedUnitPriceCents) {
      await answerCallbackQuery(callback.id, "The menu price changed. Please review the updated total.", true);
      const updatedSelection: OrderSelectionDraft = {
        ...selection,
        itemName: liveItem.name,
        quotedUnitPriceCents: liveItem.price_cents,
      };
      const reviewView = buildReviewView(
        updatedSelection,
        fulfillment,
        latitude,
        longitude,
        settings.pickup_instructions,
        nextRev,
        `Notice: The price of ${liveItem.name} changed to ${formatUsd(liveItem.price_cents)}. Please review the updated total below before continuing.`,
      );
      await renderNavText(
        supabase,
        customer.private_chat_id,
        session,
        {
          step: "review",
          selection: updatedSelection,
          fulfillment,
          latitude,
          longitude,
          unresolvedEvidence,
        },
        reviewView.text,
        reviewView.keyboard,
      );
      return;
    }

    if (selection.useReward && customer.stamps < 10) {
      await answerCallbackQuery(callback.id, "You no longer have 10 available stamps.", true);
      const updatedSelection: OrderSelectionDraft = { ...selection, useReward: false };
      const reviewView = buildReviewView(
        updatedSelection,
        fulfillment,
        latitude,
        longitude,
        settings.pickup_instructions,
        nextRev,
        "Your stamp balance changed and is now below 10. Please review the updated total.",
      );
      await renderNavText(
        supabase,
        customer.private_chat_id,
        session,
        {
          step: "review",
          selection: updatedSelection,
          fulfillment,
          latitude,
          longitude,
          unresolvedEvidence,
        },
        reviewView.text,
        reviewView.keyboard,
      );
      return;
    }

    const totalCents = computeOrderTotalCents(selection);

    // Zero-total reward order: skip KHQR and slip upload, submit directly!
    if (totalCents === 0) {
      await answerCallbackQuery(callback.id, "Submitting your free reward order...");
      await finalizeOrderSubmission(
        supabase,
        customer,
        session,
        selection,
        fulfillment,
        latitude,
        longitude,
        null,
        settings,
      );
      return;
    }

    // Paid order: require configured shop KHQR image
    if (!settings.khqr_photo_path) {
      await answerCallbackQuery(callback.id, "Paid checkout is temporarily unavailable.", true);
      const reviewView = buildReviewView(
        selection,
        fulfillment,
        latitude,
        longitude,
        settings.pickup_instructions,
        nextRev,
        "Paid checkout is temporarily unavailable because the shop merchant KHQR image has not been configured yet. Your order selection has been preserved.",
      );
      await renderNavText(
        supabase,
        customer.private_chat_id,
        session,
        {
          step: "review",
          selection,
          fulfillment,
          latitude,
          longitude,
          unresolvedEvidence,
        },
        reviewView.text,
        reviewView.keyboard,
      );
      return;
    }

    // Download private KHQR bytes from shop-assets using service credentials
    const { data: qrBlob, error: qrErr } = await supabase.storage
      .from("shop-assets")
      .download(settings.khqr_photo_path);

    if (qrErr || !qrBlob) {
      await answerCallbackQuery(callback.id, "Could not load shop KHQR image. Try again.", true);
      return;
    }

    const qrBytes = new Uint8Array(await qrBlob.arrayBuffer());
    const isPng = settings.khqr_photo_path.toLowerCase().endsWith(".png");
    const contentType = isPng ? "image/png" : "image/jpeg";
    const filename = isPng ? "khqr.png" : "khqr.jpg";

    await answerCallbackQuery(callback.id);

    const cas = await casSession(
      supabase,
      session.customer_id,
      session.revision,
      "awaiting_slip",
      {
        step: "awaiting_slip",
        selection,
        fulfillment,
        latitude,
        longitude,
        navKind: "photo",
        unresolvedEvidence,
      },
    );
    if (!cas.updated) return;

    if (session.navigation_message_id) {
      try {
        await editMessageReplyMarkup(customer.private_chat_id, session.navigation_message_id, {
          inline_keyboard: [],
        });
      } catch {
        // Best-effort clear
      }
    }

    const qrCaption = [
      `${settings.shop_name} — Pay via KHQR`,
      `Exact Amount Due: ${formatUsd(totalCents)}`,
      "",
      "1. Scan this static merchant KHQR in your banking app.",
      `2. Enter the exact amount: ${formatUsd(totalCents)}`,
      "3. Reply here with a photo of your payment slip.",
      "",
      "Staff manually verify every payment against the merchant record.",
    ].join("\n");

    const sent = await sendPhotoBytes(
      customer.private_chat_id,
      qrBytes,
      filename,
      contentType,
      qrCaption,
      {
        inline_keyboard: [
          [{ text: "Cancel", callback_data: `v${cas.session.revision}:cx` }],
        ],
      },
    );
    await updateNavMessageId(supabase, customer.id, sent.message_id);
    return;
  }

  // Final Submit Paid Order after slip upload
  if (action === "sub" && session.draft?.step === "confirm_slip") {
    await answerCallbackQuery(callback.id, "Submitting your order...");
    await finalizeOrderSubmission(
      supabase,
      customer,
      session,
      session.draft.selection,
      session.draft.fulfillment,
      session.draft.latitude,
      session.draft.longitude,
      session.draft.slipFileId,
      settings,
    );
    return;
  }

  await answerCallbackQuery(callback.id, "That button is no longer active. Send /start to begin again.");
}

async function finalizeOrderSubmission(
  supabase: SupabaseClient,
  customer: CustomerRow,
  session: BotSessionRow,
  selection: OrderSelectionDraft,
  fulfillment: Fulfillment,
  latitude: number | null,
  longitude: number | null,
  slipFileId: string | null,
  settings: ShopSettingsRow,
): Promise<void> {
  const { data: rpcData, error: rpcErr } = await supabase.rpc("submit_order", {
    p_checkout_token: selection.checkoutToken,
    p_customer_id: customer.id,
    p_menu_item_id: selection.menuItemId,
    p_expected_unit_price_cents: selection.quotedUnitPriceCents,
    p_temperature: selection.temperature,
    p_sugar_percent: selection.sugarPercent,
    p_quantity: selection.quantity,
    p_use_reward: selection.useReward,
    p_fulfillment: fulfillment,
    p_latitude: latitude,
    p_longitude: longitude,
    p_slip_file_id: slipFileId,
  });

  if (rpcErr || !rpcData) {
    throw new Error(`Order submission failed: ${rpcErr?.message ?? "no response"}`);
  }

  const result = rpcData as {
    status: string;
    order?: OrderRow;
    reason?: string;
    notification_job_id?: string;
    current_unit_price_cents?: number;
    customer_stamps?: number;
  };

  const nextRev = session.revision + 1;
  const unresolvedEvidence = session.draft?.unresolvedEvidence;

  if ((result.status === "ok" || result.status === "duplicate") && result.order) {
    if (result.notification_job_id) {
      try {
        await drainNotificationJobs(supabase, {
          limit: 1,
          jobIds: [result.notification_job_id],
        });
      } catch {
        // Queued job will retry automatically via scheduled-jobs
      }
    }

    const order = result.order;
    const lines = [
      `${settings.shop_name} — Order #${order.order_number} Confirmed!`,
      "",
      `Drink: ${order.quantity}x ${order.item_name} (${formatTemperature(order.temperature)}, Sugar ${order.sugar_percent}%)`,
      order.redeemed_cups > 0 ? "Reward: 1 free cup redeemed (-10 stamps)" : "",
      `Total: ${formatUsd(order.total_cents)}`,
      `Fulfillment: ${formatFulfillment(order.fulfillment)}`,
      "",
      order.total_cents > 0
        ? "Your order and payment slip have been sent to our staff for verification. We will message you here as soon as it is ready."
        : "Your free reward order has been sent to our baristas. We will message you here as soon as it is ready.",
    ].filter(Boolean);

    await renderNavText(
      supabase,
      customer.private_chat_id,
      session,
      { step: "home" },
      lines.join("\n"),
      {
        inline_keyboard: [[{ text: "Main Menu", callback_data: `v${nextRev}:hm` }]],
      },
    );
    return;
  }

  if (result.status === "checkout_exception") {
    if (result.notification_job_id) {
      try {
        await drainNotificationJobs(supabase, {
          limit: 1,
          jobIds: [result.notification_job_id],
        });
      } catch {
        // Will retry automatically via scheduled-jobs
      }
    }

    const preserved: UnresolvedCheckoutEvidence = {
      checkoutToken: selection.checkoutToken,
      itemName: selection.itemName,
      totalCents: computeOrderTotalCents(selection),
      slipFileId: slipFileId ?? "",
      recordedAt: new Date().toISOString(),
    };

    const reasonText =
      result.reason === "price_changed"
        ? "the menu price changed"
        : result.reason === "unavailable"
          ? "the drink sold out"
          : "your stamp balance changed";

    const lines = [
      "Order Needs Staff Reconciliation",
      "",
      `Before we could finalize your order, ${reasonText}.`,
      `Your payment slip has been safely recorded and sent to our staff (Ref: ${selection.checkoutToken.slice(0, 8)}).`,
      "",
      "Please DO NOT pay again. Contact our staff so they can complete or refund your payment.",
    ];

    await renderNavText(
      supabase,
      customer.private_chat_id,
      session,
      { step: "home", unresolvedEvidence: preserved },
      lines.join("\n"),
      {
        inline_keyboard: [[{ text: "Main Menu", callback_data: `v${nextRev}:hm` }]],
      },
    );
    return;
  }

  if (result.status === "price_changed" && typeof result.current_unit_price_cents === "number") {
    const updatedSelection: OrderSelectionDraft = {
      ...selection,
      quotedUnitPriceCents: result.current_unit_price_cents,
    };
    const reviewView = buildReviewView(
      updatedSelection,
      fulfillment,
      latitude,
      longitude,
      settings.pickup_instructions,
      nextRev,
      `Notice: The price of ${selection.itemName} changed to ${formatUsd(result.current_unit_price_cents)}. Please review the updated total.`,
    );
    await renderNavText(
      supabase,
      customer.private_chat_id,
      session,
      {
        step: "review",
        selection: updatedSelection,
        fulfillment,
        latitude,
        longitude,
        unresolvedEvidence,
      },
      reviewView.text,
      reviewView.keyboard,
    );
    return;
  }

  if (result.status === "unavailable") {
    await renderBrowseMenu(
      supabase,
      customer.private_chat_id,
      session,
      selection.page,
      `${selection.itemName} is no longer available. Please choose another drink:`,
    );
    return;
  }

  if (result.status === "insufficient_stamps") {
    const updatedSelection: OrderSelectionDraft = { ...selection, useReward: false };
    const reviewView = buildReviewView(
      updatedSelection,
      fulfillment,
      latitude,
      longitude,
      settings.pickup_instructions,
      nextRev,
      "Your stamp balance is below 10. Please review the updated total without the free cup reward.",
    );
    await renderNavText(
      supabase,
      customer.private_chat_id,
      session,
      {
        step: "review",
        selection: updatedSelection,
        fulfillment,
        latitude,
        longitude,
        unresolvedEvidence,
      },
      reviewView.text,
      reviewView.keyboard,
    );
    return;
  }

  throw new Error(`Unexpected submit_order status: ${result.status}`);
}

Deno.serve(async (req: Request): Promise<Response> => {
  const cors = evaluateCors(req, "POST, OPTIONS");

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors.headers });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, cors.headers);
  }

  // Verify Telegram webhook secret header before touching the request body
  let expectedSecret: string;
  try {
    expectedSecret = getRequiredEnv("TELEGRAM_WEBHOOK_SECRET");
  } catch {
    return jsonResponse({ error: "Webhook secret is not configured" }, 500, cors.headers);
  }

  const providedSecret = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!providedSecret || !timingSafeEqual(providedSecret, expectedSecret)) {
    return jsonResponse({ error: "Unauthorized" }, 401, cors.headers);
  }

  let update: TelegramUpdate;
  try {
    update = (await req.json()) as TelegramUpdate;
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400, cors.headers);
  }

  if (!update || typeof update.update_id !== "number" || !Number.isSafeInteger(update.update_id)) {
    return jsonResponse({ error: "Invalid Telegram update" }, 400, cors.headers);
  }

  // Accept only required update types: message and callback_query
  if (!update.message && !update.callback_query) {
    return jsonResponse({ ok: true, ignored: true }, 200, cors.headers);
  }

  const supabase = createServiceClient();

  const { data: leaseRows, error: leaseErr } = await supabase.rpc("claim_telegram_update", {
    p_update_id: update.update_id,
    p_lease_seconds: 60,
  });

  if (leaseErr) {
    console.error("Failed to claim update lease:", sanitizeError(leaseErr.message));
    return jsonResponse({ error: "Temporary storage error" }, 500, cors.headers);
  }

  const lease = Array.isArray(leaseRows) ? leaseRows[0] : leaseRows;
  if (lease?.already_done) {
    return jsonResponse({ ok: true, duplicate: true }, 200, cors.headers);
  }

  if (!lease?.claimed) {
    // Another worker currently holds an active lease; ask Telegram to retry if needed
    return jsonResponse({ error: "Update currently being processed" }, 503, cors.headers);
  }

  try {
    if (update.callback_query) {
      const cb = update.callback_query;
      if (cb.data?.startsWith("st:")) {
        await handleStaffCallback(supabase, cb);
      } else {
        await handlePrivateCallback(supabase, cb);
      }
    } else if (update.message) {
      if (update.message.chat.type === "private") {
        await handlePrivateMessage(supabase, update.message);
      }
      // Non-private text messages (e.g., setup commands in staff group) are intentionally ignored
    }

    await supabase.rpc("complete_telegram_update", { p_update_id: update.update_id });
    return jsonResponse({ ok: true }, 200, cors.headers);
  } catch (err) {
    console.error("Webhook processing error:", sanitizeError(err));
    await supabase.rpc("release_telegram_update", { p_update_id: update.update_id });
    return jsonResponse({ error: "Temporary processing failure" }, 500, cors.headers);
  }
});
