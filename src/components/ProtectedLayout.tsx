import { useState } from "react";
import { NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";

const NAV_ITEMS = [
  { to: "/", label: "Overview", end: true },
  { to: "/menu", label: "Menu", end: false },
  { to: "/orders", label: "Orders", end: false },
  { to: "/customers", label: "Customers", end: false },
  { to: "/reports", label: "Reports", end: false },
  { to: "/settings", label: "Settings", end: false },
];

export function ProtectedLayout() {
  const { status, user, shopName, errorMessage, signOut, retryAdminCheck } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const location = useLocation();

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  if (status === "loading") {
    return (
      <div className="min-h-screen bg-[#FAF6F0] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="font-[var(--font-display)] text-lg font-semibold text-[#231710]">
            Bamnang Coffee
          </p>
          <p className="text-sm text-[#6E5D52]">Checking dashboard access…</p>
        </div>
      </div>
    );
  }

  if (status === "unauthenticated") {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (status === "unauthorized") {
    return (
      <div className="min-h-screen bg-[#FAF6F0] flex items-center justify-center p-6">
        <main className="w-full max-w-md bg-white border border-[#E7DDD1] rounded-xl p-8">
          <p className="text-xs font-medium text-[#6E5D52] mb-2">Access Restricted</p>
          <h1 className="font-[var(--font-display)] text-2xl font-semibold text-[#231710] mb-3">
            This account does not have dashboard access
          </h1>
          <p className="text-sm text-[#6E5D52] leading-relaxed mb-4">
            You are signed in as{" "}
            <span className="font-medium text-[#231710]">{user?.email ?? "this account"}</span>,
            which is not listed in <code className="font-mono text-xs bg-[#F3ECE2] px-1.5 py-0.5 rounded">public.admins</code>.
          </p>
          <p className="text-xs text-[#6E5D52] leading-relaxed mb-6">
            An administrator must add your Supabase Auth user UUID to the{" "}
            <code className="font-mono bg-[#F3ECE2] px-1 py-0.5 rounded">admins</code> table before
            you can access shop operations.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="px-4 py-2.5 text-sm font-medium text-white bg-[#2C1D15] hover:bg-[#3D291F] rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </main>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="min-h-screen bg-[#FAF6F0] flex items-center justify-center p-6">
        <main className="w-full max-w-md bg-white border border-[#E7DDD1] rounded-xl p-8">
          <p className="text-xs font-medium text-[#9A3412] mb-2">Connection Issue</p>
          <h1 className="font-[var(--font-display)] text-2xl font-semibold text-[#231710] mb-3">
            Unable to verify access
          </h1>
          <p className="text-sm text-[#6E5D52] leading-relaxed mb-6">
            {errorMessage ?? "A network error prevented checking your dashboard permissions."}
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void retryAdminCheck()}
              className="px-4 py-2.5 text-sm font-medium text-white bg-[#2E5E4E] hover:bg-[#234B3E] rounded-lg transition-colors whitespace-nowrap"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="px-4 py-2.5 text-sm font-medium text-[#231710] bg-[#F3ECE2] hover:bg-[#E7DDD1] rounded-lg transition-colors whitespace-nowrap"
            >
              Sign out
            </button>
          </div>
        </main>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#2C1D15] text-[#FAF6F0]">
      <div className="px-6 py-6 border-b border-[#3D291F]">
        <p className="font-[var(--font-display)] text-xl font-semibold tracking-tight text-[#FAF6F0] truncate">
          {shopName}
        </p>
        <p className="text-xs text-[#C7B7A8] mt-1 truncate">Phnom Penh · Staff</p>
      </div>

      <nav aria-label="Dashboard navigation" className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={() => setMobileNavOpen(false)}
            className={({ isActive }) =>
              `block px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? "bg-[#2E5E4E] text-white"
                  : "text-[#E6DACD] hover:bg-[#3D291F] hover:text-white"
              }`
            }
          >
            {item.label}
          </NavLink>
        ))}
      </nav>

      <div className="px-4 py-4 border-t border-[#3D291F] space-y-3">
        <p className="px-2 text-xs text-[#C7B7A8] truncate" title={user?.email ?? ""}>
          {user?.email}
        </p>
        <button
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
          className="w-full text-left px-3.5 py-2.5 rounded-lg text-sm font-medium text-[#E6DACD] hover:bg-[#3D291F] hover:text-white transition-colors disabled:opacity-60 whitespace-nowrap"
        >
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FAF6F0] text-[#231710] lg:flex">
      {/* Desktop espresso-brown sidebar */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile compact header + slide-over menu */}
      <div className="lg:hidden sticky top-0 z-30 bg-[#2C1D15] text-[#FAF6F0] px-4 py-3 flex items-center justify-between border-b border-[#3D291F]">
        <span className="font-[var(--font-display)] text-lg font-semibold truncate">
          {shopName}
        </span>
        <button
          type="button"
          onClick={() => setMobileNavOpen((prev) => !prev)}
          aria-expanded={mobileNavOpen}
          aria-controls="mobile-sidebar-nav"
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium bg-[#3D291F] text-[#FAF6F0] hover:bg-[#553B2D] transition-colors whitespace-nowrap shrink-0"
        >
          {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          <span>{mobileNavOpen ? "Close" : "Menu"}</span>
        </button>
      </div>

      {mobileNavOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div
            className="fixed inset-0 bg-black/45"
            aria-hidden="true"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside
            id="mobile-sidebar-nav"
            className="relative z-10 w-72 max-w-[85vw] h-full shadow-xl"
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main content area */}
      <div className="flex-1 min-w-0">
        <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
