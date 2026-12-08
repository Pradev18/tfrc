import type { Metadata } from "next";
import { LegalDocument } from "@/components/legal/LegalDocument";
import { PLATFORM } from "@/lib/environments";
import { buildPageMetadata } from "@/lib/meta-seo";

export const metadata: Metadata = buildPageMetadata({
  title: `Data deletion | ${PLATFORM.fullName}`,
  description: `How to ask ${PLATFORM.fullName} to delete customer inquiry information collected on the website.`,
  path: "/data-deletion",
  keywords: ["data deletion", "delete my data", PLATFORM.email],
});

export default function DataDeletionPage() {
  return <LegalDocument page="deletion" />;
}
