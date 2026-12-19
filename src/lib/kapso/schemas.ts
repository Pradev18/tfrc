import { z } from "zod";
import { KAPSO_DEFAULT_PAGE_SIZE, KAPSO_MAX_PAGE_SIZE } from "@/lib/kapso/types";

const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/);

const pageSchema = z.coerce.number().int().min(1).max(500).default(1);
const pageSizeSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(KAPSO_MAX_PAGE_SIZE)
  .default(KAPSO_DEFAULT_PAGE_SIZE);

export const cataloguesQuerySchema = z.object({
  page: pageSchema,
  pageSize: z.coerce.number().int().min(1).max(KAPSO_MAX_PAGE_SIZE).default(KAPSO_MAX_PAGE_SIZE),
});

export const categoriesQuerySchema = z.object({
  catalogue: slugSchema,
});

export const productsQuerySchema = z.object({
  catalogue: slugSchema,
  category: slugSchema.optional(),
  page: pageSchema,
  pageSize: pageSizeSchema,
  inStock: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => (value == null ? undefined : value === "true")),
  grouped: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value !== "false"),
});

export const productLookupQuerySchema = z.object({
  catalogue: slugSchema.optional(),
});

export const searchQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    catalogue: slugSchema.optional(),
    category: slugSchema.optional(),
    subcategory: z.string().trim().max(80).optional(),
    brand: z.string().trim().max(80).optional(),
    size: z.string().trim().max(40).optional(),
    colour: z.string().trim().max(40).optional(),
    color: z.string().trim().max(40).optional(),
    minPrice: z.coerce.number().min(0).max(1_000_000).optional(),
    maxPrice: z.coerce.number().min(0).max(1_000_000).optional(),
    inStock: z
      .enum(["true", "false"])
      .optional()
      .transform((value) => (value == null ? undefined : value === "true")),
    page: pageSchema,
    pageSize: pageSizeSchema,
  })
  .refine(
    (value) =>
      Boolean(
        value.q ||
          value.catalogue ||
          value.category ||
          value.subcategory ||
          value.brand ||
          value.size ||
          value.colour ||
          value.color ||
          value.minPrice != null ||
          value.maxPrice != null ||
          value.inStock != null
      ),
    { message: "Provide a search query or at least one filter." }
  )
  .refine(
    (value) =>
      value.minPrice == null ||
      value.maxPrice == null ||
      value.minPrice <= value.maxPrice,
    { message: "minPrice must be less than or equal to maxPrice." }
  );

export const policiesQuerySchema = z.object({
  locale: z.enum(["en", "ar-QA"]).default("en"),
});

export const productIdParamSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9._:-]+$/);
