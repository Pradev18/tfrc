import { WhatsAppEligibilityClient } from "@/components/admin/WhatsAppEligibilityClient";

export const dynamic = "force-dynamic";

export default function WhatsAppEligibilityPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-display text-3xl text-primary">WhatsApp commerce review</h1>
        <p className="mt-1 max-w-2xl text-sm text-text-muted">
          Approve products individually, by catalogue, or across every catalogue. A catalogue approve
          selects every product in that catalogue, and products added later stay selected. WhatsApp
          still follows product policy before a product is offered.
        </p>
      </div>
      <WhatsAppEligibilityClient />
    </div>
  );
}
