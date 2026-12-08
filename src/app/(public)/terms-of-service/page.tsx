import type { Metadata } from "next";
import { LegalDocument } from "@/components/legal/LegalDocument";
import { PLATFORM } from "@/lib/environments";
import { buildPageMetadata } from "@/lib/meta-seo";

export const metadata: Metadata = buildPageMetadata({
  title: `Terms of service | ${PLATFORM.fullName}`,
  description: `Terms for browsing ${PLATFORM.fullName} catalogues, prices, availability, and WhatsApp order inquiries.`,
  path: "/terms-of-service",
  keywords: ["terms of service", "tfrc terms", PLATFORM.fullName],
});

export default function TermsOfServicePage() {
  return <LegalDocument page="terms" />;
}
