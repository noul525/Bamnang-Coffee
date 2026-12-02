import { Link } from "react-router-dom";

export function NotFoundPage() {
  return (
    <div className="min-h-screen bg-[#FAF6F0] flex items-center justify-center p-6">
      <main className="w-full max-w-md bg-white border border-[#E7DDD1] rounded-xl p-8 text-center space-y-4">
        <p className="font-mono text-xs text-[#6E5D52]">404</p>
        <h1 className="font-[var(--font-display)] text-2xl font-semibold text-[#231710]">
          Page not found
        </h1>
        <p className="text-sm text-[#6E5D52]">
          The page you requested does not exist in the Bamnang Coffee dashboard.
        </p>
        <div className="pt-1">
          <Link
            to="/"
            className="inline-block px-4 py-2.5 text-sm font-medium text-white bg-[#2E5E4E] hover:bg-[#234B3E] rounded-lg transition-colors"
          >
            Back to dashboard
          </Link>
        </div>
      </main>
    </div>
  );
}
