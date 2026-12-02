import { getRequiredEnv, sanitizeError } from "./env.ts";

export interface InlineKeyboardButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export interface InlineKeyboardMarkup {
  inline_keyboard: InlineKeyboardButton[][];
}

export interface ReplyKeyboardMarkup {
  keyboard: Array<Array<{ text: string; request_location?: boolean }>>;
  resize_keyboard?: boolean;
  one_time_keyboard?: boolean;
}

export interface ReplyKeyboardRemove {
  remove_keyboard: true;
}

export interface TelegramMessageResult {
  message_id: number;
  chat: { id: number };
}

export class TelegramApiError extends Error {
  status: number;
  errorCode?: number;
  description: string;
  retryAfterSeconds?: number;
  isNotModified: boolean;
  isPermanent: boolean;

  constructor(params: {
    status: number;
    errorCode?: number;
    description: string;
    retryAfterSeconds?: number;
  }) {
    const cleanDesc = sanitizeError(params.description);
    super(`Telegram API error (${params.errorCode ?? params.status}): ${cleanDesc}`);
    this.name = "TelegramApiError";
    this.status = params.status;
    this.errorCode = params.errorCode;
    this.description = cleanDesc;
    this.retryAfterSeconds = params.retryAfterSeconds;
    this.isNotModified = /message is not modified/i.test(cleanDesc);
    this.isPermanent =
      params.status >= 400 &&
      params.status < 500 &&
      params.status !== 429 &&
      params.errorCode !== 429 &&
      !this.isNotModified;
  }
}

const REQUEST_TIMEOUT_MS = 10_000;

async function fetchWithTimeout(input: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err) {
    throw new Error(`Telegram request failed: ${sanitizeError(err)}`);
  } finally {
    clearTimeout(timeout);
  }
}

async function callTelegramJson<T>(
  method: string,
  payload: Record<string, unknown>,
): Promise<T> {
  const token = getRequiredEnv("TELEGRAM_BOT_TOKEN");
  const url = `https://api.telegram.org/bot${token}/${method}`;
  const res = await fetchWithTimeout(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  let data: {
    ok?: boolean;
    result?: T;
    error_code?: number;
    description?: string;
    parameters?: { retry_after?: number };
  };

  try {
    data = await res.json();
  } catch {
    throw new TelegramApiError({
      status: res.status,
      description: `Non-JSON response from Telegram (${res.status})`,
    });
  }

  if (!res.ok || !data.ok) {
    throw new TelegramApiError({
      status: res.status,
      errorCode: data.error_code,
      description: data.description ?? `HTTP ${res.status}`,
      retryAfterSeconds: data.parameters?.retry_after,
    });
  }

  return data.result as T;
}

export async function sendMessage(
  chatId: number,
  text: string,
  replyMarkup?: InlineKeyboardMarkup | ReplyKeyboardMarkup | ReplyKeyboardRemove,
): Promise<TelegramMessageResult> {
  return await callTelegramJson<TelegramMessageResult>("sendMessage", {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

export async function editMessageText(
  chatId: number,
  messageId: number,
  text: string,
  replyMarkup?: InlineKeyboardMarkup,
): Promise<TelegramMessageResult | true> {
  try {
    return await callTelegramJson<TelegramMessageResult>("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text,
      disable_web_page_preview: true,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
  } catch (err) {
    if (err instanceof TelegramApiError && err.isNotModified) {
      return true;
    }
    throw err;
  }
}

export async function editMessageCaption(
  chatId: number,
  messageId: number,
  caption: string,
  replyMarkup?: InlineKeyboardMarkup,
): Promise<TelegramMessageResult | true> {
  try {
    return await callTelegramJson<TelegramMessageResult>("editMessageCaption", {
      chat_id: chatId,
      message_id: messageId,
      caption,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
  } catch (err) {
    if (err instanceof TelegramApiError && err.isNotModified) {
      return true;
    }
    throw err;
  }
}

export async function editMessageMediaPhoto(
  chatId: number,
  messageId: number,
  photoUrl: string,
  caption: string,
  replyMarkup?: InlineKeyboardMarkup,
): Promise<TelegramMessageResult | true> {
  try {
    return await callTelegramJson<TelegramMessageResult>("editMessageMedia", {
      chat_id: chatId,
      message_id: messageId,
      media: {
        type: "photo",
        media: photoUrl,
        caption,
      },
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
  } catch (err) {
    if (err instanceof TelegramApiError && err.isNotModified) {
      return true;
    }
    throw err;
  }
}

export async function editMessageReplyMarkup(
  chatId: number,
  messageId: number,
  replyMarkup?: InlineKeyboardMarkup,
): Promise<TelegramMessageResult | true> {
  try {
    return await callTelegramJson<TelegramMessageResult>("editMessageReplyMarkup", {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: replyMarkup ?? { inline_keyboard: [] },
    });
  } catch (err) {
    if (err instanceof TelegramApiError && err.isNotModified) {
      return true;
    }
    throw err;
  }
}

export async function sendPhotoByRef(
  chatId: number,
  photo: string,
  caption: string,
  replyMarkup?: InlineKeyboardMarkup,
): Promise<TelegramMessageResult> {
  return await callTelegramJson<TelegramMessageResult>("sendPhoto", {
    chat_id: chatId,
    photo,
    caption,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

export async function sendPhotoBytes(
  chatId: number,
  bytes: Uint8Array,
  filename: string,
  contentType: string,
  caption: string,
  replyMarkup?: InlineKeyboardMarkup,
): Promise<TelegramMessageResult> {
  const token = getRequiredEnv("TELEGRAM_BOT_TOKEN");
  const url = `https://api.telegram.org/bot${token}/sendPhoto`;

  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("caption", caption);
  form.append("photo", new Blob([bytes], { type: contentType }), filename);
  if (replyMarkup) {
    form.append("reply_markup", JSON.stringify(replyMarkup));
  }

  const res = await fetchWithTimeout(url, {
    method: "POST",
    body: form,
  });

  let data: {
    ok?: boolean;
    result?: TelegramMessageResult;
    error_code?: number;
    description?: string;
    parameters?: { retry_after?: number };
  };

  try {
    data = await res.json();
  } catch {
    throw new TelegramApiError({
      status: res.status,
      description: `Non-JSON response from Telegram (${res.status})`,
    });
  }

  if (!res.ok || !data.ok || !data.result) {
    throw new TelegramApiError({
      status: res.status,
      errorCode: data.error_code,
      description: data.description ?? `HTTP ${res.status}`,
      retryAfterSeconds: data.parameters?.retry_after,
    });
  }

  return data.result;
}

export async function answerCallbackQuery(
  callbackQueryId: string,
  text?: string,
  showAlert = false,
): Promise<boolean> {
  try {
    return await callTelegramJson<boolean>("answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      ...(text ? { text: text.slice(0, 195) } : {}),
      show_alert: showAlert,
    });
  } catch {
    // Answering an already-expired callback query should not abort business processing
    return false;
  }
}

export async function downloadTelegramFileById(
  fileId: string,
): Promise<{ bytes: Uint8Array; contentType: string }> {
  const fileInfo = await callTelegramJson<{ file_id: string; file_path?: string }>("getFile", {
    file_id: fileId,
  });

  if (!fileInfo.file_path) {
    throw new Error("Telegram did not return a file_path for the requested slip.");
  }

  const token = getRequiredEnv("TELEGRAM_BOT_TOKEN");
  const fileUrl = `https://api.telegram.org/file/bot${token}/${fileInfo.file_path}`;
  const res = await fetchWithTimeout(fileUrl, { method: "GET" });

  if (!res.ok) {
    throw new Error(`Failed to download Telegram file (HTTP ${res.status})`);
  }

  const arrayBuffer = await res.arrayBuffer();
  const lowerPath = fileInfo.file_path.toLowerCase();
  let contentType = res.headers.get("content-type")?.split(";")[0]?.trim() ?? "";

  if (!contentType || contentType === "application/octet-stream") {
    if (lowerPath.endsWith(".png")) {
      contentType = "image/png";
    } else if (lowerPath.endsWith(".webp")) {
      contentType = "image/webp";
    } else {
      contentType = "image/jpeg";
    }
  }

  return {
    bytes: new Uint8Array(arrayBuffer),
    contentType,
  };
}
