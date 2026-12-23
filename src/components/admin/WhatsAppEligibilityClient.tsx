"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminErrorMessage, readAdminJson } from "@/lib/admin-fetch-json";

type ProductRow = {
  id: string;
  productId: string;
  sku: string;
  name: string;
  imageUrl: string | null;
  environment: { id: string; name: string; slug: string } | null;
  eligibilityStatus: string;
  needsReReview: boolean;
  policyBlocked: boolean;
  reviewedAt: string | null;
  reviewedBy: string | null;
  notes: string | null;
  eligibleForWhatsApp: boolean;
};

type Summary = {
  available: boolean;
  total: number;
  approved: number;
  restricted: number;
  unreviewed: number;
};

type CatalogueProgress = {
  id: string;
  name: string;
  slug: string;
  total: number;
  approved: number;
  restricted: number;
  unreviewed: number;
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function WhatsAppEligibilityClient() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [catalogues, setCatalogues] = useState<CatalogueProgress[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("UNREVIEWED");
  const [environmentId, setEnvironmentId] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadSeq = useRef(0);
  const productsRef = useRef<ProductRow[]>([]);
  const limit = 20;
  const busy = bulkBusy;

  productsRef.current = products;

  const loadSummary = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/whatsapp-eligibility?summary=1");
      const data = await readAdminJson(res, "Failed to load summary");
      if (!res.ok) return;
      setSummary(data.summary as Summary);
      setCatalogues((data.catalogues as CatalogueProgress[]) ?? []);
    } catch {
      /* keep page usable */
    }
  }, []);

  const loadProducts = useCallback(
    async (opts?: { quiet?: boolean }) => {
      const seq = ++loadSeq.current;
      const quiet = Boolean(opts?.quiet) && productsRef.current.length > 0;
      if (quiet) setRefreshing(true);
      else setLoading(true);
      setError(null);
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
        status,
      });
      if (q.trim()) params.set("q", q.trim());
      if (environmentId) params.set("environmentId", environmentId);
      try {
        const res = await fetch(`/api/admin/whatsapp-eligibility?${params}`);
        const data = await readAdminJson(res, "Failed to load products");
        if (seq !== loadSeq.current) return;
        if (!res.ok) {
          setError(adminErrorMessage(data, "Failed to load products"));
          if (!quiet) setProducts([]);
          return;
        }
        setProducts((data.products as ProductRow[]) ?? []);
        setTotal(typeof data.total === "number" ? data.total : 0);
        setSelected(new Set());
      } catch (err) {
        if (seq !== loadSeq.current) return;
        setError(err instanceof Error ? err.message : "Failed to load products");
        if (!quiet) setProducts([]);
      } finally {
        if (seq === loadSeq.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [page, q, status, environmentId]
  );

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      setPage(1);
      setQ(searchInput);
    }, 280);
    return () => window.clearTimeout(handle);
  }, [searchInput]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  function applyLocalStatus(next: "APPROVED" | "RESTRICTED" | "UNREVIEWED", ids: string[]) {
    const idSet = new Set(ids);
    setProducts((rows) =>
      rows.flatMap((row) => {
        if (!idSet.has(row.id)) return [row];
        if (status === "UNREVIEWED" && next !== "UNREVIEWED") return [];
        if (status === "APPROVED" && next !== "APPROVED") return [];
        if (status === "RESTRICTED" && next !== "RESTRICTED") return [];
        return [
          {
            ...row,
            eligibilityStatus: next,
            needsReReview: false,
            notes: notes.trim() || row.notes,
          },
        ];
      })
    );
    setSummary((current) => {
      if (!current) return current;
      const delta = { approved: 0, restricted: 0, unreviewed: 0 };
      for (const row of productsRef.current) {
        if (!idSet.has(row.id) || row.eligibilityStatus === next) continue;
        if (row.eligibilityStatus === "APPROVED") delta.approved -= 1;
        else if (row.eligibilityStatus === "RESTRICTED") delta.restricted -= 1;
        else delta.unreviewed -= 1;
        if (next === "APPROVED") delta.approved += 1;
        else if (next === "RESTRICTED") delta.restricted += 1;
        else delta.unreviewed += 1;
      }
      return {
        ...current,
        approved: Math.max(0, current.approved + delta.approved),
        restricted: Math.max(0, current.restricted + delta.restricted),
        unreviewed: Math.max(0, current.unreviewed + delta.unreviewed),
      };
    });
    setSelected(new Set());
  }

  async function applyStatus(next: "APPROVED" | "RESTRICTED" | "UNREVIEWED", ids: string[]) {
    if (ids.length === 0 || bulkBusy || actionBusy) return;
    setMessage(null);
    setError(null);
    setActionBusy(true);
    const previousProducts = productsRef.current;
    const previousSummary = summary;
    applyLocalStatus(next, ids);
    try {
      const res = await fetch("/api/admin/whatsapp-eligibility", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productIds: ids, status: next, notes: notes.trim() || null }),
      });
      const data = await readAdminJson(res, "Update failed");
      if (!res.ok) {
        setProducts(previousProducts);
        setSummary(previousSummary);
        setError(adminErrorMessage(data, "Update failed"));
        return;
      }
      const results = data.results as { skipped?: number } | undefined;
      const skipped = results?.skipped ?? 0;
      setMessage(
        skipped > 0
          ? `Updated with ${skipped} skipped (policy or inactive).`
          : `Updated ${ids.length} product(s) to ${next}.`
      );
      void Promise.all([loadSummary(), loadProducts({ quiet: true })]);
    } catch (err) {
      setProducts(previousProducts);
      setSummary(previousSummary);
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setActionBusy(false);
    }
  }

  async function patchApproveBatch(body: Record<string, unknown>) {
    let lastError = "Bulk approve failed";
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const res = await fetch("/api/admin/whatsapp-eligibility", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = await readAdminJson(res, "Bulk approve failed");
        if (res.ok) return data;
        lastError = adminErrorMessage(data, "Bulk approve failed");
        if (res.status < 500 && res.status !== 429) {
          throw new Error(lastError);
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : "Bulk approve failed";
        if (attempt === 3) throw new Error(lastError);
      }
      await sleep(700 * (attempt + 1));
    }
    throw new Error(lastError);
  }

  async function approveScope(scope: "catalogue" | "all", catalogueId?: string) {
    if (bulkBusy) return;
    const targetId = catalogueId || environmentId;
    if (scope === "catalogue" && !targetId) {
      setError("Select a catalogue first.");
      return;
    }
    const catalogueName =
      catalogues.find((catalogue) => catalogue.id === targetId)?.name ?? "this catalogue";
    const confirmed = window.confirm(
      scope === "all"
        ? "Approve every product in all catalogues? Products added later will stay selected."
        : `Approve every product in ${catalogueName}? Products added later will stay selected.`
    );
    if (!confirmed) return;

    setBulkBusy(true);
    setMessage(null);
    setError(null);
    setBulkProgress(scope === "all" ? "Approving all catalogues…" : `Approving ${catalogueName}…`);

    let cursor: string | null = null;
    let approved = 0;
    let alreadyApproved = 0;
    let processed = 0;
    let scopeTotal = 0;
    let finished = false;

    try {
      for (let batch = 0; batch < 200; batch += 1) {
        const data = await patchApproveBatch({
          action: scope === "all" ? "approve-all" : "approve-catalogue",
          status: "APPROVED",
          environmentId: scope === "catalogue" ? targetId : undefined,
          cursor,
          scopeTotal: scopeTotal || undefined,
          notes: notes.trim() || null,
        });
        approved += typeof data.approved === "number" ? data.approved : 0;
        alreadyApproved += typeof data.alreadyApproved === "number" ? data.alreadyApproved : 0;
        processed += typeof data.processed === "number" ? data.processed : 0;
        scopeTotal = typeof data.scopeTotal === "number" ? data.scopeTotal : scopeTotal;
        setBulkProgress(
          `Approving ${scope === "all" ? "all catalogues" : catalogueName}: ${Math.min(
            processed,
            scopeTotal || processed
          )} of ${scopeTotal || processed}`
        );
        if (data.done === true) {
          finished = true;
          break;
        }
        const nextCursor = typeof data.nextCursor === "string" ? data.nextCursor : null;
        if (!nextCursor || nextCursor === cursor) {
          throw new Error("Bulk approve stopped before every product was selected. Retry once.");
        }
        cursor = nextCursor;
      }

      if (!finished) {
        throw new Error("Bulk approve is still running. Click approve again to finish the remaining products.");
      }

      setMessage(
        `Approved ${approved} product(s). ${alreadyApproved} already approved. Every product in this selection is now approved.`
      );
      const scoped = catalogues.filter((catalogue) =>
        scope === "all" ? true : catalogue.id === targetId
      );
      const gainedUnreviewed = scoped.reduce((sum, catalogue) => sum + catalogue.unreviewed, 0);
      const gainedRestricted = scoped.reduce((sum, catalogue) => sum + catalogue.restricted, 0);
      setSummary((current) =>
        current
          ? {
              ...current,
              approved: current.approved + gainedUnreviewed + gainedRestricted,
              restricted: Math.max(0, current.restricted - gainedRestricted),
              unreviewed: Math.max(0, current.unreviewed - gainedUnreviewed),
            }
          : current
      );
      setCatalogues((rows) =>
        rows.map((catalogue) => {
          if (scope === "catalogue" && catalogue.id !== targetId) return catalogue;
          if (scope === "all" || catalogue.id === targetId) {
            return {
              ...catalogue,
              approved: catalogue.total,
              restricted: 0,
              unreviewed: 0,
            };
          }
          return catalogue;
        })
      );
      if (status === "UNREVIEWED") {
        setProducts([]);
        setTotal(0);
      }
      void Promise.all([loadSummary(), loadProducts({ quiet: true })]);
    } catch (err) {
      void Promise.all([loadSummary(), loadProducts({ quiet: true })]);
      setError(err instanceof Error ? err.message : "Bulk approve failed");
    } finally {
      setBulkBusy(false);
      setBulkProgress(null);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-6">
      {summary && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ["Inventory", summary.total],
            ["Approved", summary.approved],
            ["Unreviewed", summary.unreviewed],
            ["Restricted", summary.restricted],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-border bg-surface p-3 sm:p-4">
              <p className="text-xs uppercase tracking-wide text-text-muted">{label}</p>
              <p className="mt-1 text-xl font-semibold text-primary sm:text-2xl">{value}</p>
            </div>
          ))}
        </div>
      )}

      {summary && !summary.available && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          WhatsApp eligibility tables are not available in this database yet. Other admin pages remain
          usable.
        </p>
      )}

      <div className="rounded-xl border border-border bg-surface p-3 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-primary">Catalogue review progress</h2>
            <p className="mt-1 text-xs text-text-muted">
              Approve one catalogue, or approve every catalogue in one click. Later imports stay
              selected.
            </p>
          </div>
          <button
            type="button"
            className="btn-primary w-full sm:w-auto"
            disabled={busy || catalogues.length === 0}
            onClick={() => void approveScope("all")}
          >
            {bulkBusy ? "Approving…" : "Approve all catalogues"}
          </button>
        </div>
        {catalogues.length > 0 && (
          <ul className="mt-3 max-h-[28rem] divide-y divide-border overflow-y-auto text-sm">
            {catalogues.map((c) => (
              <li
                key={c.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="font-medium text-text">{c.name}</p>
                  <p className="text-xs text-text-muted sm:text-sm">
                    {c.approved}/{c.total} approved · {c.unreviewed} unreviewed · {c.restricted}{" "}
                    restricted
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary w-full px-3 py-2 text-xs sm:w-auto sm:py-1"
                  disabled={busy || c.total === 0}
                  onClick={() => void approveScope("catalogue", c.id)}
                >
                  Approve this catalogue
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-xl border border-border bg-surface p-3 sm:p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm sm:col-span-2 lg:col-span-1">
            Search
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="mt-1 w-full rounded-md border border-border px-3 py-2"
              placeholder="Name, item code, SKU"
            />
          </label>
          <label className="text-sm">
            Status
            <select
              value={status}
              onChange={(e) => {
                setPage(1);
                setStatus(e.target.value);
              }}
              className="mt-1 block w-full rounded-md border border-border px-3 py-2"
            >
              <option value="ALL">All</option>
              <option value="UNREVIEWED">Unreviewed</option>
              <option value="APPROVED">Approved</option>
              <option value="RESTRICTED">Restricted</option>
              <option value="NEEDS_REREVIEW">Needs re-review</option>
            </select>
          </label>
          <label className="text-sm">
            Catalogue
            <select
              value={environmentId}
              onChange={(e) => {
                setPage(1);
                setEnvironmentId(e.target.value);
              }}
              className="mt-1 block w-full rounded-md border border-border px-3 py-2"
            >
              <option value="">All catalogues</option>
              {catalogues.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="mt-3 block text-sm">
          Review notes (optional)
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="mt-1 w-full rounded-md border border-border px-3 py-2"
            placeholder="Reason for approve / restrict / reset"
          />
        </label>

        <div className="mt-3 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
          <button
            type="button"
            className="btn-primary w-full sm:w-auto"
            onClick={() => void applyStatus("APPROVED", [...selected])}
            disabled={selected.size === 0 || busy || actionBusy}
          >
            Approve selected
          </button>
          <button
            type="button"
            className="btn-secondary w-full sm:w-auto"
            onClick={() => void applyStatus("RESTRICTED", [...selected])}
            disabled={selected.size === 0 || busy || actionBusy}
          >
            Restrict selected
          </button>
          <button
            type="button"
            className="btn-secondary w-full sm:w-auto"
            onClick={() => void applyStatus("UNREVIEWED", [...selected])}
            disabled={selected.size === 0 || busy || actionBusy}
          >
            Reset selected
          </button>
          <button
            type="button"
            className="btn-primary w-full sm:w-auto"
            disabled={!environmentId || busy}
            onClick={() => void approveScope("catalogue")}
          >
            Approve this catalogue
          </button>
          <button
            type="button"
            className="btn-secondary w-full sm:w-auto"
            disabled={busy || catalogues.length === 0}
            onClick={() => void approveScope("all")}
          >
            Approve all catalogues
          </button>
        </div>

        {bulkProgress && <p className="mt-3 text-sm text-primary">{bulkProgress}</p>}
        {refreshing && !bulkProgress && (
          <p className="mt-3 text-sm text-text-muted">Updating the list…</p>
        )}
        {message && <p className="mt-3 text-sm text-primary">{message}</p>}
        {error && <p className="mt-3 text-sm text-error">{error}</p>}

        <div className="mt-4 space-y-3 lg:hidden">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={products.length > 0 && selected.size === products.length}
              onChange={(e) => {
                setSelected(e.target.checked ? new Set(products.map((p) => p.id)) : new Set());
              }}
            />
            Select this page
          </label>
          {loading && products.length === 0 && (
            <p className="py-6 text-sm text-text-muted">Loading…</p>
          )}
          {!loading && products.length === 0 && (
            <p className="py-6 text-sm text-text-muted">No products match these filters.</p>
          )}
          {products.map((p) => (
            <article key={p.id} className="rounded-lg border border-border p-3">
              <div className="flex gap-3">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={selected.has(p.id)}
                  onChange={(e) => {
                    const next = new Set(selected);
                    if (e.target.checked) next.add(p.id);
                    else next.delete(p.id);
                    setSelected(next);
                  }}
                />
                {p.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.imageUrl} alt="" className="h-12 w-12 rounded object-cover" />
                ) : (
                  <div className="h-12 w-12 rounded bg-surface-muted" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-text">{p.name}</p>
                  <p className="text-xs text-text-muted">
                    {p.productId} · {p.sku}
                  </p>
                  <p className="text-xs text-text-muted">{p.environment?.name ?? "—"}</p>
                  <p className="mt-1 text-xs">{p.eligibilityStatus}</p>
                  {p.policyBlocked && (
                    <p className="text-xs text-error">Policy block — WhatsApp still withholds this product</p>
                  )}
                  {p.needsReReview && (
                    <p className="text-xs text-amber-700">Content changed — re-review required</p>
                  )}
                </div>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <button
                  type="button"
                  className="btn-secondary px-2 py-2 text-xs"
                  disabled={p.policyBlocked || busy || actionBusy}
                  onClick={() => void applyStatus("APPROVED", [p.id])}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="btn-secondary px-2 py-2 text-xs"
                  disabled={busy || actionBusy}
                  onClick={() => void applyStatus("RESTRICTED", [p.id])}
                >
                  Restrict
                </button>
                <button
                  type="button"
                  className="btn-secondary px-2 py-2 text-xs"
                  disabled={busy || actionBusy}
                  onClick={() => void applyStatus("UNREVIEWED", [p.id])}
                >
                  Reset
                </button>
              </div>
            </article>
          ))}
        </div>

        <div className="mt-4 hidden overflow-x-auto lg:block">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-surface-muted text-xs uppercase text-text-muted">
              <tr>
                <th className="px-2 py-2">
                  <input
                    type="checkbox"
                    checked={products.length > 0 && selected.size === products.length}
                    onChange={(e) => {
                      setSelected(
                        e.target.checked ? new Set(products.map((p) => p.id)) : new Set()
                      );
                    }}
                  />
                </th>
                <th className="px-2 py-2">Product</th>
                <th className="px-2 py-2">Catalogue</th>
                <th className="px-2 py-2">Status</th>
                <th className="px-2 py-2">Review</th>
                <th className="px-2 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && products.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-2 py-6 text-text-muted">
                    Loading…
                  </td>
                </tr>
              )}
              {!loading && products.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-2 py-6 text-text-muted">
                    No products match these filters.
                  </td>
                </tr>
              )}
              {products.map((p) => (
                <tr key={p.id} className="border-t border-border">
                  <td className="px-2 py-2 align-top">
                    <input
                      type="checkbox"
                      checked={selected.has(p.id)}
                      onChange={(e) => {
                        const next = new Set(selected);
                        if (e.target.checked) next.add(p.id);
                        else next.delete(p.id);
                        setSelected(next);
                      }}
                    />
                  </td>
                  <td className="px-2 py-2 align-top">
                    <div className="flex gap-3">
                      {p.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={p.imageUrl}
                          alt=""
                          className="h-12 w-12 rounded object-cover"
                        />
                      ) : (
                        <div className="h-12 w-12 rounded bg-surface-muted" />
                      )}
                      <div>
                        <p className="font-medium text-text">{p.name}</p>
                        <p className="text-xs text-text-muted">
                          {p.productId} · {p.sku}
                        </p>
                        {p.policyBlocked && (
                          <p className="text-xs text-error">
                            Policy block — WhatsApp still withholds this product
                          </p>
                        )}
                        {p.needsReReview && (
                          <p className="text-xs text-amber-700">Content changed — re-review required</p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-2 align-top text-text-muted">
                    {p.environment?.name ?? "—"}
                  </td>
                  <td className="px-2 py-2 align-top">{p.eligibilityStatus}</td>
                  <td className="px-2 py-2 align-top text-xs text-text-muted">
                    {p.reviewedBy ?? "—"}
                    {p.reviewedAt ? (
                      <>
                        <br />
                        {new Date(p.reviewedAt).toLocaleString()}
                      </>
                    ) : null}
                    {p.notes ? (
                      <>
                        <br />
                        {p.notes}
                      </>
                    ) : null}
                  </td>
                  <td className="px-2 py-2 align-top">
                    <div className="flex flex-col gap-1">
                      <button
                        type="button"
                        className="text-left text-xs text-primary hover:underline"
                        disabled={p.policyBlocked || busy || actionBusy}
                        onClick={() => void applyStatus("APPROVED", [p.id])}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="text-left text-xs text-primary hover:underline"
                        disabled={busy || actionBusy}
                        onClick={() => void applyStatus("RESTRICTED", [p.id])}
                      >
                        Restrict
                      </button>
                      <button
                        type="button"
                        className="text-left text-xs text-primary hover:underline"
                        disabled={busy || actionBusy}
                        onClick={() => void applyStatus("UNREVIEWED", [p.id])}
                      >
                        Reset
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <span className="text-text-muted">
            Page {page} of {totalPages} · {total} products
          </span>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <button
              type="button"
              className="btn-secondary"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
