import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { fetchCustomerDetail } from "../lib/api";
import {
  formatCustomerName,
  formatFulfillment,
  formatOrderStatus,
  formatPhnomPenhDateTime,
  formatTemperature,
  formatUsd,
} from "../lib/format";
import type { Customer, LoyaltyEntry, Order } from "../lib/types";

const PAGE_SIZE = 15;

export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersTotal, setOrdersTotal] = useState(0);
  const [loyaltyEntries, setLoyaltyEntries] = useState<LoyaltyEntry[]>([]);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadCustomer = useCallback(async () => {
    if (!id) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    setNotFound(false);

    try {
      const res = await fetchCustomerDetail(id, page, PAGE_SIZE);
      if (!res.customer) {
        setNotFound(true);
        setCustomer(null);
      } else {
        setCustomer(res.customer);
        setOrders(res.orders);
        setOrdersTotal(res.ordersTotal);
        setLoyaltyEntries(res.loyaltyEntries);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load customer details.");
    } finally {
      setLoading(false);
    }
  }, [id, page]);

  useEffect(() => {
    void loadCustomer();
  }, [loadCustomer]);

  if (loading) {
    return <div className="p-6 text-sm text-[#6E5D52]">Loading customer…</div>;
  }

  if (notFound || !customer) {
    return (
      <div className="bg-white border border-[#E7DDD1] rounded-xl p-8 max-w-lg space-y-3">
        <h1 className="font-[var(--font-display)] text-2xl font-semibold text-[#231710]">
          Customer not found
        </h1>
        <p className="text-sm text-[#6E5D52]">
          This customer record does not exist or could not be loaded.
        </p>
        <Link
          to="/customers"
          className="inline-block px-4 py-2 text-sm font-medium text-white bg-[#2E5E4E] hover:bg-[#234B3E] rounded-lg"
        >
          Back to customers
        </Link>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(ordersTotal / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <header className="border-b border-[#E7DDD1] pb-5">
        <p className="text-xs text-[#6E5D52]">
          <Link to="/customers" className="hover:underline">
            Customers
          </Link>{" "}
          / {formatCustomerName(customer)}
        </p>
        <h1 className="font-[var(--font-display)] text-2xl sm:text-3xl font-semibold text-[#231710] mt-1">
          {formatCustomerName(customer)}
        </h1>
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E5D52] mt-1.5">
          <span>{customer.username ? `@${customer.username}` : "No Telegram username"}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">Telegram ID: {customer.telegram_user_id}</span>
          <span aria-hidden="true">·</span>
          <span>Joined {formatPhnomPenhDateTime(customer.created_at)}</span>
        </div>
      </header>

      {error && (
        <div role="alert" className="bg-[#FFF7ED] border border-[#FED7AA] text-[#9A3412] rounded-xl p-4 text-sm">
          {error}
        </div>
      )}

      {/* Loyalty summary */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white border border-[#E7DDD1] rounded-xl p-5">
          <p className="text-xs font-medium text-[#6E5D52]">Available Stamp Balance</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-[#231710] mt-2">
            {customer.stamps}
          </p>
          <p className="text-xs text-[#6E5D52] mt-1">
            {customer.stamps >= 10
              ? "Eligible to redeem 10 stamps for 1 free cup on the next order."
              : `${10 - customer.stamps} more paid cup${10 - customer.stamps === 1 ? "" : "s"} needed for a free cup.`}
          </p>
        </div>

        <div className="bg-white border border-[#E7DDD1] rounded-xl p-5">
          <p className="text-xs font-medium text-[#6E5D52]">Recent Stamp Activity</p>
          {loyaltyEntries.length === 0 ? (
            <p className="text-sm text-[#6E5D52] mt-2">No stamp entries yet.</p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-xs">
              {loyaltyEntries.slice(0, 4).map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-2">
                  <span
                    className={
                      entry.kind === "earn"
                        ? "font-mono font-semibold text-[#2E5E4E] tabular-nums"
                        : "font-mono font-semibold text-[#9A3412] tabular-nums"
                    }
                  >
                    {entry.delta > 0 ? `+${entry.delta}` : entry.delta} ({entry.kind})
                  </span>
                  <span className="font-mono text-[#6E5D52] tabular-nums">
                    {formatPhnomPenhDateTime(entry.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Paginated order history */}
      <section className="bg-white border border-[#E7DDD1] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E7DDD1]">
          <h2 className="font-[var(--font-display)] text-lg font-semibold text-[#231710]">
            Order History
          </h2>
        </div>

        {orders.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#6E5D52]">
            This customer has not placed any orders yet.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E7DDD1] text-xs font-medium text-[#6E5D52] bg-[#FAF6F0]/60">
                    <th className="py-3 px-4">Order</th>
                    <th className="py-3 px-4">Drink & Modifiers</th>
                    <th className="py-3 px-4">Fulfillment</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Date</th>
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
                        <span className="font-medium text-[#231710]">
                          {order.quantity}× {order.item_name}
                        </span>
                        <span className="block text-xs text-[#6E5D52]">
                          {formatTemperature(order.temperature)} · Sugar {order.sugar_percent}%
                          {order.redeemed_cups > 0 ? " · 1 free cup redeemed" : ""}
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
                Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, ordersTotal)} of{" "}
                {ordersTotal}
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
