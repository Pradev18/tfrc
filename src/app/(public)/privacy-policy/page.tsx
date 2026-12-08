import type { Metadata } from "next";
import { LegalDocument } from "@/components/legal/LegalDocument";
import { PLATFORM } from "@/lib/environments";
import { buildPageMetadata } from "@/lib/meta-seo";

export const metadata: Metadata = buildPageMetadata({
  title: `Privacy policy | ${PLATFORM.fullName}`,
  description: `How ${PLATFORM.fullName} handles catalogue visits, WhatsApp inquiries, contact details, and Meta WhatsApp processing.`,
  path: "/privacy-policy",
  keywords: ["privacy policy", "tfrc privacy", PLATFORM.fullName],
});

export default function PrivacyPolicyPage() {
  return <LegalDocument page="privacy" />;
}
