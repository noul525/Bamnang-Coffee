import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { ImageOff, RefreshCw } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import {
  callAdminAction,
  fetchIntegrationHealth,
  fetchKhqrPreviewObjectUrl,
  fetchShopSettings,
  updateShopSettings,
  uploadKhqrPhoto,
  validateImageUpload,
} from "../lib/api";
import { formatPhnomPenhDate, formatPhnomPenhDateTime } from "../lib/format";
import type { IntegrationHealth } from "../lib/types";

export function SettingsPage() {
  const { setShopName: syncHeaderShopName } = useAuth();
  const [shopName, setShopName] = useState("Bamnang Coffee");
  const [pickupInstructions, setPickupInstructions] = useState("");
  const [khqrPhotoPath, setKhqrPhotoPath] = useState<string | null>(null);
  const [khqrPreviewUrl, setKhqrPreviewUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);

  const [health, setHealth] = useState<IntegrationHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(
    null,
  );

  const loadSettingsAndHealth = useCallback(async () => {
    setError(null);
    try {
      const [settingsRes, healthRes] = await Promise.all([
        fetchShopSettings(),
        fetchIntegrationHealth(),
      ]);

      setShopName(settingsRes.shop_name);
      setPickupInstructions(settingsRes.pickup_instructions);
      setKhqrPhotoPath(settingsRes.khqr_photo_path);
      setHealth(healthRes);
      syncHeaderShopName(settingsRes.shop_name);

      if (settingsRes.khqr_photo_path) {
        try {
          const objUrl = await fetchKhqrPreviewObjectUrl(settingsRes.khqr_photo_path);
          setKhqrPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return objUrl;
          });
        } catch {
          setKhqrPreviewUrl(null);
        }
      } else {
        setKhqrPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load shop settings.");
    } finally {
      setLoading(false);
    }
  }, [syncHeaderShopName]);

  useEffect(() => {
    void loadSettingsAndHealth();
  }, [loadSettingsAndHealth]);

  useEffect(() => {
    return () => {
      if (khqrPreviewUrl) URL.revokeObjectURL(khqrPreviewUrl);
    };
  }, [khqrPreviewUrl]);

  useEffect(() => {
    return () => {
      if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    };
  }, [localPreviewUrl]);

  const handleKhqrFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setFeedback(null);
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
      setLocalPreviewUrl(null);
      return;
    }

    const validationErr = validateImageUpload(file);
    if (validationErr) {
      setFeedback({ kind: "error", text: validationErr });
      e.target.value = "";
      return;
    }

    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    setSelectedFile(file);
    setLocalPreviewUrl(URL.createObjectURL(file));
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!shopName.trim()) {
      setFeedback({ kind: "error", text: "Shop title cannot be blank." });
      return;
    }

    setSaving(true);
    try {
      let nextKhqrPath = khqrPhotoPath;
      if (selectedFile) {
        nextKhqrPath = await uploadKhqrPhoto(selectedFile);
      }

      const updated = await updateShopSettings({
        shop_name: shopName,
        pickup_instructions: pickupInstructions,
        khqr_photo_path: nextKhqrPath,
      });

      setKhqrPhotoPath(updated.khqr_photo_path);
      syncHeaderShopName(updated.shop_name);
      setSelectedFile(null);
      if (localPreviewUrl) {
        URL.revokeObjectURL(localPreviewUrl);
        setLocalPreviewUrl(null);
      }

      if (updated.khqr_photo_path) {
        const objUrl = await fetchKhqrPreviewObjectUrl(updated.khqr_photo_path);
        setKhqrPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return objUrl;
        });
      }

      setFeedback({ kind: "success", text: "Shop settings saved." });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to save settings.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRetryNotifications = async () => {
    setRetrying(true);
    setFeedback(null);
    try {
      const result = await callAdminAction<{
        retried_count: number;
        drain: { sent: number; retried: number; failed: number };
      }>({
        action: "retry_notification",
        limit: 20,
      });

      const refreshedHealth = await fetchIntegrationHealth();
      setHealth(refreshedHealth);

      if (result.retried_count === 0) {
        setFeedback({ kind: "success", text: "There are no failed notifications to retry." });
      } else {
        setFeedback({
          kind: "success",
          text: `Retried ${result.retried_count} failed notification${result.retried_count === 1 ? "" : "s"}: ${result.drain.sent} sent, ${result.drain.retried} re-queued, ${result.drain.failed} still failed.`,
        });
      }
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to retry notifications.",
      });
    } finally {
      setRetrying(false);
    }
  };

  const displayedQrSrc = localPreviewUrl ?? khqrPreviewUrl;

  return (
    <div className="space-y-6">
      <header className="border-b border-[#E7DDD1] pb-5">
        <p className="text-xs font-medium text-[#6E5D52]">Shop Profile, KHQR & Delivery Health</p>
        <h1 className="font-[var(--font-display)] text-2xl sm:text-3xl font-semibold text-[#231710] mt-1">
          Settings
        </h1>
      </header>

      {error && (
        <div
          role="alert"
          className="bg-[#FFF7ED] border border-[#FED7AA] text-[#9A3412] rounded-xl p-4 flex items-center justify-between gap-4"
        >
          <p className="text-sm">{error}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void loadSettingsAndHealth();
            }}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#9A3412] rounded-lg whitespace-nowrap"
          >
            Retry
          </button>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`rounded-xl px-4 py-3 text-sm border ${
            feedback.kind === "success"
              ? "bg-[#E8F1EC] border-[#B7D6C5] text-[#1F4537]"
              : "bg-[#FFF7ED] border-[#FED7AA] text-[#9A3412]"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-[#E7DDD1] rounded-xl p-6 text-sm text-[#6E5D52]">
          Loading settings…
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Shop profile & KHQR upload */}
          <form
            onSubmit={handleSave}
            className="lg:col-span-2 bg-white border border-[#E7DDD1] rounded-xl p-6 space-y-5"
          >
            <h2 className="font-[var(--font-display)] text-lg font-semibold text-[#231710]">
              Shop Details & Merchant KHQR
            </h2>

            <div>
              <label htmlFor="shop-name" className="block text-sm font-medium text-[#231710] mb-1">
                Shop title
              </label>
              <input
                id="shop-name"
                type="text"
                required
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D8CBBF] rounded-lg focus:border-[#2E5E4E] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="pickup-instructions"
                className="block text-sm font-medium text-[#231710] mb-1"
              >
                Pickup instructions
              </label>
              <textarea
                id="pickup-instructions"
                rows={3}
                value={pickupInstructions}
                onChange={(e) => setPickupInstructions(e.target.value)}
                placeholder="Street 240, Daun Penh, Phnom Penh. Show your order number at the counter."
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D8CBBF] rounded-lg focus:border-[#2E5E4E] focus:outline-none"
              />
              <p className="text-xs text-[#6E5D52] mt-1">
                Shown to Telegram customers during pickup review and in their ready-for-pickup
                notification.
              </p>
            </div>

            <div className="space-y-3 pt-2 border-t border-[#E7DDD1]">
              <div>
                <label
                  htmlFor="khqr-upload"
                  className="block text-sm font-medium text-[#231710] mb-1"
                >
                  Merchant KHQR image (JPEG or PNG, max 5 MB)
                </label>
                <input
                  id="khqr-upload"
                  type="file"
                  accept="image/jpeg,image/png"
                  onChange={handleKhqrFileChange}
                  className="block w-full text-sm text-[#6E5D52] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#F3ECE2] file:text-[#231710] hover:file:bg-[#E7DDD1]"
                />
              </div>

              <p className="text-xs text-[#6E5D52] leading-relaxed bg-[#FAF6F0] border border-[#E7DDD1] rounded-lg p-3.5">
                Stored privately in <code className="font-mono text-[#231710]">shop-assets</code>{" "}
                and sent to customers by the Telegram bot during paid checkout. Because this is a
                static merchant KHQR with manual amount entry,{" "}
                <span className="font-medium text-[#231710]">
                  staff must always compare each payment slip against the actual merchant payment
                  record
                </span>{" "}
                before approving.
              </p>

              <div className="max-w-xs">
                <p className="text-xs font-medium text-[#6E5D52] mb-1.5">Current KHQR preview</p>
                <div className="aspect-square w-56 rounded-lg border border-[#E7DDD1] bg-[#FAF6F0] overflow-hidden flex items-center justify-center">
                  {displayedQrSrc ? (
                    <img
                      src={displayedQrSrc}
                      alt="Merchant KHQR preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain p-2"
                    />
                  ) : (
                    <div className="text-center px-4 text-[#877569]">
                      <ImageOff className="w-6 h-6 mx-auto mb-1.5" />
                      <p className="text-xs">No KHQR uploaded yet</p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-[#2E5E4E] hover:bg-[#234B3E] rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                {saving ? "Saving settings…" : "Save settings"}
              </button>
            </div>
          </form>

          {/* Read-only integration health */}
          <aside className="bg-white border border-[#E7DDD1] rounded-xl p-6 space-y-5 self-start">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-[var(--font-display)] text-lg font-semibold text-[#231710]">
                Integration Status
              </h2>
              <button
                type="button"
                onClick={() => void loadSettingsAndHealth()}
                className="p-1.5 rounded-lg text-[#6E5D52] hover:bg-[#F3ECE2] hover:text-[#231710]"
                aria-label="Refresh integration status"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            <dl className="space-y-4 text-sm">
              <div>
                <dt className="text-xs text-[#6E5D52]">Latest owner summary sent</dt>
                <dd className="font-mono tabular-nums text-xs text-[#231710] mt-1">
                  {health?.latest_owner_summary_at
                    ? `${formatPhnomPenhDateTime(health.latest_owner_summary_at)} (${formatPhnomPenhDate(health.latest_owner_summary_date)})`
                    : "None sent yet"}
                </dd>
              </div>

              <div className="pt-3 border-t border-[#E7DDD1]">
                <dt className="text-xs text-[#6E5D52]">Failed notifications</dt>
                <dd
                  className={`font-mono tabular-nums text-xl font-semibold mt-1 ${
                    (health?.failed_notification_count ?? 0) > 0
                      ? "text-[#9A3412]"
                      : "text-[#2E5E4E]"
                  }`}
                >
                  {health?.failed_notification_count ?? 0}
                </dd>
              </div>

              <div className="pt-3 border-t border-[#E7DDD1]">
                <dt className="text-xs text-[#6E5D52]">Pending queue</dt>
                <dd className="font-mono tabular-nums text-base font-medium text-[#231710] mt-1">
                  {health?.pending_notification_count ?? 0}
                </dd>
              </div>

              {(health?.checkout_exception_count ?? 0) > 0 && (
                <div className="pt-3 border-t border-[#E7DDD1]">
                  <dt className="text-xs text-[#9A3412] font-medium">
                    Checkout exceptions queued/failed
                  </dt>
                  <dd className="font-mono tabular-nums text-base font-semibold text-[#9A3412] mt-1">
                    {health?.checkout_exception_count}
                  </dd>
                </div>
              )}
            </dl>

            <div className="pt-3 border-t border-[#E7DDD1] space-y-2">
              <button
                type="button"
                disabled={retrying || (health?.failed_notification_count ?? 0) === 0}
                onClick={() => void handleRetryNotifications()}
                className="w-full px-4 py-2.5 text-xs font-semibold text-white bg-[#2C1D15] hover:bg-[#3D291F] rounded-lg transition-colors disabled:opacity-45"
              >
                {retrying ? "Retrying failed deliveries…" : "Retry failed notifications"}
              </button>
              <p className="text-xs text-[#6E5D52]">
                Retries up to 20 eligible failed deliveries without replaying order or stamp
                changes. Bot tokens and secrets are never displayed here.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
