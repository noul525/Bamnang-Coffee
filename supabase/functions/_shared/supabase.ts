import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { getRequiredEnv } from "./env.ts";

export function createServiceClient(): SupabaseClient {
  const supabaseUrl = getRequiredEnv("SUPABASE_URL");
  const serviceRoleKey = getRequiredEnv("SUPABASE_SERVICE_ROLE_KEY");

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export function buildPublicMenuPhotoUrl(photoPath: string | null): string | null {
  if (!photoPath) return null;
  const supabaseUrl = getRequiredEnv("SUPABASE_URL").replace(/\/+$/, "");
  const encodedPath = photoPath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${supabaseUrl}/storage/v1/object/public/menu-photos/${encodedPath}`;
}
