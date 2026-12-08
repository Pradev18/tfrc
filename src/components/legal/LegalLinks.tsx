"use client";

import Link from "next/link";
import { useT } from "@/context/LanguageContext";

const LINKS = [
  { href: "/privacy-policy", key: "legal.privacy" },
  { href: "/terms-of-service", key: "legal.terms" },
  { href: "/data-deletion", key: "legal.deletion" },
] as const;

export function LegalLinks({
  className,
  linkClassName,
}: {
  className?: string;
  linkClassName?: string;
}) {
  const t = useT();

  return (
    <nav aria-label={t("legal.nav")} className={`flex w-full flex-wrap ${className ?? ""}`}>
      <ul className="flex flex-wrap gap-x-4 gap-y-2">
        {LINKS.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className={linkClassName}>
              {t(link.key)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
