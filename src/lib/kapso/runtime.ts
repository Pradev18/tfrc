import { createKapsoCommerce } from "@/lib/kapso/commerce";
import { prismaKapsoStore } from "@/lib/kapso/prisma-store";

export function getKapsoCommerce() {
  return createKapsoCommerce(prismaKapsoStore);
}
