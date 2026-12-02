import { supabaseConfig } from "../lib/config";

export function UnconfiguredScreen() {
  const issues: string[] = [];
  if (!supabaseConfig.configured) {
    if (supabaseConfig.missingUrl) {
      issues.push("VITE_SUPABASE_URL is empty.");
    } else if (supabaseConfig.invalidUrl) {
      issues.push("VITE_SUPABASE_URL must be a valid https:// project URL.");
    }
    if (supabaseConfig.missingKey) {
      issues.push("VITE_SUPABASE_ANON_KEY is empty.");
    }
  }

  return (
    <div className="min-h-screen bg-[#FAF6F0] text-[#231710] flex items-center justify-center p-6">
      <main className="w-full max-w-xl bg-white border border-[#E7DDD1] rounded-xl p-8">
        <p className="text-xs font-medium text-[#6E5D52] mb-2">Bamnang Coffee · Setup Required</p>
        <h1 className="font-[var(--font-display)] text-2xl sm:text-3xl font-semibold text-[#231710] mb-3">
          Supabase is not configured
        </h1>
        <p className="text-sm leading-relaxed text-[#6E5D52] mb-6">
          Connect your own Supabase project before signing in to the staff dashboard. Add the two
          browser-safe environment variables below to your local <code className="font-mono text-xs bg-[#F3ECE2] px-1.5 py-0.5 rounded">.env</code> file
          (or your Cloudflare Workers build variables).
        </p>

        <div className="border-t border-b border-[#E7DDD1] py-4 mb-6 space-y-3">
          <div>
            <p className="font-mono text-xs font-semibold text-[#231710]">VITE_SUPABASE_URL</p>
            <p className="text-xs text-[#6E5D52] mt-0.5">
              Your Project URL (for example, <span className="font-mono">https://your-project-ref.supabase.co</span>).
            </p>
          </div>
          <div>
            <p className="font-mono text-xs font-semibold text-[#231710]">VITE_SUPABASE_ANON_KEY</p>
            <p className="text-xs text-[#6E5D52] mt-0.5">
              Your browser-safe <span className="font-medium text-[#231710]">anon</span> or{" "}
              <span className="font-medium text-[#231710]">publishable</span> key. Never paste a
              service_role or secret key here.
            </p>
          </div>
        </div>

        {issues.length > 0 && (
          <div className="mb-6 text-xs text-[#9A3412] bg-[#FFF7ED] border border-[#FED7AA] rounded-lg p-3.5 space-y-1">
            <p className="font-semibold">Current configuration check:</p>
            {issues.map((issue) => (
              <p key={issue}>· {issue}</p>
            ))}
          </div>
        )}

        <div className="space-y-3 text-sm text-[#231710]">
          <h2 className="font-semibold text-sm">Where to find these values</h2>
          <ol className="list-decimal list-inside space-y-1.5 text-sm text-[#6E5D52]">
            <li>Open your project in the Supabase Dashboard.</li>
            <li>
              Go to <span className="font-medium text-[#231710]">Project Settings → API</span> (or{" "}
              <span className="font-medium text-[#231710]">Connect</span> in the top bar).
            </li>
            <li>Copy the Project URL and the browser-safe anon / publishable key into <code className="font-mono text-xs bg-[#F3ECE2] px-1.5 py-0.5 rounded">.env</code>.</li>
            <li>
              <span className="font-medium text-[#231710]">Restart Vite</span> (stop and re-run{" "}
              <code className="font-mono text-xs bg-[#F3ECE2] px-1.5 py-0.5 rounded">npm run dev</code>) locally, or{" "}
              <span className="font-medium text-[#231710]">rebuild and redeploy</span> after changing
              Cloudflare Workers build variables.
            </li>
          </ol>
        </div>

        <p className="mt-6 pt-4 border-t border-[#E7DDD1] text-xs text-[#6E5D52]">
          Follow <span className="font-mono text-[#231710]">SETUP.md</span> for the complete
          step-by-step workshop walkthrough.
        </p>
      </main>
    </div>
  );
}
