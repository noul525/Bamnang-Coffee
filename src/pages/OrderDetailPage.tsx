import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ExternalLink, RefreshCw } from "lucide-react";
import {
  callAdminAction,
  fetchOrderDetail,
  fetchOrderSlipObjectUrl,
} from "../lib/api";
import {
  buildSafeMapsUrl,
  formatCustomerName,
  formatFulfillment,
  formatOrderStatus,
  formatPaymentStatus,
  formatPhnomPenhDateTime,
  formatTemperature,
  formatUsd,
} from "../lib/format";
import type { OrderWithCustomer } from "../lib/types";

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<OrderWithCustomer | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [slipUrl, setSlipUrl] = useState<string | null>(null);
  const [slipLoading, setSlipLoading] = useState(false);
  const [slipError, setSlipError] = useState<string | null>(null);

  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const [confirmApproveOnDone, setConfirmApproveOnDone] = useState(false);
  const [replacementReason, setReplacementReason] = useState("");
  const [showReplacementForm, setShowReplacementForm] = useState(false);

  const loadOrder = useCallback(async () => {
    if (!id) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    setError(null);
    setNotFound(false);
    try {
      const data = await fetchOrderDetail(id);
      if (!data) {
        setNotFound(true);
        setOrder(null);
      } else {
        setOrder(data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load order details.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  const loadSlip = useCallback(async (orderId: string) => {
    setSlipLoading(true);
    setSlipError(null);
    try {
      const nextUrl = await fetchOrderSlipObjectUrl(orderId);
      setSlipUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
    } catch (err) {
      setSlipError(err instanceof Error ? err.message : "Could not load payment slip image.");
    } finally {
      setSlipLoading(false);
    }
  }, []);

  useEffect(() => {
    if (order && order.total_cents > 0 && order.slip_file_id) {
      void loadSlip(order.id);
    } else {
      setSlipUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    }
  }, [order?.id, order?.slip_file_id, order?.total_cents, loadSlip]);

  useEffect(() => {
    return () => {
      setSlipUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, []);

  const runAction = async (
    label: string,
    payload: Record<string, unknown>,
    successMessage: string,
  ) => {
    setActionBusy(label);
    setActionFeedback(null);
    try {
      await callAdminAction(payload);
      setShowReplacementForm(false);
      setReplacementReason("");
      setConfirmApproveOnDone(false);
      await loadOrder();
      setActionFeedback({ kind: "success", text: successMessage });
    } catch (err) {
      setActionFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Order action failed.",
      });
    } finally {
      setActionBusy(null);
    }
  };

  const handleRequestReplacement = async (e: FormEvent) => {
    e.preventDefault();
    if (!order) return;
    const trimmed = replacementReason.trim();
    if (!trimmed) {
      setActionFeedback({
        kind: "error",
        text: "Enter a short reason explaining what is wrong with the slip.",
      });
      return;
    }

    await runAction(
      "request_replacement",
      { action: "request_replacement", order_id: order.id, reason: trimmed },
      "Replacement slip requested. The customer has been notified on Telegram.",
    );
  };

  if (loading) {
    return <div className="p-6 text-sm text-[#6E5D52]">Loading order details…</div>;
  }

  if (notFound || !order) {
    return (
      <div className="bg-white border border-[#E7DDD1] rounded-xl p-8 max-w-lg space-y-3">
        <h1 className="font-[var(--font-display)] text-2xl font-semibold text-[#231710]">
          Order not found
        </h1>
        <p className="text-sm text-[#6E5D52]">
          This order does not exist or you do not have access to view it.
        </p>
        <Link
          to="/orders"
          className="inline-block px-4 py-2 text-sm font-medium text-white bg-[#2E5E4E] hover:bg-[#234B3E] rounded-lg"
        >
          Back to orders
        </Link>
      </div>
    );
  }

  const mapsUrl = buildSafeMapsUrl(order.latitude, order.longitude);
  const paidCups = order.quantity - order.redeemed_cups;

  // Determine exact eligibility and clear reasons for every action
  const canApproveSlip =
    order.status !== "done" && order.payment_status === "submitted";
  const approveDisabledReason =
    order.payment_status === "not_required"
      ? "Free reward orders do not require payment approval."
      : order.payment_status === "approved"
        ? "Payment has already been approved."
        : order.payment_status === "replacement_requested"
          ? "Wait for the customer to upload a replacement slip before approving."
          : order.status === "done"
            ? "Order is already completed."
            : null;

  const canRequestReplacement =
    order.total_cents > 0 &&
    order.status === "pending" &&
    (order.payment_status === "submitted" || order.payment_status === "replacement_requested");
  const replacementDisabledReason =
    order.total_cents === 0
      ? "Free reward orders have no payment slip."
      : order.payment_status === "approved"
        ? "Payment has already been approved."
        : order.status !== "pending"
          ? "Cannot request a replacement after preparation starts."
          : null;

  const canStartPreparing =
    order.status === "pending" &&
    (order.payment_status === "approved" || order.payment_status === "not_required");
  const preparingDisabledReason =
    order.status === "preparing"
      ? "Order is already in preparing status."
      : order.status === "done"
        ? "Order is already completed."
        : order.payment_status === "submitted"
          ? "Approve the submitted payment slip first."
          : order.payment_status === "replacement_requested"
            ? "Cannot start preparing while waiting for a replacement slip."
            : null;

  const needsApprovalConfirmationForDone =
    order.status !== "done" && order.payment_status === "submitted";
  const canMarkDone =
    order.status !== "done" &&
    order.payment_status !== "replacement_requested" &&
    (!needsApprovalConfirmationForDone || confirmApproveOnDone);
  const doneDisabledReason =
    order.status === "done"
      ? "Order is already completed and stamps have been credited."
      : order.payment_status === "replacement_requested"
        ? "Cannot complete an order while waiting for a replacement slip."
        : needsApprovalConfirmationForDone && !confirmApproveOnDone
          ? "Check the payment verification box below to approve the slip and mark done in one step."
          : null;

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E7DDD1] pb-5">
        <div>
          <p className="text-xs text-[#6E5D52]">
            <Link to="/orders" className="hover:underline">
              Orders
            </Link>{" "}
            / <span className="font-mono">#{order.order_number}</span>
          </p>
          <h1 className="font-[var(--font-display)] text-2xl sm:text-3xl font-semibold text-[#231710] mt-1">
            Order #{order.order_number}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E5D52] mt-1.5">
            <span className="font-medium text-[#231710]">{formatOrderStatus(order.status)}</span>
            <span aria-hidden="true">·</span>
            <span>{formatPaymentStatus(order.payment_status)}</span>
            <span aria-hidden="true">·</span>
            <span>{formatFulfillment(order.fulfillment)}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadOrder()}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#231710] bg-white border border-[#D8CBBF] hover:bg-[#F3ECE2] rounded-lg whitespace-nowrap self-start sm:self-auto"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Refresh</span>
        </button>
      </header>

      {error && (
        <div role="alert" className="bg-[#FFF7ED] border border-[#FED7AA] text-[#9A3412] rounded-xl p-4 text-sm">
          {error}
        </div>
      )}

      {actionFeedback && (
        <div
          role={actionFeedback.kind === "error" ? "alert" : "status"}
          className={`rounded-xl px-4 py-3 text-sm border ${
            actionFeedback.kind === "success"
              ? "bg-[#E8F1EC] border-[#B7D6C5] text-[#1F4537]"
              : "bg-[#FFF7ED] border-[#FED7AA] text-[#9A3412]"
          }`}
        >
          {actionFeedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 columns: Snapshot, Timeline, Actions */}
        <div className="lg:col-span-2 space-y-6">
          {/* Order snapshot & calculation */}
          <section className="bg-white border border-[#E7DDD1] rounded-xl p-6 space-y-5">
            <h2 className="font-[var(--font-display)] text-lg font-semibold text-[#231710]">
              Order Snapshot
            </h2>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-xs text-[#6E5D52]">Customer</dt>
                <dd className="mt-0.5 font-medium text-[#231710]">
                  <Link
                    to={`/customers/${order.customer_id}`}
                    className="text-[#2E5E4E] hover:underline"
                  >
                    {formatCustomerName(order.customers)}
                  </Link>
                  {order.customers?.username && (
                    <span className="text-xs text-[#6E5D52] ml-1.5">
                      @{order.customers.username}
                    </span>
                  )}
                </dd>
              </div>

              <div>
                <dt className="text-xs text-[#6E5D52]">Drink (immutable snapshot)</dt>
                <dd className="mt-0.5 font-medium text-[#231710]">{order.item_name}</dd>
              </div>

              <div>
                <dt className="text-xs text-[#6E5D52]">Modifiers</dt>
                <dd className="mt-0.5 text-[#231710]">
                  {formatTemperature(order.temperature)} · Sugar {order.sugar_percent}% · Qty{" "}
                  <span className="font-mono tabular-nums">{order.quantity}</span>
                </dd>
              </div>

              <div>
                <dt className="text-xs text-[#6E5D52]">Fulfillment</dt>
                <dd className="mt-0.5 text-[#231710]">
                  {formatFulfillment(order.fulfillment)}
                  {order.fulfillment === "delivery" && (
                    <span className="text-xs text-[#6E5D52] ml-1.5">(no delivery fee)</span>
                  )}
                </dd>
              </div>

              {order.fulfillment === "delivery" && mapsUrl && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-[#6E5D52]">Delivery Location</dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-3">
                    <span className="font-mono text-xs text-[#6E5D52] tabular-nums">
                      {order.latitude?.toFixed(6)}, {order.longitude?.toFixed(6)}
                    </span>
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2E5E4E] hover:underline"
                    >
                      <span>Open in Google Maps</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </dd>
                </div>
              )}
            </dl>

            <div className="border-t border-[#E7DDD1] pt-4 space-y-2 text-sm">
              <div className="flex justify-between text-[#6E5D52]">
                <span>
                  Unit price × quantity ({formatUsd(order.unit_price_cents)} × {order.quantity})
                </span>
                <span className="font-mono tabular-nums text-[#231710]">
                  {formatUsd(order.unit_price_cents * order.quantity)}
                </span>
              </div>
              {order.redeemed_cups > 0 && (
                <div className="flex justify-between text-[#2E5E4E]">
                  <span>Loyalty reward (1 free cup, -10 stamps)</span>
                  <span className="font-mono tabular-nums">
                    -{formatUsd(order.unit_price_cents * order.redeemed_cups)}
                  </span>
                </div>
              )}
              <div className="flex justify-between font-semibold text-[#231710] pt-2 border-t border-[#E7DDD1]">
                <span>
                  Total payable ({paidCups} paid cup{paidCups === 1 ? "" : "s"})
                </span>
                <span className="font-mono tabular-nums text-base">
                  {formatUsd(order.total_cents)}
                </span>
              </div>
            </div>

            {order.payment_status === "replacement_requested" && order.replacement_reason && (
              <div className="bg-[#FFF7ED] border border-[#FED7AA] rounded-lg p-3.5 text-xs text-[#9A3412]">
                <p className="font-semibold">Awaiting replacement slip</p>
                <p className="mt-1">Staff note sent to customer: {order.replacement_reason}</p>
              </div>
            )}
          </section>

          {/* Status timeline */}
          <section className="bg-white border border-[#E7DDD1] rounded-xl p-6 space-y-4">
            <h2 className="font-[var(--font-display)] text-lg font-semibold text-[#231710]">
              Status Timeline (Asia/Phnom_Penh)
            </h2>
            <ol className="space-y-3 text-sm">
              <li className="flex items-center justify-between gap-4">
                <span className="font-medium text-[#231710]">Order placed</span>
                <span className="font-mono tabular-nums text-xs text-[#6E5D52]">
                  {formatPhnomPenhDateTime(order.created_at)}
                </span>
              </li>
              <li className="flex items-center justify-between gap-4">
                <span
                  className={
                    order.preparing_at ? "font-medium text-[#231710]" : "text-[#877569]"
                  }
                >
                  Preparation started
                </span>
                <span className="font-mono tabular-nums text-xs text-[#6E5D52]">
                  {order.preparing_at ? formatPhnomPenhDateTime(order.preparing_at) : "Not recorded"}
                </span>
              </li>
              <li className="flex items-center justify-between gap-4">
                <span
                  className={
                    order.completed_at ? "font-medium text-[#2E5E4E]" : "text-[#877569]"
                  }
                >
                  Order completed
                </span>
                <span className="font-mono tabular-nums text-xs text-[#6E5D52]">
                  {order.completed_at ? formatPhnomPenhDateTime(order.completed_at) : "Pending"}
                </span>
              </li>
            </ol>
          </section>

          {/* Staff actions */}
          <section className="bg-white border border-[#E7DDD1] rounded-xl p-6 space-y-5">
            <div>
              <h2 className="font-[var(--font-display)] text-lg font-semibold text-[#231710]">
                Staff Actions
              </h2>
              <p className="text-xs text-[#6E5D52] mt-1">
                Every action updates the database atomically and syncs the Telegram staff group and
                customer notifications.
              </p>
            </div>

            <div className="space-y-4">
              {/* Approve slip */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E7DDD1]">
                <div>
                  <p className="text-sm font-medium text-[#231710]">Approve payment slip</p>
                  <p className="text-xs text-[#6E5D52]">
                    {approveDisabledReason ??
                      "Confirm only after matching the transfer in your merchant banking record."}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!canApproveSlip || actionBusy !== null}
                  onClick={() =>
                    void runAction(
                      "approve_payment",
                      { action: "approve_payment", order_id: order.id },
                      "Payment slip approved.",
                    )
                  }
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2E5E4E] hover:bg-[#234B3E] rounded-lg disabled:opacity-45 whitespace-nowrap self-start sm:self-auto"
                >
                  {actionBusy === "approve_payment" ? "Approving…" : "Approve slip"}
                </button>
              </div>

              {/* Request replacement slip */}
              <div className="pb-4 border-b border-[#E7DDD1] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[#231710]">Request replacement slip</p>
                    <p className="text-xs text-[#6E5D52]">
                      {replacementDisabledReason ??
                        "Ask the customer to upload a new slip on this same order number and total."}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!canRequestReplacement || actionBusy !== null}
                    onClick={() => setShowReplacementForm((prev) => !prev)}
                    className="px-4 py-2 text-xs font-semibold text-[#231710] bg-[#F3ECE2] hover:bg-[#E7DDD1] rounded-lg disabled:opacity-45 whitespace-nowrap self-start sm:self-auto"
                  >
                    {showReplacementForm ? "Close form" : "Request replacement"}
                  </button>
                </div>

                {showReplacementForm && canRequestReplacement && (
                  <form onSubmit={handleRequestReplacement} className="space-y-2.5 pt-1">
                    <label
                      htmlFor="replacement-reason"
                      className="block text-xs font-medium text-[#231710]"
                    >
                      Short reason sent to the customer (max 240 characters)
                    </label>
                    <input
                      id="replacement-reason"
                      type="text"
                      maxLength={240}
                      value={replacementReason}
                      onChange={(e) => setReplacementReason(e.target.value)}
                      placeholder="Amount is blurred — please send a clearer screenshot showing $2.50."
                      className="w-full px-3 py-2 text-sm bg-white border border-[#D8CBBF] rounded-lg focus:border-[#2E5E4E] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={actionBusy !== null}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#9A3412] hover:bg-[#7C2D12] rounded-lg disabled:opacity-50 whitespace-nowrap"
                    >
                      {actionBusy === "request_replacement"
                        ? "Sending request…"
                        : "Send replacement request"}
                    </button>
                  </form>
                )}
              </div>

              {/* Start preparing */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E7DDD1]">
                <div>
                  <p className="text-sm font-medium text-[#231710]">Start preparing</p>
                  <p className="text-xs text-[#6E5D52]">
                    {preparingDisabledReason ??
                      "Record the preparing timestamp and update the staff group message."}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!canStartPreparing || actionBusy !== null}
                  onClick={() =>
                    void runAction(
                      "start_preparing",
                      { action: "start_preparing", order_id: order.id },
                      "Order moved to Preparing.",
                    )
                  }
                  className="px-4 py-2 text-xs font-semibold text-[#231710] bg-white border border-[#D8CBBF] hover:bg-[#F3ECE2] rounded-lg disabled:opacity-45 whitespace-nowrap self-start sm:self-auto"
                >
                  {actionBusy === "start_preparing" ? "Updating…" : "Start preparing"}
                </button>
              </div>

              {/* Mark done */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[#231710]">
                      {needsApprovalConfirmationForDone
                        ? "Approve payment & mark done"
                        : "Mark order done"}
                    </p>
                    <p className="text-xs text-[#6E5D52]">
                      {doneDisabledReason ??
                        `Credits ${paidCups} loyalty stamp${paidCups === 1 ? "" : "s"} and notifies the customer once.`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!canMarkDone || actionBusy !== null}
                    onClick={() =>
                      void runAction(
                        "mark_done",
                        {
                          action: "mark_done",
                          order_id: order.id,
                          approve_submitted_slip: needsApprovalConfirmationForDone,
                        },
                        "Order marked Done. Loyalty stamps credited and customer notified.",
                      )
                    }
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#2C1D15] hover:bg-[#3D291F] rounded-lg disabled:opacity-45 whitespace-nowrap self-start sm:self-auto"
                  >
                    {actionBusy === "mark_done"
                      ? "Completing…"
                      : needsApprovalConfirmationForDone
                        ? "Approve & Mark Done"
                        : "Mark as Done"}
                  </button>
                </div>

                {needsApprovalConfirmationForDone && (
                  <label className="inline-flex items-start gap-2.5 text-xs text-[#231710] bg-[#FAF6F0] border border-[#E7DDD1] rounded-lg p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmApproveOnDone}
                      onChange={(e) => setConfirmApproveOnDone(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#2E5E4E]"
                    />
                    <span>
                      I have verified this {formatUsd(order.total_cents)} payment in our merchant
                      payment record and confirm approving the slip and marking this order done.
                    </span>
                  </label>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Right column: Payment slip panel */}
        <aside className="bg-white border border-[#E7DDD1] rounded-xl p-6 space-y-4 self-start">
          <h2 className="font-[var(--font-display)] text-lg font-semibold text-[#231710]">
            Payment Slip
          </h2>

          {order.total_cents === 0 ? (
            <p className="text-sm text-[#6E5D52]">
              No payment slip is required because this order was fully covered by a 10-stamp free
              cup reward.
            </p>
          ) : (
            <>
              <p className="text-xs text-[#6E5D52] leading-relaxed">
                A screenshot is not proof of settlement. Always confirm the{" "}
                <span className="font-mono font-medium text-[#231710]">
                  {formatUsd(order.total_cents)}
                </span>{" "}
                transfer in your merchant bank app before approving.
              </p>

              <div className="rounded-lg border border-[#E7DDD1] bg-[#FAF6F0] overflow-hidden min-h-[220px] flex items-center justify-center">
                {slipLoading ? (
                  <p className="text-xs text-[#6E5D52] p-6">Loading slip from Telegram…</p>
                ) : slipError ? (
                  <div className="p-6 text-center space-y-2.5">
                    <p className="text-xs text-[#9A3412]">{slipError}</p>
                    <button
                      type="button"
                      onClick={() => void loadSlip(order.id)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#2E5E4E] rounded-lg"
                    >
                      Retry slip load
                    </button>
                  </div>
                ) : slipUrl ? (
                  <img
                    src={slipUrl}
                    alt={`Payment slip for Order #${order.order_number}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-auto max-h-[480px] object-contain"
                  />
                ) : (
                  <p className="text-xs text-[#6E5D52] p-6">No slip image available.</p>
                )}
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
