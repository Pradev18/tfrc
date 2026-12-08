"use client";

import { useCallback, useEffect, useState } from "react";
import { adminErrorMessage, readAdminJson } from "@/lib/admin-fetch-json";

type CustomerRow = {
  customerKey: string;
  customerKeyPrefix: string;
  locale: string;
  screen: string;
  humanTakeover: boolean;
  updatedAt: string;
  cartItemCount: number;
  supportStatus: string | null;
};

type SupportRow = {
  id: string;
  customerKey: string;
  status: string;
  locale: string;
  createdAt: string;
};

export function WhatsAppOpsClient() {
  const [tab, setTab] = useState<"customers" | "support" | "analytics" | "readiness" | "consent">(
    "customers"
  );
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [support, setSupport] = useState<SupportRow[]>([]);
  const [analytics, setAnalytics] = useState<Record<string, unknown> | null>(null);
  const [readiness, setReadiness] = useState<Record<string, unknown> | null>(null);
  const [consents, setConsents] = useState<Array<Record<string, unknown>>>([]);
  const [context, setContext] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [staffDraft, setStaffDraft] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/admin/whatsapp-ops?view=${tab}`);
      const data = await readAdminJson(res, "Failed to load");
      if (!res.ok) {
        setError(adminErrorMessage(data, "Failed to load"));
        return;
      }
      if (tab === "customers") setCustomers((data.customers as CustomerRow[]) ?? []);
      if (tab === "support") setSupport((data.requests as SupportRow[]) ?? []);
      if (tab === "analytics") setAnalytics((data.summary as Record<string, unknown>) ?? null);
      if (tab === "readiness") setReadiness((data.readiness as Record<string, unknown>) ?? null);
      if (tab === "consent") setConsents((data.consents as Array<Record<string, unknown>>) ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load");
    }
  }, [tab]);

  useEffect(() => {
    void load();
  }, [load]);

  async function patch(body: Record<string, unknown>) {
    const res = await fetch("/api/admin/whatsapp-ops", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await readAdminJson(res, "Update failed");
    if (!res.ok) {
      setError(adminErrorMessage(data, "Update failed"));
      return;
    }
    await load();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(["customers", "support", "analytics", "consent", "readiness"] as const).map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-md px-3 py-1.5 text-sm ${
              tab === id ? "bg-primary text-white" : "border border-border"
            }`}
          >
            {id}
          </button>
        ))}
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}

      {tab === "customers" && (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="min-w-full text-sm">
            <thead className="bg-surface text-left text-text-muted">
              <tr>
                <th className="p-2">Customer</th>
                <th className="p-2">Locale</th>
                <th className="p-2">Screen</th>
                <th className="p-2">Cart</th>
                <th className="p-2">Support</th>
                <th className="p-2">Takeover</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((row) => (
                <tr key={row.customerKey} className="border-t border-border">
                  <td className="p-2 font-mono text-xs">{row.customerKeyPrefix}</td>
                  <td className="p-2">{row.locale}</td>
                  <td className="p-2">{row.screen}</td>
                  <td className="p-2">{row.cartItemCount}</td>
                  <td className="p-2">{row.supportStatus ?? "—"}</td>
                  <td className="p-2">
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        className="rounded border border-border px-2 py-1 text-xs"
                        onClick={() =>
                          void patch({
                            action: "human_takeover",
                            customerKey: row.customerKey,
                            active: !row.humanTakeover,
                          })
                        }
                      >
                        {row.humanTakeover ? "Resume bot" : "Take over"}
                      </button>
                      <button
                        type="button"
                        className="rounded border border-border px-2 py-1 text-xs"
                        onClick={async () => {
                          const res = await fetch(
                            `/api/admin/whatsapp-ops?view=context&customerKey=${encodeURIComponent(row.customerKey)}`
                          );
                          const data = await readAdminJson(res, "Failed to load context");
                          if (res.ok) setContext(data.context as Record<string, unknown>);
                        }}
                      >
                        Context
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {customers.length === 0 && (
            <p className="p-4 text-sm text-text-muted">No active WhatsApp sessions found.</p>
          )}
          {context && (
            <pre className="mt-3 max-h-64 overflow-auto rounded border border-border bg-black/5 p-3 text-xs">
              {JSON.stringify(context, null, 2)}
            </pre>
          )}
        </div>
      )}

      {tab === "support" && (
        <ul className="space-y-2">
          {support.map((row) => (
            <li key={row.id} className="rounded-xl border border-border p-3 text-sm">
              <p className="font-mono text-xs">{row.customerKey.slice(0, 12)}…</p>
              <p>
                {row.status} · {row.locale}
              </p>
              <div className="mt-2 flex gap-2">
                {(["ACTIVE", "RESOLVED"] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    className="rounded border border-border px-2 py-1 text-xs"
                    onClick={() => void patch({ action: "support_status", id: row.id, status })}
                  >
                    Mark {status}
                  </button>
                ))}
              </div>
            </li>
          ))}
          {support.length === 0 && <p className="text-sm text-text-muted">No support requests.</p>}
        </ul>
      )}

      {tab === "analytics" && analytics && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(analytics)
            .filter(([key]) => key !== "inquiryConversionNote" && key !== "available")
            .map(([key, value]) => (
              <div key={key} className="rounded-xl border border-border p-3">
                <p className="text-xs uppercase text-text-muted">{key}</p>
                <p className="text-xl font-semibold">{String(value)}</p>
              </div>
            ))}
          {"inquiryConversionNote" in analytics && (
            <p className="sm:col-span-2 lg:col-span-3 text-sm text-text-muted">
              {String(analytics.inquiryConversionNote)}
            </p>
          )}
        </div>
      )}

      {tab === "consent" && (
        <ul className="space-y-2 text-sm">
          {consents.map((row, index) => (
            <li key={index} className="rounded-xl border border-border p-3">
              <p className="font-mono text-xs">{String(row.customerKeyPrefix)}</p>
              <p>
                optedIn={String(row.optedIn)} · scope={String(row.scope)} · source=
                {String(row.source ?? "—")}
              </p>
            </li>
          ))}
          {consents.length === 0 && <p className="text-text-muted">No consent records yet.</p>}
        </ul>
      )}

      {tab === "readiness" && readiness && (
        <dl className="grid gap-2 sm:grid-cols-2 text-sm">
          {Object.entries(readiness).map(([key, value]) => (
            <div key={key} className="rounded border border-border px-3 py-2">
              <dt className="text-text-muted">{key}</dt>
              <dd className="font-medium">{String(value)}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="rounded-xl border border-border p-4 text-sm space-y-2">
        <h3 className="font-semibold">Staff reply draft (Cloud API)</h3>
        <p className="text-text-muted text-xs">
          Live Graph sends stay disabled unless `WA_BOT_STAFF_MESSAGING_ENABLED=true` after production
          approval. Prefer the business WhatsApp app for real customer replies today.
        </p>
        <textarea
          className="w-full rounded border border-border p-2"
          rows={3}
          value={staffDraft}
          onChange={(e) => setStaffDraft(e.target.value)}
          placeholder="Draft staff message…"
        />
        <button
          type="button"
          className="rounded border border-border px-3 py-1.5 text-xs"
          onClick={() => void patch({ action: "staff_reply_draft", text: staffDraft })}
        >
          Validate draft (mock only)
        </button>
      </div>
      <p className="text-xs text-text-muted">Secrets and raw phone numbers are never shown here.</p>
    </div>
  );
}
