import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { arQA } from "@/lib/i18n/dictionaries/ar-QA";
import { en } from "@/lib/i18n/dictionaries/en";
import { PLATFORM } from "@/lib/environments";
import { getLegalPage, LEGAL_PAGE_IDS, legalSectionIds } from "@/lib/legal/copy";

const FORBIDDEN = [
  /CR\s*\d/i,
  /refund within \d/i,
  /delivered within \d/i,
  /we guarantee/i,
  /within \d+ days of receipt/i,
  /P\.O\. Box/i,
];

describe("legal pages", () => {
  it("uses the published business email and the same sections in English and Arabic", () => {
    expect(en.legal.privacy).toBeTruthy();
    expect(arQA.legal.deletion).toBeTruthy();

    for (const page of LEGAL_PAGE_IDS) {
      const english = getLegalPage("en", page);
      const arabic = getLegalPage("ar-QA", page);
      expect(english.title.length).toBeGreaterThan(0);
      expect(arabic.title.length).toBeGreaterThan(0);
      expect(arabic.sections.map((section) => section.id)).toEqual(legalSectionIds(page));
      const text = [...english.sections, ...arabic.sections]
        .flatMap((section) => [section.heading, ...section.paragraphs])
        .join("\n");
      if (page !== "terms") expect(text).toContain(PLATFORM.email);
      for (const pattern of FORBIDDEN) {
        expect(text).not.toMatch(pattern);
      }
    }
  });

  it("does not describe automated WhatsApp replies as the current ordering flow", () => {
    const privacy = getLegalPage("en", "privacy");
    const automation = privacy.sections.find((section) => section.id === "automation");
    expect(automation?.paragraphs.join(" ")).toMatch(/not part of the current customer ordering flow/i);
    expect(automation?.paragraphs.join(" ")).toMatch(/not offered to customers today/i);
  });

  it("keeps the public routes outside the auth matcher", () => {
    const middleware = readFileSync("src/middleware.ts", "utf8");
    expect(middleware).not.toMatch(/privacy-policy|terms-of-service|data-deletion/);
    for (const route of ["privacy-policy", "terms-of-service", "data-deletion"]) {
      const source = readFileSync(`src/app/(public)/${route}/page.tsx`, "utf8");
      expect(source).toContain(`path: "/${route}"`);
    }
    const document = readFileSync("src/components/legal/LegalDocument.tsx", "utf8");
    expect(document).toContain("PLATFORM.email");
    expect(document).toContain('href="/contact"');
  });
});
