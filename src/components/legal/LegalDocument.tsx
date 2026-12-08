"use client";

import Link from "next/link";
import { useLanguage } from "@/context/LanguageContext";
import { getLegalPage, LEGAL_PAGE_IDS, type LegalPageId } from "@/lib/legal/copy";
import { PLATFORM } from "@/lib/environments";

const PAGE_PATH: Record<LegalPageId, string> = {
  privacy: "/privacy-policy",
  terms: "/terms-of-service",
  deletion: "/data-deletion",
};

export function LegalDocument({ page }: { page: LegalPageId }) {
  const { locale, t } = useLanguage();
  const copy = getLegalPage(locale, page);

  return (
    <article className="container-pawmart section-padding">
      <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-text-muted">
        {PLATFORM.fullName}
      </p>
      <h1 className="mt-3 text-display text-4xl text-primary md:text-5xl">{copy.title}</h1>
      <p className="mt-4 text-sm text-text-muted">
        {locale === "ar-QA" ? "آخر تحديث" : "Last updated"}: {copy.updated}
      </p>

      <div className="mt-10 max-w-3xl space-y-8">
        {copy.sections.map((section) => (
          <section key={section.id} id={section.id}>
            <h2 className="text-xl font-semibold text-primary">{section.heading}</h2>
            <div className="mt-3 space-y-3">
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph} className="text-sm leading-relaxed text-text-muted md:text-base">
                  {paragraph}
                </p>
              ))}
            </div>
          </section>
        ))}
      </div>

      <p className="mt-10 text-sm text-text">
        {locale === "ar-QA" ? "للتواصل" : "Contact"}:{" "}
        <a href={`mailto:${PLATFORM.email}`} className="font-semibold text-primary hover:underline">
          {PLATFORM.email}
        </a>
        {" · "}
        <Link href="/contact" className="font-semibold text-primary hover:underline">
          {locale === "ar-QA" ? "صفحة اتصل بنا" : "Contact page"}
        </Link>
      </p>

      <nav aria-label={t("legal.nav")} className="mt-6 flex flex-wrap gap-x-4 gap-y-2">
        {LEGAL_PAGE_IDS.filter((id) => id !== page).map((id) => (
          <Link
            key={id}
            href={PAGE_PATH[id]}
            className="text-sm font-semibold text-primary hover:underline"
          >
            {t(id === "privacy" ? "legal.privacy" : id === "terms" ? "legal.terms" : "legal.deletion")}
          </Link>
        ))}
      </nav>
    </article>
  );
}
