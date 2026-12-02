export type SupabaseConfigState =
  | {
      configured: true;
      url: string;
      anonKey: string;
    }
  | {
      configured: false;
      missingUrl: boolean;
      invalidUrl: boolean;
      missingKey: boolean;
    };

function parseConfig(): SupabaseConfigState {
  const rawUrl = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
  const rawKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();

  const missingUrl = rawUrl.length === 0;
  const missingKey = rawKey.length === 0;

  let invalidUrl = false;
  let normalizedUrl = "";

  if (!missingUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (
        (parsed.protocol === "https:" || parsed.protocol === "http:") &&
        parsed.hostname.length > 0
      ) {
        normalizedUrl = parsed.origin + parsed.pathname.replace(/\/+$/, "");
      } else {
        invalidUrl = true;
      }
    } catch {
      invalidUrl = true;
    }
  }

  if (missingUrl || invalidUrl || missingKey) {
    return {
      configured: false,
      missingUrl,
      invalidUrl,
      missingKey,
    };
  }

  return {
    configured: true,
    url: normalizedUrl,
    anonKey: rawKey,
  };
}

export const supabaseConfig: SupabaseConfigState = parseConfig();
