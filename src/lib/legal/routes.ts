import type { LegalPageId } from "@/lib/legal/copy";
import { PLATFORM } from "@/lib/environments";

/** Exact public paths. These must never be treated as catalogue slugs. */
export const LEGAL_ROUTES: Record<string, LegalPageId> = {
  "privacy-policy": "privacy",
  "terms-of-service": "terms",
  "data-deletion": "deletion",
};

export function legalPageForSlug(slug: string): LegalPageId | null {
  return LEGAL_ROUTES[slug] ?? null;
}

export const LEGAL_METADATA: Record<
  LegalPageId,
  { title: string; description: string; path: string; keywords: string[] }
> = {
  privacy: {
    title: `Privacy policy | ${PLATFORM.fullName}`,
    description: `How ${PLATFORM.fullName} handles catalogue visits, WhatsApp inquiries, contact details, and Meta WhatsApp processing.`,
    path: "/privacy-policy",
    keywords: ["privacy policy", "tfrc privacy", PLATFORM.fullName],
  },
  terms: {
    title: `Terms of service | ${PLATFORM.fullName}`,
    description: `Terms for browsing ${PLATFORM.fullName} catalogues, prices, availability, and WhatsApp order inquiries.`,
    path: "/terms-of-service",
    keywords: ["terms of service", "tfrc terms", PLATFORM.fullName],
  },
  deletion: {
    title: `Data deletion | ${PLATFORM.fullName}`,
    description: `How to ask ${PLATFORM.fullName} to delete customer inquiry information collected on the website.`,
    path: "/data-deletion",
    keywords: ["data deletion", "delete my data", PLATFORM.email],
  },
};
