"use client";

import { useCallback, useEffect, useState } from "react";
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

export function WhatsAppEligibilityClient() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [catalogues, setCatalogues] = useState<CatalogueProgress[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("UNREVIEWED");
  const [environmentId, setEnvironmentId] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const limit = 20;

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

  const loadProducts = useCallback(async () => {
    setLoading(true);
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
      setLoading(false);
      if (!res.ok) {
        setError(adminErrorMessage(data, "Failed to load products"));
        setProducts([]);
        return;
      }
      setProducts((data.products as ProductRow[]) ?? []);
      setTotal(typeof data.total === "number" ? data.total : 0);
      setSelected(new Set());
    } catch (err) {
      setLoading(false);
      setError(err instanceof Error ? err.message : "Failed to load products");
      setProducts([]);
    }
  }, [page, q, status, environmentId]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  async function applyStatus(next: "APPROVED" | "RESTRICTED" | "UNREVIEWED", ids: string[]) {
    if (ids.length === 0) return;
    setMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/admin/whatsapp-eligibility", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productIds: ids, status: next, notes: notes.trim() || null }),
      });
      const data = await readAdminJson(res, "Update failed");
      if (!res.ok) {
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
      await Promise.all([loadSummary(), loadProducts()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-6">
      {summary && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Inventory", summary.total],
            ["Approved", summary.approved],
            ["Unreviewed", summary.unreviewed],
            ["Restricted", summary.restricted],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-border bg-surface p-4">
              <p className="text-xs uppercase tracking-wide text-text-muted">{label}</p>
              <p className="mt-1 text-2xl font-semibold text-primary">{value}</p>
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

      {catalogues.length > 0 && (
        <div className="rounded-xl border border-border bg-surface p-4">
          <h2 className="text-sm font-semibold text-primary">Catalogue review progress</h2>
          <ul className="mt-3 divide-y divide-border text-sm">
            {catalogues.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{c.name}</span>
                <span className="text-text-muted">
                  {c.approved}/{c.total} approved · {c.unreviewed} unreviewed · {c.restricted}{" "}
                  restricted
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-xl border border-border bg-surface p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <label className="flex-1 text-sm">
            Search
            <input
              value={q}
              onChange={(e) => {
                setPage(1);
                setQ(e.target.value);
              }}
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

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-primary"
            onClick={() => void applyStatus("APPROVED", [...selected])}
            disabled={selected.size === 0}
          >
            Approve selected
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void applyStatus("RESTRICTED", [...selected])}
            disabled={selected.size === 0}
          >
            Restrict selected
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void applyStatus("UNREVIEWED", [...selected])}
            disabled={selected.size === 0}
          >
            Reset selected
          </button>
        </div>

        {message && <p className="mt-3 text-sm text-primary">{message}</p>}
        {error && <p className="mt-3 text-sm text-error">{error}</p>}

        <div className="mt-4 overflow-x-auto">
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
              {loading && (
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
                          <p className="text-xs text-error">Policy block — cannot approve</p>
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
                        disabled={p.policyBlocked}
                        onClick={() => void applyStatus("APPROVED", [p.id])}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="text-left text-xs text-primary hover:underline"
                        onClick={() => void applyStatus("RESTRICTED", [p.id])}
                      >
                        Restrict
                      </button>
                      <button
                        type="button"
                        className="text-left text-xs text-primary hover:underline"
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

        <div className="mt-4 flex items-center justify-between text-sm">
          <span className="text-text-muted">
            Page {page} of {totalPages} · {total} products
          </span>
          <div className="flex gap-2">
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
