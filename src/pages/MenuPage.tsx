import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { ImageOff, Plus } from "lucide-react";
import {
  fetchMenuItems,
  getPublicMenuPhotoUrl,
  saveMenuItem,
  toggleMenuItemAvailability,
  uploadMenuPhoto,
  validateImageUpload,
} from "../lib/api";
import { formatUsd, parseUsdToCents } from "../lib/format";
import type { MenuItem } from "../lib/types";

interface MenuFormState {
  id?: string;
  name: string;
  description: string;
  priceUsd: string;
  photoPath: string | null;
  isAvailable: boolean;
}

const EMPTY_FORM: MenuFormState = {
  name: "",
  description: "",
  priceUsd: "",
  photoPath: null,
  isAvailable: false,
};

export function MenuPage() {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(
    null,
  );
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<MenuFormState>(EMPTY_FORM);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadMenu = useCallback(async () => {
    setError(null);
    try {
      const data = await fetchMenuItems();
      setItems(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load menu items.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMenu();
  }, [loadMenu]);

  useEffect(() => {
    return () => {
      if (localPreviewUrl) {
        URL.revokeObjectURL(localPreviewUrl);
      }
    };
  }, [localPreviewUrl]);

  const openAddForm = () => {
    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    setLocalPreviewUrl(null);
    setSelectedFile(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditForm = (item: MenuItem) => {
    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    setLocalPreviewUrl(null);
    setSelectedFile(null);
    setForm({
      id: item.id,
      name: item.name,
      description: item.description,
      priceUsd: (item.price_cents / 100).toFixed(2),
      photoPath: item.photo_path,
      isAvailable: item.is_available,
    });
    setFormError(null);
    setFormOpen(true);
  };

  const closeForm = () => {
    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    setLocalPreviewUrl(null);
    setSelectedFile(null);
    setFormError(null);
    setFormOpen(false);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setFormError(null);
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
      setLocalPreviewUrl(null);
      return;
    }

    const validationErr = validateImageUpload(file);
    if (validationErr) {
      setFormError(validationErr);
      e.target.value = "";
      return;
    }

    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    setSelectedFile(file);
    setLocalPreviewUrl(URL.createObjectURL(file));
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFeedback(null);

    const trimmedName = form.name.trim();
    if (!trimmedName) {
      setFormError("Drink name is required.");
      return;
    }

    const priceCents = parseUsdToCents(form.priceUsd);
    if (priceCents === null) {
      setFormError("Enter a valid positive USD price (for example, 2.50).");
      return;
    }

    const hasPhoto = Boolean(selectedFile || form.photoPath);
    if (form.isAvailable && !hasPhoto) {
      setFormError("Upload a JPEG or PNG photo before making this drink available.");
      return;
    }

    setSaving(true);
    try {
      let photoPath = form.photoPath;
      if (selectedFile) {
        photoPath = await uploadMenuPhoto(selectedFile);
      }

      const saved = await saveMenuItem({
        id: form.id,
        name: trimmedName,
        description: form.description,
        price_cents: priceCents,
        photo_path: photoPath,
        is_available: form.isAvailable,
      });

      await loadMenu();
      closeForm();
      setFeedback({
        kind: "success",
        text: form.id
          ? `Updated "${saved.name}". Historical orders keep their original price and name snapshots.`
          : `Added "${saved.name}" to the menu.`,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save menu item.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAvailable = async (item: MenuItem) => {
    setFeedback(null);
    if (!item.is_available && !item.photo_path) {
      setFeedback({
        kind: "error",
        text: `Upload a photo for "${item.name}" before making it available.`,
      });
      return;
    }

    setTogglingId(item.id);
    try {
      const updated = await toggleMenuItemAvailability(item.id, !item.is_available);
      setItems((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      setFeedback({
        kind: "success",
        text: updated.is_available
          ? `"${updated.name}" is now available on the Telegram bot menu.`
          : `"${updated.name}" is now marked sold out and hidden from the next bot menu render.`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to update availability.",
      });
    } finally {
      setTogglingId(null);
    }
  };

  const previewImageSrc = localPreviewUrl ?? getPublicMenuPhotoUrl(form.photoPath);
  const canMakeAvailable = Boolean(selectedFile || form.photoPath);

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E7DDD1] pb-5">
        <div>
          <p className="text-xs font-medium text-[#6E5D52]">Catalog Management</p>
          <h1 className="font-[var(--font-display)] text-2xl sm:text-3xl font-semibold text-[#231710] mt-1">
            Menu
          </h1>
          <p className="text-sm text-[#6E5D52] mt-1">
            Retire drinks by turning availability off. Past orders always preserve their original snapshots.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddForm}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#2E5E4E] hover:bg-[#234B3E] rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Add drink</span>
        </button>
      </header>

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
              void loadMenu();
            }}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#9A3412] rounded-lg whitespace-nowrap"
          >
            Retry
          </button>
        </div>
      )}

      {formOpen && (
        <section className="bg-white border border-[#E7DDD1] rounded-xl p-6">
          <div className="flex items-center justify-between gap-4 mb-5">
            <h2 className="font-[var(--font-display)] text-xl font-semibold text-[#231710]">
              {form.id ? "Edit drink" : "Add new drink"}
            </h2>
            <button
              type="button"
              onClick={closeForm}
              className="text-sm text-[#6E5D52] hover:text-[#231710] font-medium"
            >
              Cancel
            </button>
          </div>

          <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-4">
              <div>
                <label htmlFor="menu-name" className="block text-sm font-medium text-[#231710] mb-1">
                  Drink name
                </label>
                <input
                  id="menu-name"
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="Iced Palm Sugar Latte"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D8CBBF] rounded-lg focus:border-[#2E5E4E] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="menu-description"
                  className="block text-sm font-medium text-[#231710] mb-1"
                >
                  Description
                </label>
                <textarea
                  id="menu-description"
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="Double espresso with Kampong Speu palm sugar and fresh milk."
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D8CBBF] rounded-lg focus:border-[#2E5E4E] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="menu-price"
                    className="block text-sm font-medium text-[#231710] mb-1"
                  >
                    Price (USD)
                  </label>
                  <input
                    id="menu-price"
                    type="text"
                    inputMode="decimal"
                    required
                    value={form.priceUsd}
                    onChange={(e) => setForm((prev) => ({ ...prev, priceUsd: e.target.value }))}
                    placeholder="2.50"
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-[#D8CBBF] rounded-lg focus:border-[#2E5E4E] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="menu-photo"
                    className="block text-sm font-medium text-[#231710] mb-1"
                  >
                    Photo (JPEG or PNG, max 5 MB)
                  </label>
                  <input
                    id="menu-photo"
                    type="file"
                    accept="image/jpeg,image/png"
                    onChange={handleFileChange}
                    className="block w-full text-sm text-[#6E5D52] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#F3ECE2] file:text-[#231710] hover:file:bg-[#E7DDD1]"
                  />
                </div>
              </div>

              <div className="pt-1">
                <label className="inline-flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isAvailable}
                    disabled={!canMakeAvailable}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, isAvailable: e.target.checked }))
                    }
                    className="mt-0.5 h-4 w-4 rounded border-[#D8CBBF] accent-[#2E5E4E]"
                  />
                  <span className="text-sm text-[#231710]">
                    Available to order on Telegram
                    {!canMakeAvailable && (
                      <span className="block text-xs text-[#6E5D52]">
                        Upload a drink photo first to enable availability.
                      </span>
                    )}
                  </span>
                </label>
              </div>

              {formError && (
                <p
                  role="alert"
                  className="text-sm text-[#9A3412] bg-[#FFF7ED] border border-[#FED7AA] rounded-lg px-3.5 py-2.5"
                >
                  {formError}
                </p>
              )}

              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2.5 text-sm font-semibold text-white bg-[#2E5E4E] hover:bg-[#234B3E] rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  {saving ? "Saving…" : form.id ? "Save changes" : "Create drink"}
                </button>
                <button
                  type="button"
                  onClick={closeForm}
                  disabled={saving}
                  className="px-4 py-2.5 text-sm font-medium text-[#231710] bg-[#F3ECE2] hover:bg-[#E7DDD1] rounded-lg transition-colors whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-[#6E5D52]">Photo preview</p>
              <div className="aspect-[4/3] w-full rounded-lg border border-[#E7DDD1] bg-[#FAF6F0] overflow-hidden flex items-center justify-center">
                {previewImageSrc ? (
                  <img
                    src={previewImageSrc}
                    alt={form.name || "Drink preview"}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-center px-4 text-[#877569]">
                    <ImageOff className="w-6 h-6 mx-auto mb-1.5" />
                    <p className="text-xs">No photo uploaded yet</p>
                  </div>
                )}
              </div>
            </div>
          </form>
        </section>
      )}

      {/* Menu items list */}
      <section className="bg-white border border-[#E7DDD1] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-[#6E5D52]">Loading menu…</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-base font-semibold text-[#231710]">No drinks in the menu yet</p>
            <p className="text-sm text-[#6E5D52] max-w-md mx-auto">
              Add your first real drink with a JPEG or PNG photo and USD price so customers can
              browse and order it in Telegram.
            </p>
            <button
              type="button"
              onClick={openAddForm}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#2E5E4E] hover:bg-[#234B3E] rounded-lg transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Add your first drink</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#E7DDD1]">
            {items.map((item) => {
              const photoUrl = getPublicMenuPhotoUrl(item.photo_path);
              const isToggling = togglingId === item.id;
              return (
                <div
                  key={item.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-4 min-w-0">
                    <div className="w-20 h-16 rounded-lg border border-[#E7DDD1] bg-[#FAF6F0] overflow-hidden shrink-0 flex items-center justify-center">
                      {photoUrl ? (
                        <img
                          src={photoUrl}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageOff className="w-5 h-5 text-[#877569]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-[#231710] truncate">{item.name}</p>
                      {item.description && (
                        <p className="text-xs text-[#6E5D52] mt-0.5 line-clamp-2">
                          {item.description}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E5D52] mt-1.5">
                        <span className="font-mono tabular-nums font-medium text-[#231710]">
                          {formatUsd(item.price_cents)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            item.is_available
                              ? "font-medium text-[#2E5E4E]"
                              : "font-medium text-[#877569]"
                          }
                        >
                          {item.is_available ? "Available" : "Sold out"}
                        </span>
                        {!item.photo_path && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#9A3412]">Photo required</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      disabled={isToggling || (!item.is_available && !item.photo_path)}
                      onClick={() => void handleToggleAvailable(item)}
                      className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap disabled:opacity-50 ${
                        item.is_available
                          ? "border-[#D8CBBF] bg-[#FAF6F0] text-[#231710] hover:bg-[#F3ECE2]"
                          : "border-[#2E5E4E] bg-[#2E5E4E] text-white hover:bg-[#234B3E]"
                      }`}
                    >
                      {isToggling
                        ? "Updating…"
                        : item.is_available
                          ? "Mark sold out"
                          : "Make available"}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(item)}
                      className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#D8CBBF] bg-white text-[#231710] hover:bg-[#F3ECE2] transition-colors whitespace-nowrap"
                    >
                      Edit
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
