import { WhatsAppOpsClient } from "@/components/admin/WhatsAppOpsClient";

export const dynamic = "force-dynamic";

export default function WhatsAppCustomersPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-display text-3xl text-primary">WhatsApp customers</h1>
        <p className="mt-1 max-w-2xl text-sm text-text-muted">
          Active sessions, support requests, privacy-conscious analytics, and automation readiness.
          Identifiers are HMAC customer keys — not raw phone numbers.
        </p>
      </div>
      <WhatsAppOpsClient />
    </div>
  );
}
