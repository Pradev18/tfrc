import { WhatsAppEligibilityClient } from "@/components/admin/WhatsAppEligibilityClient";

export const dynamic = "force-dynamic";

export default function WhatsAppEligibilityPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-display text-3xl text-primary">WhatsApp commerce review</h1>
        <p className="mt-1 max-w-2xl text-sm text-text-muted">
          Approve products individually or in small batches before they appear in WhatsApp. Missing
          review rows stay unreviewed. Policy-blocked products cannot be approved. Never approve the
          full inventory blindly.
        </p>
      </div>
      <WhatsAppEligibilityClient />
    </div>
  );
}
