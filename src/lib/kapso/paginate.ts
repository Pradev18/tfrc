import type { KapsoPagination } from "@/lib/kapso/types";

export function paginateKapsoItems<T>(
  items: T[],
  page: number,
  pageSize: number
): { items: T[]; pagination: KapsoPagination } {
  const size = Math.max(1, pageSize);
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / size) || 1);
  const current = Math.min(Math.max(1, page), totalPages);
  const start = (current - 1) * size;
  return {
    items: items.slice(start, start + size),
    pagination: {
      page: current,
      pageSize: size,
      total,
      totalPages: total === 0 ? 1 : totalPages,
      hasNext: current * size < total,
      hasPrev: current > 1,
    },
  };
}
