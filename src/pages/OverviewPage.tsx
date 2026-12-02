import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import {
  fetchPendingOrdersCount,
  fetchRecentOrders,
  fetchSalesReport,
} from "../lib/api";
import {
  formatCustomerName,
  formatFulfillment,
  formatOrderStatus,
  formatPhnomPenhDate,
  formatPhnomPenhTime,
  formatUsd,
  todayPhnomPenh,
} from "../lib/format";
import type { OrderWithCustomer, SalesReport } from "../lib/types";

export function OverviewPage() {
  const [todayDate] = useState<string>(() => todayPhnomPenh());
  const [report, setReport] = useState<SalesReport | null>(null);
  const [recentOrders, setRecentOrders] = useState<OrderWithCustomer[]>([]);
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const currentDay = todayPhnomPenh();
      const [reportRes, ordersRes, pendingRes] = await Promise.all([
        fetchSalesReport(currentDay, "day"),
        fetchRecentOrders(8),
        fetchPendingOrdersCount(),
      ]);
      setReport(reportRes);
      setRecentOrders(ordersRes);
      setPendingCount(pendingRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load overview data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <div className="space-y-8">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E7DDD1] pb-5">
        <div>
          <p className="text-xs font-medium text-[#6E5D52]">
            {formatPhnomPenhDate(todayDate)} · Asia/Phnom_Penh
          </p>
          <h1 className="font-[var(--font-display)] text-2xl sm:text-3xl font-semibold text-[#231710] mt-1">
            Overview
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/orders?status=pending"
            className="px-4 py-2 text-sm font-medium text-white bg-[#2E5E4E] hover:bg-[#234B3E] rounded-lg transition-colors whitespace-nowrap"
          >
            Pending orders ({pendingCount})
          </Link>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void loadData();
            }}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#231710] bg-white border border-[#D8CBBF] hover:bg-[#F3ECE2] rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="bg-[#FFF7ED] border border-[#FED7AA] text-[#9A3412] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <p className="text-sm">{error}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void loadData();
            }}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#9A3412] rounded-lg hover:bg-[#7C2D12] self-start sm:self-auto whitespace-nowrap"
          >
            Retry
          </button>
        </div>
      )}

      {/* Today's completed-order KPIs */}
      <section aria-label="Today's completed sales metrics">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="bg-white border border-[#E7DDD1] rounded-xl p-5">
            <p className="text-xs font-medium text-[#6E5D52]">Completed Revenue Today</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-[#231710] mt-2">
              {loading ? "—" : formatUsd(report?.revenue_cents ?? 0)}
            </p>
            <p className="text-xs text-[#6E5D52] mt-1">
              {loading
                ? "Loading…"
                : report && report.completed_orders === 0
                  ? "No completed orders today"
                  : "Net USD after free cups"}
            </p>
          </div>

          <div className="bg-white border border-[#E7DDD1] rounded-xl p-5">
            <p className="text-xs font-medium text-[#6E5D52]">Total Cups Sold</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-[#231710] mt-2">
              {loading ? "—" : report?.total_cups ?? 0}
            </p>
            <p className="text-xs text-[#6E5D52] mt-1 tabular-nums">
              {loading
                ? "Loading…"
                : `${report?.redeemed_cups ?? 0} redeemed free cup${(report?.redeemed_cups ?? 0) === 1 ? "" : "s"}`}
            </p>
          </div>

          <div className="bg-white border border-[#E7DDD1] rounded-xl p-5">
            <p className="text-xs font-medium text-[#6E5D52]">Top-Selling Drink</p>
            <p className="text-lg font-semibold text-[#231710] mt-2 truncate">
              {loading ? "—" : report?.top_drink ? report.top_drink.name : "None yet"}
            </p>
            <p className="text-xs text-[#6E5D52] mt-1 tabular-nums">
              {loading
                ? "Loading…"
                : report?.top_drink
                  ? `${report.top_drink.cups} cup${report.top_drink.cups === 1 ? "" : "s"} completed`
                  : "No completed orders today"}
            </p>
          </div>

          <div className="bg-white border border-[#E7DDD1] rounded-xl p-5">
            <p className="text-xs font-medium text-[#6E5D52]">Completed Orders</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-[#231710] mt-2">
              {loading ? "—" : report?.completed_orders ?? 0}
            </p>
            <p className="text-xs text-[#6E5D52] mt-1">
              <Link to="/reports" className="text-[#2E5E4E] hover:underline font-medium">
                View full reports
              </Link>
            </p>
          </div>
        </div>
      </section>

      {/* Recent orders */}
      <section className="bg-white border border-[#E7DDD1] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E7DDD1] flex items-center justify-between gap-4">
          <h2 className="font-[var(--font-display)] text-lg font-semibold text-[#231710]">
            Recent Orders
          </h2>
          <Link
            to="/orders"
            className="text-sm font-medium text-[#2E5E4E] hover:underline whitespace-nowrap"
          >
            View all orders
          </Link>
        </div>

        {loading ? (
          <div className="p-6 text-sm text-[#6E5D52]">Loading recent orders…</div>
        ) : recentOrders.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-medium text-[#231710]">No orders yet</p>
            <p className="text-xs text-[#6E5D52]">
              Orders placed through the Telegram bot will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E7DDD1] text-xs font-medium text-[#6E5D52] bg-[#FAF6F0]/60">
                  <th className="py-3 px-4">Order</th>
                  <th className="py-3 px-4">Time</th>
                  <th className="py-3 px-4">Drink</th>
                  <th className="py-3 px-4">Fulfillment</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7DDD1] text-sm">
                {recentOrders.map((order) => (
                  <tr key={order.id} className="hover:bg-[#FAF6F0]/70 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <Link
                        to={`/orders/${order.id}`}
                        className="font-mono font-medium text-[#2E5E4E] hover:underline"
                      >
                        #{order.order_number}
                      </Link>
                      <span className="block text-xs text-[#6E5D52] truncate max-w-[160px]">
                        {formatCustomerName(order.customers)}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-[#6E5D52] whitespace-nowrap">
                      {formatPhnomPenhTime(order.created_at)}
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-medium text-[#231710]">{order.item_name}</span>
                      <span className="text-xs text-[#6E5D52] ml-1.5 tabular-nums">
                        ×{order.quantity}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#6E5D52] whitespace-nowrap">
                      {formatFulfillment(order.fulfillment)}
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
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#231710] whitespace-nowrap">
                      {formatUsd(order.total_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
