"use client";

import { LandingHeader } from "@/components/landing/LandingHeader";
import { LandingHero } from "@/components/landing/LandingHero";
import { TfrcBrand } from "@/components/brand/TfrcBrand";
import { TfrcStaffLink } from "@/components/public/TfrcStaffLink";
import { useT } from "@/context/LanguageContext";
import { LegalLinks } from "@/components/legal/LegalLinks";
import { BUSINESS_RELATIONSHIP_DISCLOSURE } from "@/lib/site-config";
import type { LandingPortal } from "@/lib/platform-images";
import type { WhatsAppSettings } from "@/lib/whatsapp";

interface VitaNovaLandingProps {
  waHref: string;
  portals: LandingPortal[];
  whatsappSettings: WhatsAppSettings;
  siteUrl?: string;
}

export function VitaNovaLanding({
  waHref,
  portals,
  whatsappSettings,
  siteUrl,
}: VitaNovaLandingProps) {
  const t = useT();

  return (
    <div className="flex min-h-dvh flex-col bg-[#faf9f7]">
      <LandingHeader portals={portals} whatsappSettings={whatsappSettings} siteUrl={siteUrl} />

      <main className="relative flex flex-1 flex-col">
        <LandingHero waHref={waHref} portals={portals} />
      </main>

      <footer className="shrink-0 border-t border-[#ebe8e3]/80 py-5 text-center">
        <div className="flex justify-center">
          <TfrcBrand
            fullName
            className="gap-2"
            iconClassName="h-5"
            textClassName="text-base font-semibold"
          />
        </div>
        <p className="mt-2 text-[11px] text-[#6b6560]">{t("landing.onlineCatalogues")}</p>
        <p className="mx-auto mt-2 max-w-md text-[11px] leading-relaxed text-[#6b6560]">
          {BUSINESS_RELATIONSHIP_DISCLOSURE}
        </p>
        <p className="mt-1 text-[10px] uppercase tracking-[0.16em] text-[#9c9690]">
          {t("store.copyright", { year: new Date().getFullYear() })}
        </p>
        <LegalLinks
          className="mt-3 justify-center"
          linkClassName="text-[11px] text-[#6b6560] hover:text-[#141414]"
        />
        <div className="mt-3">
          <TfrcStaffLink />
        </div>
      </footer>
    </div>
  );
}
