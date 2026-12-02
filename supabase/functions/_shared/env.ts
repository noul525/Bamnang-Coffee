export function getRequiredEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) {
    throw new Error(`Missing required server environment variable: ${name}`);
  }
  return value;
}

export function getOptionalEnv(name: string): string {
  return Deno.env.get(name)?.trim() ?? "";
}

export function getTelegramStaffChatId(): number {
  const raw = getRequiredEnv("TELEGRAM_STAFF_CHAT_ID");
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed === 0) {
    throw new Error("TELEGRAM_STAFF_CHAT_ID must be a valid non-zero numeric Telegram chat ID.");
  }
  return parsed;
}

export function getTelegramOwnerChatId(): number {
  const raw = getRequiredEnv("TELEGRAM_OWNER_CHAT_ID");
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed === 0) {
    throw new Error("TELEGRAM_OWNER_CHAT_ID must be a valid non-zero numeric Telegram chat ID.");
  }
  return parsed;
}

export function getTelegramStaffUserIds(): Set<number> {
  const raw = getRequiredEnv("TELEGRAM_STAFF_USER_IDS");
  const ids = new Set<number>();
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      throw new Error("TELEGRAM_STAFF_USER_IDS must be a comma-separated list of positive numeric Telegram user IDs.");
    }
    ids.add(parsed);
  }
  if (ids.size === 0) {
    throw new Error("TELEGRAM_STAFF_USER_IDS must contain at least one numeric Telegram user ID.");
  }
  return ids;
}

export function getAllowedOrigins(): Set<string> {
  const raw = getOptionalEnv("ALLOWED_ORIGINS");
  const origins = new Set<string>();
  for (const part of raw.split(",")) {
    const trimmed = part.trim().replace(/\/+$/, "");
    if (!trimmed) continue;
    try {
      const url = new URL(trimmed);
      if (url.protocol === "http:" || url.protocol === "https:") {
        origins.add(url.origin);
      }
    } catch {
      // Ignore malformed origin entries
    }
  }
  return origins;
}

export function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

export function sanitizeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "Unknown error");
  return raw
    .replace(/bot\d+:[A-Za-z0-9_-]+/g, "bot[REDACTED]")
    .replace(/https?:\/\/api\.telegram\.org\/file\/[^\s)]+/g, "https://api.telegram.org/file/[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .slice(0, 480);
}
