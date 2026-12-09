import Link from "next/link";
import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";
import { LegalLinks } from "@/components/legal/LegalLinks";
import { PLATFORM } from "@/lib/environments";
import { BUSINESS_RELATIONSHIP_DISCLOSURE } from "@/lib/site-config";

/**
 * Legal pages stay outside the catalogue layout.
 * This shell does not read the database, so a catalogue outage cannot 404 them.
 */
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#faf9f7]">
      <header className="border-b border-[#ebe8e3] bg-white">
        <div className="container-pawmart flex h-16 items-center justify-between gap-4">
          <Link href="/" className="font-display text-xl font-medium tracking-tight text-[#141414]">
            TFRC <span className="text-[#9c9690]">Wholesale Services</span>
          </Link>
          <LanguageSwitcher />
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-[#ebe8e3] bg-white">
        <div className="container-pawmart flex flex-col items-center gap-4 py-8">
          <LegalLinks
            className="justify-center"
            linkClassName="text-sm text-[#6b6560] hover:text-[#141414]"
          />
          <a href={`mailto:${PLATFORM.email}`} className="text-sm text-[#6b6560] hover:text-[#141414]">
            {PLATFORM.email}
          </a>
          <p className="max-w-md text-center text-[11px] leading-relaxed text-[#9c9690]">
            {BUSINESS_RELATIONSHIP_DISCLOSURE}
          </p>
          <p className="text-[11px] text-[#9c9690]">
            © {new Date().getFullYear()} {PLATFORM.fullName}. Qatar.
          </p>
        </div>
      </footer>
    </div>
  );
}
