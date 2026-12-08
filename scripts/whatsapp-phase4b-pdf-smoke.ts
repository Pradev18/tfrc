import { buildCataloguePdfDocument } from "../src/lib/catalogue-pdf-document";
import type { CataloguePdfPayload } from "../src/services/catalogue-pdf.service";

async function main() {
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

  const payload: CataloguePdfPayload = {
    catalogue: {
      id: "env_paw",
      name: "PawMart",
      slug: "pawmart",
      logoUrl: null,
      tagline: "Iso",
      description: "Isolated",
    },
    websiteUrl: "https://tfrcwholesale.com/pawmart",
    whatsappUrl: "https://wa.me/97400000000",
    whatsappPhone: "97400000000",
    websiteQrDataUrl: png,
    whatsappQrDataUrl: png,
    totalProducts: 1,
    listedCards: 1,
    accent: "#1a5c3a",
    heading: "#111",
    muted: "#666",
    surface: "#fff",
    cta: "#1a5c3a",
    categoryHeaders: true,
    sort: "serial_no_asc",
    categories: [
      {
        slug: "food",
        name: "Food",
        productCount: 1,
        products: [
          {
            id: "prod_paw_1",
            name: "Iso Dog Food",
            displayName: "Iso Dog Food",
            productId: "PM001",
            itemNo: 1,
            size: null,
            availableSizes: [],
            price: 25.5,
            priceFrom: false,
            currency: "QAR",
            inStock: true,
            imageUrl: png,
            imageUrls: [png],
            whatsappUrl: "https://wa.me/97400000000",
          },
        ],
      },
    ],
  };

  const doc = buildCataloguePdfDocument(payload);
  const bytes = doc.bytes.byteLength;
  console.log(`[${bytes > 1000 ? "PASS" : "FAIL"}] regression_pdf_render — bytes=${bytes}`);
  process.exit(bytes > 1000 ? 0 : 1);
}

main().catch((error) => {
  console.log(
    `[FAIL] regression_pdf_render — ${error instanceof Error ? error.message : String(error)}`
  );
  process.exit(1);
});
