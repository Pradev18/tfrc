import { normalizeCatalogueImageSrc } from "@/lib/media-url";
import { getPublicCatalogueSiteUrl } from "@/lib/site-config";

function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}

/** Convert stored catalogue image paths into customer-safe absolute HTTPS URLs. */
export function toKapsoImageUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const normalized = normalizeCatalogueImageSrc(raw);
  if (!normalized) return null;
  if (normalized.startsWith("data:")) return null;
  if (isHttpsUrl(normalized)) return normalized;
  if (normalized.startsWith("http://")) {
    try {
      const url = new URL(normalized);
      url.protocol = "https:";
      return url.toString();
    } catch {
      return null;
    }
  }
  if (normalized.startsWith("/")) {
    return `${getPublicCatalogueSiteUrl()}${normalized}`;
  }
  return null;
}

export function collectKapsoImages(
  images: Array<{ url: string; sortOrder: number; isPrimary: boolean }>
): { primary: string | null; additional: string[] } {
  const ordered = [...images].sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    return a.sortOrder - b.sortOrder;
  });
  const urls = ordered
    .map((image) => toKapsoImageUrl(image.url))
    .filter((url): url is string => Boolean(url));
  const unique = [...new Set(urls)];
  return {
    primary: unique[0] ?? null,
    additional: unique.slice(1, 8),
  };
}
