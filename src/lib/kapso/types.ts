export const KAPSO_DEFAULT_PAGE_SIZE = 5;
export const KAPSO_MAX_PAGE_SIZE = 20;
export const KAPSO_SEARCH_CANDIDATE_CAP = 120;
export const KAPSO_RATE_LIMIT_WINDOW_MS = 60_000;
export const KAPSO_RATE_LIMIT_MAX = 60;

export type KapsoErrorCode =
  | "unauthorized"
  | "unavailable"
  | "invalid_request"
  | "not_found"
  | "rate_limited"
  | "internal_error";

export type KapsoAvailabilityStatus = "in_stock" | "out_of_stock" | "unknown";

export interface KapsoPagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface KapsoCatalogue {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  tagline: string | null;
  eligibleProductCount: number;
}

export interface KapsoCategory {
  slug: string;
  name: string;
  productCount: number;
}

export interface KapsoPrice {
  display: number;
  regular: number;
  sale: number | null;
  currency: string;
  isOnSale: boolean;
  discountPercent: number | null;
}

export interface KapsoAvailability {
  status: KapsoAvailabilityStatus;
  requiresConfirmation: true;
  confirmationNote: string;
}

export interface KapsoVariantOption {
  id: string;
  itemCode: string;
  sku: string | null;
  size: string | null;
  name: string;
}

export interface KapsoProduct {
  id: string;
  itemCode: string;
  sku: string | null;
  name: string;
  shortDescription: string | null;
  catalogue: { name: string; slug: string };
  category: { slug: string | null; name: string | null };
  subcategory: string | null;
  brand: string | null;
  price: KapsoPrice;
  availability: KapsoAvailability;
  size: string | null;
  colour: string | null;
  variants: KapsoVariantOption[];
  images: { primary: string | null; additional: string[] };
  url: string;
  updatedAt: string;
}

export interface KapsoPolicyField {
  available: boolean;
  requiresStaffConfirmation: boolean;
  summary: string | null;
  details: string[];
}

export interface KapsoPolicies {
  locale: "en" | "ar-QA";
  business: KapsoPolicyField;
  delivery: KapsoPolicyField;
  payment: KapsoPolicyField;
  returns: KapsoPolicyField;
  wholesaleInquiry: KapsoPolicyField;
  availabilityConfirmation: KapsoPolicyField;
  orderInquiry: KapsoPolicyField;
}

export interface KapsoEnvironmentRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  tagline: string | null;
  status: string;
  settings: string | null;
}

export interface KapsoProductRecord {
  id: string;
  productId: string;
  sku: string | null;
  slug: string;
  name: string;
  shortDescription: string | null;
  description: string | null;
  status: string;
  deletedAt: Date | string | null;
  shopCategorySlug: string | null;
  variantGroupKey: string | null;
  variantLabel: string | null;
  isVariantPrimary: boolean;
  googleCategory: string | null;
  fbCategory: string | null;
  updatedAt: Date | string;
  environment: KapsoEnvironmentRecord | null;
  brand: { name: string; isActive?: boolean } | null;
  category: { name: string; slug: string; isActive: boolean } | null;
  subcategory: { name: string; slug: string; isActive: boolean } | null;
  shopCategoryName: string | null;
  shopCategoryActive: boolean | null;
  prices: Array<{
    type: string;
    amount: number;
    currency: string;
    saleStart?: Date | string | null;
    saleEnd?: Date | string | null;
  }>;
  inventory: { isInStock: boolean } | null;
  images: Array<{ url: string; sortOrder: number; isPrimary: boolean }>;
  tags: string[];
  whatsappEligibility: {
    status: string;
    contentHash: string | null;
  } | null;
}

export interface KapsoProductQuery {
  environmentId?: string;
  shopCategorySlug?: string;
  searchTokens?: string[];
  itemCodeOrSku?: string;
  inStock?: boolean;
  size?: string;
  colour?: string;
  brand?: string;
  minPrice?: number;
  maxPrice?: number;
  skip?: number;
  take: number;
}

export interface KapsoCommerceStore {
  ping(): Promise<boolean>;
  listActiveEnvironments(): Promise<KapsoEnvironmentRecord[]>;
  getEnvironmentBySlug(slug: string): Promise<KapsoEnvironmentRecord | null>;
  listActiveShopCategories(
    environmentId: string,
    environmentSlug: string
  ): Promise<Array<{ slug: string; name: string }>>;
  findApprovedProducts(query: KapsoProductQuery): Promise<KapsoProductRecord[]>;
  findProductByIdOrCode(input: {
    id: string;
    catalogueSlug?: string;
  }): Promise<KapsoProductRecord | null>;
  findVariantFamily(input: {
    environmentId: string;
    variantGroupKey: string;
  }): Promise<KapsoProductRecord[]>;
}

export interface KapsoPolicySource {
  locale: "en" | "ar-QA";
  delivery: {
    isAvailable: boolean;
    message: string | null;
    fee: number | null;
    freeDeliveryThreshold: number | null;
    deliveryTime: string | null;
    coverage: string | null;
  } | null;
  faqs: Array<{ question: string; answer: string; context: string }>;
  whatsappPhone: string | null;
}
