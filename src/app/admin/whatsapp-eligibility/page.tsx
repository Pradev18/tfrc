import { WhatsAppEligibilityClient } from "@/components/admin/WhatsAppEligibilityClient";

export const dynamic = "force-dynamic";

export default function WhatsAppEligibilityPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-display text-3xl text-primary">WhatsApp commerce review</h1>
        <p className="mt-1 max-w-2xl text-sm text-text-muted">
          Approve products individually, by catalogue, or across every catalogue. Missing review rows
          stay unreviewed until approved. Policy-blocked and restricted products stay blocked.
        </p>
      </div>
      <WhatsAppEligibilityClient />
    </div>
  );
}
