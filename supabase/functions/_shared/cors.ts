import { getAllowedOrigins } from "./env.ts";

export interface CorsResult {
  allowed: boolean;
  headers: Record<string, string>;
}

export function evaluateCors(req: Request, allowedMethods = "POST, OPTIONS"): CorsResult {
  const origin = req.headers.get("origin");
  const baseHeaders: Record<string, string> = {
    "Vary": "Origin",
    "Access-Control-Allow-Methods": allowedMethods,
    "Access-Control-Allow-Headers": "authorization, content-type, x-client-info, apikey",
    "Access-Control-Max-Age": "86400",
  };

  // Server-to-server requests do not send an Origin header
  if (!origin) {
    return { allowed: true, headers: baseHeaders };
  }

  const allowedOrigins = getAllowedOrigins();
  if (allowedOrigins.has(origin)) {
    return {
      allowed: true,
      headers: {
        ...baseHeaders,
        "Access-Control-Allow-Origin": origin,
      },
    };
  }

  return { allowed: false, headers: baseHeaders };
}

export function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Record<string, string>,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}
