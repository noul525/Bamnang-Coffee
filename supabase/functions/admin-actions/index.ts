import { evaluateCors, jsonResponse } from "../_shared/cors.ts";
import { sanitizeError } from "../_shared/env.ts";
import { drainNotificationJobs } from "../_shared/notifications.ts";
import { createServiceClient } from "../_shared/supabase.ts";
import { downloadTelegramFileById } from "../_shared/telegram.ts";
import type { OrderRow } from "../_shared/types.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_ACTIONS = new Set([
  "approve_payment",
  "request_replacement",
  "start_preparing",
  "mark_done",
  "get_slip",
  "retry_notification",
]);

function extractBearerToken(req: Request): string | null {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

Deno.serve(async (req: Request): Promise<Response> => {
  const cors = evaluateCors(req, "POST, OPTIONS");

  if (req.method === "OPTIONS") {
    if (!cors.allowed) {
      return new Response(null, { status: 403, headers: cors.headers });
    }
    return new Response(null, { status: 204, headers: cors.headers });
  }

  if (!cors.allowed) {
    return jsonResponse({ error: "Origin not allowed" }, 403, cors.headers);
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, cors.headers);
  }

  const token = extractBearerToken(req);
  if (!token) {
    return jsonResponse({ error: "Missing Authorization Bearer token" }, 401, cors.headers);
  }

  const supabase = createServiceClient();

  // Verify the JWT with Supabase Auth and confirm public.admins membership
  const { data: userData, error: authErr } = await supabase.auth.getUser(token);
  if (authErr || !userData?.user) {
    return jsonResponse({ error: "Invalid or expired session" }, 401, cors.headers);
  }

  const { data: adminRow, error: adminErr } = await supabase
    .from("admins")
    .select("user_id")
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (adminErr) {
    return jsonResponse({ error: "Failed to verify dashboard authorization" }, 500, cors.headers);
  }

  if (!adminRow) {
    return jsonResponse({ error: "This account does not have dashboard access" }, 403, cors.headers);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid JSON request body" }, 400, cors.headers);
  }

  const action = typeof body.action === "string" ? body.action : "";
  if (!ALLOWED_ACTIONS.has(action)) {
    return jsonResponse({ error: "Unsupported action" }, 400, cors.headers);
  }

  try {
    if (action === "get_slip") {
      const orderId = typeof body.order_id === "string" ? body.order_id.trim() : "";
      if (!UUID_RE.test(orderId)) {
        return jsonResponse({ error: "Valid order_id is required" }, 400, cors.headers);
      }

      const { data: orderData, error: orderErr } = await supabase
        .from("orders")
        .select("id, slip_file_id, total_cents")
        .eq("id", orderId)
        .maybeSingle();

      if (orderErr) {
        return jsonResponse({ error: "Failed to look up order" }, 500, cors.headers);
      }

      if (!orderData) {
        return jsonResponse({ error: "Order not found" }, 404, cors.headers);
      }

      if (!orderData.slip_file_id) {
        return jsonResponse({ error: "This order does not have a payment slip" }, 404, cors.headers);
      }

      const { bytes, contentType } = await downloadTelegramFileById(orderData.slip_file_id);
      return new Response(bytes, {
        status: 200,
        headers: {
          ...cors.headers,
          "Content-Type": contentType,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    if (action === "retry_notification") {
      const rawLimit = typeof body.limit === "number" ? Math.floor(body.limit) : 20;
      const limit = Math.max(1, Math.min(20, Number.isFinite(rawLimit) ? rawLimit : 20));

      const { data: retriedIds, error: retryErr } = await supabase.rpc(
        "retry_failed_notification_jobs",
        { p_limit: limit },
      );

      if (retryErr) {
        return jsonResponse({ error: sanitizeError(retryErr.message) }, 500, cors.headers);
      }

      const ids = Array.isArray(retriedIds) ? (retriedIds as string[]) : [];
      if (ids.length === 0) {
        return jsonResponse(
          { ok: true, retried_count: 0, drain: { claimed: 0, sent: 0, retried: 0, failed: 0 } },
          200,
          cors.headers,
        );
      }

      const drain = await drainNotificationJobs(supabase, { limit: ids.length, jobIds: ids });
      return jsonResponse({ ok: true, retried_count: ids.length, drain }, 200, cors.headers);
    }

    // Order mutation actions
    const orderId = typeof body.order_id === "string" ? body.order_id.trim() : "";
    if (!UUID_RE.test(orderId)) {
      return jsonResponse({ error: "Valid order_id is required" }, 400, cors.headers);
    }

    let rpcResult: {
      status: string;
      message?: string;
      order?: OrderRow;
      earned_stamps?: number;
      notification_job_ids?: string[];
    };

    if (action === "approve_payment") {
      const { data, error } = await supabase.rpc("approve_order_payment", {
        p_order_id: orderId,
      });
      if (error) {
        return jsonResponse({ error: sanitizeError(error.message) }, 500, cors.headers);
      }
      rpcResult = data;
    } else if (action === "request_replacement") {
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      if (!reason || reason.length > 240) {
        return jsonResponse(
          { error: "Provide a short replacement reason (1–240 characters)." },
          400,
          cors.headers,
        );
      }
      const { data, error } = await supabase.rpc("request_slip_replacement", {
        p_order_id: orderId,
        p_reason: reason,
      });
      if (error) {
        return jsonResponse({ error: sanitizeError(error.message) }, 500, cors.headers);
      }
      rpcResult = data;
    } else if (action === "start_preparing") {
      const approveSubmittedSlip = body.approve_submitted_slip === true;
      const { data, error } = await supabase.rpc("start_order_preparing", {
        p_order_id: orderId,
        p_approve_submitted_slip: approveSubmittedSlip,
      });
      if (error) {
        return jsonResponse({ error: sanitizeError(error.message) }, 500, cors.headers);
      }
      rpcResult = data;
    } else {
      // mark_done — requires explicit approve_submitted_slip: true if payment_status is 'submitted'
      const approveSubmittedSlip = body.approve_submitted_slip === true;
      const { data, error } = await supabase.rpc("complete_order", {
        p_order_id: orderId,
        p_approve_submitted_slip: approveSubmittedSlip,
      });
      if (error) {
        return jsonResponse({ error: sanitizeError(error.message) }, 500, cors.headers);
      }
      rpcResult = data;
    }

    if (rpcResult.status === "not_found") {
      return jsonResponse({ error: rpcResult.message ?? "Order not found" }, 404, cors.headers);
    }

    if (
      rpcResult.status === "invalid_reason" ||
      rpcResult.status === "not_applicable" ||
      rpcResult.status === "invalid_state" ||
      rpcResult.status === "awaiting_replacement" ||
      rpcResult.status === "payment_approval_required"
    ) {
      return jsonResponse(
        { error: rpcResult.message ?? "Action is not allowed for this order state", status: rpcResult.status },
        409,
        cors.headers,
      );
    }

    const jobIds = Array.isArray(rpcResult.notification_job_ids)
      ? rpcResult.notification_job_ids.filter((id): id is string => typeof id === "string")
      : [];

    if (jobIds.length > 0) {
      try {
        await drainNotificationJobs(supabase, { limit: jobIds.length, jobIds });
      } catch {
        // Queued notifications stay available for scheduled-jobs retry
      }
    }

    return jsonResponse(
      {
        ok: true,
        status: rpcResult.status,
        order: rpcResult.order ?? null,
        earned_stamps: rpcResult.earned_stamps ?? 0,
      },
      200,
      cors.headers,
    );
  } catch (err) {
    console.error("admin-actions error:", sanitizeError(err));
    return jsonResponse({ error: sanitizeError(err) }, 500, cors.headers);
  }
});
