import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { fetchCustomers } from "../lib/api";
import { formatCustomerName, formatPhnomPenhDateTime } from "../lib/format";
import type { CustomerSummary } from "../lib/types";

const PAGE_SIZE = 20;

export function CustomersPage() {
  const [searchInput, setSearchInput] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<CustomerSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCustomers({
        search: activeSearch,
        page,
        pageSize: PAGE_SIZE,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load customers.");
    } finally {
      setLoading(false);
    }
  }, [activeSearch, page]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPage(0);
    setActiveSearch(searchInput.trim());
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E7DDD1] pb-5">
        <div>
          <p className="text-xs font-medium text-[#6E5D52]">Telegram Directory & Loyalty</p>
          <h1 className="font-[var(--font-display)] text-2xl sm:text-3xl font-semibold text-[#231710] mt-1">
            Customers
          </h1>
        </div>
        <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-72">
            <Search className="w-4 h-4 text-[#877569] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search name or @username"
              aria-label="Search customers by name or Telegram username"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#D8CBBF] rounded-lg text-[#231710] placeholder:text-[#9A897C] focus:border-[#2E5E4E] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-sm font-medium text-white bg-[#2E5E4E] hover:bg-[#234B3E] rounded-lg whitespace-nowrap"
          >
            Search
          </button>
          {activeSearch && (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setActiveSearch("");
                setPage(0);
              }}
              className="px-2.5 py-2 text-xs font-medium text-[#6E5D52] hover:text-[#231710] whitespace-nowrap"
            >
              Clear
            </button>
          )}
        </form>
      </header>

      {error && (
        <div
          role="alert"
          className="bg-[#FFF7ED] border border-[#FED7AA] text-[#9A3412] rounded-xl p-4 flex items-center justify-between gap-4"
        >
          <p className="text-sm">{error}</p>
          <button
            type="button"
            onClick={() => void loadCustomers()}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#9A3412] rounded-lg whitespace-nowrap"
          >
            Retry
          </button>
        </div>
      )}

      <section className="bg-white border border-[#E7DDD1] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-[#6E5D52]">Loading customers…</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-[#231710]">
              {activeSearch ? "No customers match that search" : "No customers yet"}
            </p>
            <p className="text-xs text-[#6E5D52]">
              {activeSearch
                ? "Try searching by first name, last name, or Telegram username without the @ symbol."
                : "Customers are added automatically when they start the Telegram bot."}
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E7DDD1] text-xs font-medium text-[#6E5D52] bg-[#FAF6F0]/60">
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Username</th>
                    <th className="py-3 px-4 text-right">Available Stamps</th>
                    <th className="py-3 px-4 text-right">Completed Orders</th>
                    <th className="py-3 px-4">Last Order</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7DDD1] text-sm">
                  {items.map((customer) => (
                    <tr key={customer.id} className="hover:bg-[#FAF6F0]/70 transition-colors">
                      <td className="py-3 px-4 font-medium">
                        <Link
                          to={`/customers/${customer.id}`}
                          className="text-[#2E5E4E] hover:underline"
                        >
                          {formatCustomerName(customer)}
                        </Link>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#6E5D52]">
                        {customer.username ? `@${customer.username}` : "—"}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#231710]">
                        {customer.stamps}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#231710]">
                        {customer.completed_orders}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-[#6E5D52] whitespace-nowrap">
                        {customer.last_order_at
                          ? formatPhnomPenhDateTime(customer.last_order_at)
                          : "No orders yet"}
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
