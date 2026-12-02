import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { fetchOrders } from "../lib/api";
import {
  formatCustomerName,
  formatFulfillment,
  formatOrderStatus,
  formatPaymentStatus,
  formatPhnomPenhDateTime,
  formatUsd,
} from "../lib/format";
import type { OrderStatus, OrderWithCustomer } from "../lib/types";

const PAGE_SIZE = 15;
const POLL_INTERVAL_MS = 15_000;

const STATUS_FILTERS: Array<{ value: "all" | OrderStatus; label: string }> = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "preparing", label: "Preparing" },
  { value: "done", label: "Done" },
];

export function OrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawStatus = searchParams.get("status");
  const initialStatus: "all" | OrderStatus =
    rawStatus === "pending" || rawStatus === "preparing" || rawStatus === "done"
      ? rawStatus
      : "all";

  const [statusFilter, setStatusFilter] = useState<"all" | OrderStatus>(initialStatus);
  const [dateFilter, setDateFilter] = useState<string>("");
  const [page, setPage] = useState<number>(0);
  const [orders, setOrders] = useState<OrderWithCustomer[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const param = searchParams.get("status");
    if (param === "pending" || param === "preparing" || param === "done") {
      setStatusFilter(param);
      setPage(0);
    } else if (!param) {
      setStatusFilter("all");
    }
  }, [searchParams]);

  const loadOrders = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await fetchOrders({
          status: statusFilter,
          date: dateFilter,
          page,
          pageSize: PAGE_SIZE,
        });
        setOrders(res.items);
        setTotal(res.total);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load orders.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [statusFilter, dateFilter, page],
  );

  useEffect(() => {
    void loadOrders(false);
  }, [loadOrders]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadOrders(true);
      }
    }, POLL_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [loadOrders]);

  const handleStatusChange = (next: "all" | OrderStatus) => {
    setStatusFilter(next);
    setPage(0);
    if (next === "all") {
      searchParams.delete("status");
    } else {
      searchParams.set("status", next);
    }
    setSearchParams(searchParams, { replace: true });
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E7DDD1] pb-5">
        <div>
          <p className="text-xs font-medium text-[#6E5D52]">Live Queue · Auto-refreshes every 15s</p>
          <h1 className="font-[var(--font-display)] text-2xl sm:text-3xl font-semibold text-[#231710] mt-1">
            Orders
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void loadOrders(true)}
          disabled={loading || refreshing}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#231710] bg-white border border-[#D8CBBF] hover:bg-[#F3ECE2] rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap self-start sm:self-auto"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </header>

      {/* Filter controls */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div
          role="group"
          aria-label="Filter orders by status"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F3ECE2] rounded-lg self-start"
        >
          {STATUS_FILTERS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => handleStatusChange(opt.value)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                statusFilter === opt.value
                  ? "bg-white text-[#231710] shadow-xs"
                  : "text-[#6E5D52] hover:text-[#231710]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="orders-date-filter" className="text-xs font-medium text-[#6E5D52]">
            Phnom Penh date:
          </label>
          <input
            id="orders-date-filter"
            type="date"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setPage(0);
            }}
            className="px-3 py-1.5 text-xs font-mono bg-white border border-[#D8CBBF] rounded-lg text-[#231710] focus:border-[#2E5E4E] focus:outline-none"
          />
          {dateFilter && (
            <button
              type="button"
              onClick={() => {
                setDateFilter("");
                setPage(0);
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-[#6E5D52] hover:text-[#231710]"
            >
              Clear
            </button>
          )}
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="bg-[#FFF7ED] border border-[#FED7AA] text-[#9A3412] rounded-xl p-4 flex items-center justify-between gap-4"
        >
          <p className="text-sm">{error}</p>
          <button
            type="button"
            onClick={() => void loadOrders(false)}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#9A3412] rounded-lg whitespace-nowrap"
          >
            Retry
          </button>
        </div>
      )}

      <section className="bg-white border border-[#E7DDD1] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-[#6E5D52]">Loading orders…</div>
        ) : orders.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-[#231710]">No matching orders</p>
            <p className="text-xs text-[#6E5D52]">
              {statusFilter !== "all" || dateFilter
                ? "Try clearing your status or date filter."
                : "New Telegram orders will appear here as soon as customers submit them."}
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E7DDD1] text-xs font-medium text-[#6E5D52] bg-[#FAF6F0]/60">
                    <th className="py-3 px-4">Order</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Drink & Qty</th>
                    <th className="py-3 px-4">Fulfillment</th>
                    <th className="py-3 px-4">Payment</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Placed</th>
                    <th className="py-3 px-4 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7DDD1] text-sm">
                  {orders.map((order) => (
                    <tr key={order.id} className="hover:bg-[#FAF6F0]/70 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <Link
                          to={`/orders/${order.id}`}
                          className="font-mono font-semibold text-[#2E5E4E] hover:underline"
                        >
                          #{order.order_number}
                        </Link>
                      </td>
                      <td className="py-3 px-4">
                        <Link
                          to={`/customers/${order.customer_id}`}
                          className="font-medium text-[#231710] hover:underline"
                        >
                          {formatCustomerName(order.customers)}
                        </Link>
                        {order.customers?.username && (
                          <span className="block text-xs text-[#6E5D52]">
                            @{order.customers.username}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span className="text-[#231710] font-medium">{order.item_name}</span>
                        <span className="text-xs text-[#6E5D52] ml-1.5 tabular-nums">
                          ×{order.quantity}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#6E5D52] whitespace-nowrap">
                        {formatFulfillment(order.fulfillment)}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span
                          className={
                            order.payment_status === "replacement_requested"
                              ? "text-[#9A3412] font-medium"
                              : order.payment_status === "approved" ||
                                  order.payment_status === "not_required"
                                ? "text-[#2E5E4E] font-medium"
                                : "text-[#B45309] font-medium"
                          }
                        >
                          {formatPaymentStatus(order.payment_status)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                        <span
                          className={
                            order.status === "done"
                              ? "text-[#2E5E4E]"
                              : order.status === "preparing"
                                ? "text-[#B45309]"
                                : "text-[#231710]"
                          }
                        >
                          {formatOrderStatus(order.status)}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-[#6E5D52] whitespace-nowrap">
                        {formatPhnomPenhDateTime(order.created_at)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#231710] whitespace-nowrap">
                        {formatUsd(order.total_cents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-3 border-t border-[#E7DDD1] flex items-center justify-between gap-4 text-xs text-[#6E5D52]">
              <span className="tabular-nums">
                Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of {total}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="px-3 py-1.5 rounded-lg border border-[#D8CBBF] bg-white text-[#231710] disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="font-mono tabular-nums">
                  {page + 1} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page + 1 >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1.5 rounded-lg border border-[#D8CBBF] bg-white text-[#231710] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
