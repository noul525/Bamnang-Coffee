import { evaluateCors, jsonResponse } from "../_shared/cors.ts";
import {
  getRequiredEnv,
  getTelegramOwnerChatId,
  sanitizeError,
  timingSafeEqual,
} from "../_shared/env.ts";
import {
  formatOwnerSummaryMessages,
  isValidIsoDate,
  shiftIsoDate,
  todayPhnomPenh,
} from "../_shared/format.ts";
import { drainNotificationJobs } from "../_shared/notifications.ts";
import { createServiceClient } from "../_shared/supabase.ts";
import { sendMessage } from "../_shared/telegram.ts";
import type { SalesReport } from "../_shared/types.ts";

const MAX_CATCHUP_DAYS_PER_RUN = 7;

Deno.serve(async (req: Request): Promise<Response> => {
  const cors = evaluateCors(req, "POST, OPTIONS");

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors.headers });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, cors.headers);
  }

  let expectedSecret: string;
  try {
    expectedSecret = getRequiredEnv("CRON_SECRET");
  } catch {
    return jsonResponse({ error: "CRON_SECRET is not configured" }, 500, cors.headers);
  }

  const providedSecret = req.headers.get("x-cron-secret") ?? "";
  if (!providedSecret || !timingSafeEqual(providedSecret, expectedSecret)) {
    return jsonResponse({ error: "Unauthorized" }, 401, cors.headers);
  }

  let body: Record<string, unknown> = {};
  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      const text = await req.text();
      if (text.trim()) {
        body = JSON.parse(text) as Record<string, unknown>;
      }
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400, cors.headers);
    }
  }

  const supabase = createServiceClient();

  try {
    // Documented workshop test mode: sends a clearly labeled preview to the owner
    // using the real SQL report without creating or altering production dedupe keys.
    if (body.mode === "preview_owner_summary") {
      const requestedDate =
        typeof body.date === "string" && body.date.trim()
          ? body.date.trim()
          : todayPhnomPenh();

      if (!isValidIsoDate(requestedDate)) {
        return jsonResponse(
          { error: "date must be a valid YYYY-MM-DD Phnom Penh calendar date" },
          400,
          cors.headers,
        );
      }

      const { data: reportData, error: reportErr } = await supabase.rpc("get_sales_report", {
        p_start_date: requestedDate,
        p_period: "day",
      });

      if (reportErr || !reportData) {
        return jsonResponse(
          { error: sanitizeError(reportErr?.message ?? "Failed to generate report") },
          500,
          cors.headers,
        );
      }

      const { data: settingsData } = await supabase
        .from("shop_settings")
        .select("shop_name")
        .eq("id", 1)
        .maybeSingle();

      const shopName = settingsData?.shop_name ?? "Bamnang Coffee";
      const ownerChatId = getTelegramOwnerChatId();
      const messages = formatOwnerSummaryMessages(
        reportData as SalesReport,
        shopName,
        "[PREVIEW — Workshop Test Summary]",
      );

      for (const msg of messages) {
        await sendMessage(ownerChatId, msg);
      }

      return jsonResponse(
        {
          ok: true,
          mode: "preview_owner_summary",
          date: requestedDate,
          messages_sent: messages.length,
        },
        200,
        cors.headers,
      );
    }

    // Standard 5-minute scheduled execution:
    // 1) Enqueue missing closed-day owner summaries starting from Vault bamnang_install_date
    const enqueuedSummaryDates: string[] = [];

    const { data: installDateRaw, error: vaultErr } = await supabase.rpc("get_vault_secret", {
      p_name: "bamnang_install_date",
    });

    if (vaultErr) {
      console.error("Failed to read bamnang_install_date from Vault:", sanitizeError(vaultErr.message));
    }

    const installDate = typeof installDateRaw === "string" ? installDateRaw.trim() : "";
    const todayLocal = todayPhnomPenh();
    const yesterdayLocal = shiftIsoDate(todayLocal, -1);

    if (isValidIsoDate(installDate) && installDate <= yesterdayLocal) {
      // Find existing owner_summary keys so we only enqueue closed days not yet created
      const { data: existingJobs } = await supabase
        .from("notification_jobs")
        .select("dedupe_key")
        .eq("kind", "owner_summary");

      const existingKeys = new Set<string>(
        (existingJobs ?? []).map((row: { dedupe_key: string }) => row.dedupe_key),
      );

      let cursor = installDate;
      let safetyLimit = 0;
      while (
        cursor <= yesterdayLocal &&
        enqueuedSummaryDates.length < MAX_CATCHUP_DAYS_PER_RUN &&
        safetyLimit < 3660
      ) {
        safetyLimit += 1;
        const key = `owner_summary:${cursor}`;
        if (!existingKeys.has(key)) {
          const { error: insertErr } = await supabase.from("notification_jobs").upsert(
            {
              dedupe_key: key,
              kind: "owner_summary",
              payload: { date: cursor },
            },
            { onConflict: "dedupe_key", ignoreDuplicates: true },
          );
          if (!insertErr) {
            enqueuedSummaryDates.push(cursor);
            existingKeys.add(key);
          }
        }
        cursor = shiftIsoDate(cursor, 1);
      }
    }

    // 2) Drain a bounded batch of due notification jobs
    const drain = await drainNotificationJobs(supabase, { limit: 20 });

    return jsonResponse(
      {
        ok: true,
        business_today: todayLocal,
        enqueued_summaries: enqueuedSummaryDates,
        drain,
      },
      200,
      cors.headers,
    );
  } catch (err) {
    console.error("scheduled-jobs error:", sanitizeError(err));
    return jsonResponse({ error: sanitizeError(err) }, 500, cors.headers);
  }
});
