import { listCampaignDraftPlaceholders, buildClickToWhatsAppUrl } from "@/lib/whatsapp-cloud/acquisition";

export const dynamic = "force-dynamic";

export default function WhatsAppMarketingPage() {
  const drafts = listCampaignDraftPlaceholders();
  const exampleLink = buildClickToWhatsAppUrl({
    phoneE164Digits: process.env.NEXT_PUBLIC_WHATSAPP_CLICK_NUMBER || "15556428644",
    text: "Hi TFRC Wholesale",
    utmSource: "website",
    utmCampaign: "click_to_whatsapp",
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-display text-3xl text-primary">WhatsApp marketing (prep)</h1>
        <p className="mt-1 max-w-2xl text-sm text-text-muted">
          Permission-based preparation only. Live campaign dispatch is disabled until Meta template
          approval, explicit marketing opt-in, production number integration, and owner approval.
        </p>
      </div>

      <section className="rounded-xl border border-border bg-surface p-4 text-sm space-y-2">
        <h2 className="font-semibold text-primary">Click-to-WhatsApp entry</h2>
        <p className="text-text-muted">
          Example link (uses test/placeholder number until production activation):
        </p>
        <code className="block break-all rounded bg-black/5 p-2 text-xs">{exampleLink}</code>
        <p className="text-text-muted">
          QR codes should encode the same URL with campaign attribution. Do not publish the production
          business number until registration and verification are complete.
        </p>
      </section>

      <section className="rounded-xl border border-border bg-surface p-4 text-sm space-y-2">
        <h2 className="font-semibold text-primary">Consent rules</h2>
        <ul className="list-disc pl-5 text-text-muted space-y-1">
          <li>Marketing opt-in must be explicit (never inferred from shopping or inquiries).</li>
          <li>Consent stores source, timestamp, and scope.</li>
          <li>STOP / unsubscribe / إلغاء / وقف opts out of marketing only.</li>
          <li>Opted-out customers remain eligible for service replies inside the messaging window.</li>
          <li>Abandoned-cart recovery stays disabled by default.</li>
        </ul>
      </section>

      <section>
        <h2 className="font-semibold text-primary mb-2">Campaign drafts</h2>
        <ul className="space-y-3">
          {drafts.map((draft) => (
            <li key={draft.id} className="rounded-xl border border-border bg-surface p-4 text-sm">
              <p className="font-semibold text-primary">{draft.name}</p>
              <p className="text-text-muted">Status: {draft.status}</p>
              <p className="text-text-muted">Segment: {draft.segment}</p>
              <p className="text-text-muted">Template: {draft.templateName}</p>
              <p className="mt-2">{draft.notes}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
