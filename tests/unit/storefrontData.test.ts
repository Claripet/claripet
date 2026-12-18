import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The shop must show what Admin says (price, stock, what is still on sale),
 * never the copy of the catalogue bundled with the last deploy.
 */
const db = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  return { products: [] as Record<string, unknown>[], reviews: [] as unknown[], reviewsFail: false };
});

vi.mock("@/lib/supabase/public", () => ({
  createPublicClient: () => ({
    from(table: string) {
      const filters: ((row: any) => boolean)[] = [];
      const result = () =>
        table === "reviews"
          ? db.reviewsFail
            ? { data: null, error: { message: "down" } }
            : { data: db.reviews, error: null }
          : { data: db.products.filter((p) => filters.every((f) => f(p))), error: null };
      const read = (row: any, path: string) => path.split(".").reduce((v, k) => v?.[k], row);
      const q: any = {
        select: () => q,
        order: () => q,
        eq: (path: string, value: unknown) => (filters.push((r) => read(r, path) === value), q),
        neq: (path: string, value: unknown) => (filters.push((r) => read(r, path) !== value), q),
        maybeSingle: async () => ({ ...result(), data: result().data?.[0] ?? null }),
        then: (done: (r: unknown) => unknown) => Promise.resolve(result()).then(done),
      };
      return q;
    },
  }),
}));

import { CATEGORIES } from "@/data/categories";
import { getAllProducts, getProductBySlug, getProductsByCategory } from "@/lib/data";
import { mapDBProductToProduct } from "@/lib/data/mapProduct";

const row = (slug: string, category: string | null, price: number, extra = {}) => ({
  slug, name: slug, price, status: "active", rating: 4.9, reviews_count: 282,
  category: category && { slug: category, name: category },
  sizes: [{ label: "100ml", price, stock: 5 }], images: [], ...extra,
});

beforeEach(() => {
  db.products = [
    row("claripet-breath", "hygiene", 51000),
    row("claripet-vitabulu-spray", "grooming", 77000),
    row("claripet-vitabulu-beauty-powder", "beauty-supplement", 99500),
    row("claripet-salmon-oil", null, 88000),
    row("claripet-milky-moo", "perfumes", 60000),
    row("claripet-pet-odor-remover-sereh", "home-environment-care", 50000, { status: "archived" }),
  ];
  db.reviews = [];
  db.reviewsFail = false;
});

const prices = (list: { slug: string; price: number }[]) =>
  Object.fromEntries(list.map((p) => [p.slug, p.price]));

describe("menu category pages", () => {
  it("Hygiene & Grooming shows both database categories at their current price", async () => {
    expect(prices(await getProductsByCategory("hygiene-grooming"))).toEqual({
      "claripet-breath": 51000,
      "claripet-vitabulu-spray": 77000,
    });
  });

  it("Fur Care & Supplements includes a product that has no category in the database", async () => {
    expect(prices(await getProductsByCategory("fur-care-supplements"))).toEqual({
      "claripet-vitabulu-beauty-powder": 99500,
      "claripet-salmon-oil": 88000,
    });
  });

  it("a category the menu and the database share keeps working", async () => {
    expect(prices(await getProductsByCategory("perfumes"))).toEqual({ "claripet-milky-moo": 60000 });
  });

  it("every product carries a category from the menu, for the breadcrumb and the shop filter", async () => {
    const menu = Object.fromEntries(CATEGORIES.map((c) => [c.slug, c.name]));
    for (const p of await getAllProducts()) expect(menu[p.category]).toBe(p.categoryName);
  });
});

describe("what is on sale", () => {
  it("an archived product has no page, even though the bundled catalogue knows it", async () => {
    expect(await getProductBySlug("claripet-pet-odor-remover-sereh")).toBeUndefined();
    expect((await getProductBySlug("claripet-breath"))?.price).toBe(51000);
  });

  it("shows no rating when there are no reviews, or when they cannot be read", async () => {
    expect((await getProductBySlug("claripet-breath"))?.reviews).toBe(0);
    db.reviewsFail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const p = await getProductBySlug("claripet-breath");
    expect([p?.rating, p?.reviews]).toEqual([0, 0]);
  });

  it("never passes on the ratings seeded in the products table", () => {
    const p = mapDBProductToProduct(row("claripet-breath", "hygiene", 51000));
    expect([p.rating, p.reviews]).toEqual([0, 0]);
  });

  it("shows the average of real reviews", async () => {
    db.reviews = [4, 5, 5].map((rating) => ({ rating, product: { slug: "claripet-breath" } }));
    const p = await getProductBySlug("claripet-breath");
    expect([p?.rating, p?.reviews]).toEqual([4.7, 3]);
  });
});
