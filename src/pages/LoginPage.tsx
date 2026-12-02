import { useState, type FormEvent } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";

export function LoginPage() {
  const { status, user, signIn, signOut } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (status === "authenticated") {
    const from = (location.state as { from?: string } | null)?.from;
    const target = from && from !== "/login" ? from : "/";
    return <Navigate to={target} replace />;
  }

  if (status === "unauthorized") {
    return (
      <div className="min-h-screen bg-[#FAF6F0] flex items-center justify-center p-6">
        <main className="w-full max-w-md bg-white border border-[#E7DDD1] rounded-xl p-8">
          <p className="text-xs font-medium text-[#6E5D52] mb-2">Bamnang Coffee</p>
          <h1 className="font-[var(--font-display)] text-2xl font-semibold text-[#231710] mb-3">
            This account does not have dashboard access
          </h1>
          <p className="text-sm text-[#6E5D52] leading-relaxed mb-6">
            Signed in as <span className="font-medium text-[#231710]">{user?.email}</span>. Ask an
            administrator to add your Auth UUID to{" "}
            <code className="font-mono text-xs bg-[#F3ECE2] px-1.5 py-0.5 rounded">public.admins</code>.
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="px-4 py-2.5 text-sm font-medium text-white bg-[#2C1D15] hover:bg-[#3D291F] rounded-lg transition-colors"
          >
            Sign out
          </button>
        </main>
      </div>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError("Enter both your email address and password.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await signIn(email, password);
      if (result.error) {
        setError(result.error);
      }
    } catch {
      setError("Unable to sign in right now. Check your network connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF6F0] flex items-center justify-center p-6">
      <main className="w-full max-w-md bg-white border border-[#E7DDD1] rounded-xl p-8">
        <div className="mb-6">
          <p className="text-xs font-medium text-[#6E5D52] mb-1">Phnom Penh · Staff Dashboard</p>
          <h1 className="font-[var(--font-display)] text-3xl font-semibold text-[#231710]">
            Bamnang Coffee
          </h1>
          <p className="text-sm text-[#6E5D52] mt-2">
            Sign in with your confirmed staff account to manage menu items, orders, and daily sales.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="login-email" className="block text-sm font-medium text-[#231710] mb-1.5">
              Email
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting}
              placeholder="staff@example.com"
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D8CBBF] rounded-lg text-[#231710] placeholder:text-[#9A897C] focus:border-[#2E5E4E] focus:outline-none disabled:opacity-60"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-sm font-medium text-[#231710] mb-1.5">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D8CBBF] rounded-lg text-[#231710] focus:border-[#2E5E4E] focus:outline-none disabled:opacity-60"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="text-sm text-[#9A3412] bg-[#FFF7ED] border border-[#FED7AA] rounded-lg px-3.5 py-2.5"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || status === "loading"}
            className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-[#2E5E4E] hover:bg-[#234B3E] rounded-lg transition-colors disabled:opacity-60"
          >
            {submitting || status === "loading" ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <p className="mt-6 pt-4 border-t border-[#E7DDD1] text-xs text-[#6E5D52]">
          Staff accounts are created manually in Supabase Auth and granted access via{" "}
          <code className="font-mono text-[#231710]">public.admins</code>.
        </p>
      </main>
    </div>
  );
}
