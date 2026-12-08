import type { Metadata } from "next";
import { LegalDocument } from "@/components/legal/LegalDocument";
import { LEGAL_METADATA } from "@/lib/legal/routes";
import { buildPageMetadata } from "@/lib/meta-seo";

export const metadata: Metadata = buildPageMetadata(LEGAL_METADATA.deletion);

export default function DataDeletionPage() {
  return <LegalDocument page="deletion" />;
}
