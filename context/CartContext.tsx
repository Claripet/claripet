"use client";

import {
  createContext, useContext, useState, useEffect, useRef, useCallback, useMemo, type ReactNode,
} from "react";
import type { CartItem, Product } from "@/lib/types";
import { PRODUCTS } from "@/data/products";
import { mapDBProductToProduct } from "@/lib/data/mapProduct";
import { priceForSize } from "@/lib/pricing";
import { useAuth } from "@/context/AuthContext";

interface DetailedItem extends CartItem {
  product: Product;
}

interface CartContextValue {
  items: CartItem[];
  detailed: DetailedItem[];
  count: number;
  subtotal: number;
  toast: string | null;
  toastTone: ToastTone;
  lastAdded: { product: Product; qty: number; size: string } | null;
  dismissLastAdded: () => void;
  add: (slug: string, size?: string, qty?: number, product?: Product) => void;
  updateQty: (slug: string, size: string, qty: number) => void;
  remove: (slug: string, size: string) => void;
  clear: () => void;
  /** Reload the cart, prices and stock from the server. */
  refresh: () => Promise<void>;
  showToastMsg: (msg: string, tone?: ToastTone) => void;
}

export type ToastTone = "success" | "error";

const CartContext = createContext<CartContextValue | null>(null);

const STORAGE_KEY = "claripet_cart";

// Seed the product cache with the bundled static products so they resolve
// instantly. Only a placeholder: their prices are the ones from the last deploy
// and they carry no stock, so everything in the cart is reloaded from the DB.
const seedProducts = (): Record<string, Product> => {
  const map: Record<string, Product> = {};
  for (const p of PRODUCTS) map[p.slug] = p;
  return map;
};

export function CartProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState<CartItem[]>([]);
  // Latest items for add(), whose callback must stay stable.
  const itemsRef = useRef<CartItem[]>([]);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<ToastTone>("success");
  const [lastAdded, setLastAdded] = useState<{ product: Product; qty: number; size: string } | null>(null);
  const lastAddedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hydrated, setHydrated] = useState(false);
  // Resolved product details keyed by slug. Seeded with static products and
  // filled in from the DB for products that aren't bundled (e.g. admin-added).
  const [products, setProducts] = useState<Record<string, Product>>(seedProducts);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mergedRef = useRef(false);
  // Slugs whose details came from the DB rather than the bundled seed
  const liveSlugs = useRef(new Set<string>());
  // Tracks slugs currently being fetched to avoid duplicate requests
  const fetchingRef = useRef(new Set<string>());
  // Maps `${slug}|${size}` to the DB cart_items id so updates don't refetch the cart
  const serverIds = useRef(new Map<string, number>());

  const itemKey = (slug: string, size: string) => `${slug}|${size}`;

  // Load a product's current price and stock from the DB, once per slug. Falls
  // back to whatever is cached already when that fails.
  const ensureProduct = useCallback(
    async (slug: string): Promise<Product | undefined> => {
      if (!slug) return undefined;
      const cached = products[slug];
      if (liveSlugs.current.has(slug) || fetchingRef.current.has(slug)) return cached;
      fetchingRef.current.add(slug);
      try {
        const res = await fetch(`/api/products/${slug}`);
        if (!res.ok) return cached;
        const json = await res.json();
        if (!json.success || !json.data) return cached;
        const product = mapDBProductToProduct(json.data);
        if (!product.images?.length) product.images = cached?.images;
        liveSlugs.current.add(slug);
        setProducts((prev) => ({ ...prev, [slug]: product }));
        return product;
      } catch {
        return cached;
      } finally {
        fetchingRef.current.delete(slug);
      }
    },
    [products],
  );

  // hydrate from localStorage on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setItems(JSON.parse(raw) as CartItem[]);
    } catch {
      /* ignore */
    }
    setHydrated(true);
  }, []);

  // persist guest cart to localStorage (only when not logged in)
  useEffect(() => {
    if (hydrated && !user) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    }
  }, [items, hydrated, user]);

  // Everything in the cart is shown, and paid, at its current price.
  useEffect(() => {
    for (const item of items) void ensureProduct(item.slug);
  }, [items, ensureProduct]);

  // Fetch DB cart helper
  const fetchServerCart = useCallback(async () => {
    try {
      const res = await fetch("/api/cart");
      if (!res.ok) return;
      const json = await res.json();
      if (!json.success) return;
      serverIds.current.clear();
      const serverItems: CartItem[] = (json.data as any[]).map((row) => {
        const slug = row.product?.slug ?? "";
        const size = row.size?.label ?? "";
        if (slug && size) serverIds.current.set(itemKey(slug, size), row.id);
        return { slug, size, qty: row.qty };
      });
      setItems(serverItems.filter((i) => i.slug && i.size));
    } catch {
      /* ignore */
    }
  }, []);

  const refresh = useCallback(async () => {
    liveSlugs.current.clear();
    await fetchServerCart();
  }, [fetchServerCart]);

  // Resolve a DB cart item id from the local map, refetching once as fallback
  const resolveServerId = useCallback(
    async (slug: string, size: string): Promise<number | undefined> => {
      const key = itemKey(slug, size);
      const known = serverIds.current.get(key);
      if (known) return known;
      try {
        const res = await fetch("/api/cart");
        const json = await res.json();
        if (!json.success) return undefined;
        for (const row of json.data as any[]) {
          const s = row.product?.slug;
          const sz = row.size?.label;
          if (s && sz) serverIds.current.set(itemKey(s, sz), row.id);
        }
        return serverIds.current.get(key);
      } catch {
        return undefined;
      }
    },
    [],
  );

  // On login: merge guest cart into DB, then load server cart
  useEffect(() => {
    if (authLoading || !hydrated) return;

    if (user && !mergedRef.current) {
      mergedRef.current = true;
      (async () => {
        try {
          let guest: CartItem[] = [];
          try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) guest = JSON.parse(raw) as CartItem[];
          } catch {
            /* ignore */
          }

          if (guest.length > 0) {
            await fetch("/api/cart/merge", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ items: guest }),
            });
            localStorage.removeItem(STORAGE_KEY);
          }
          await fetchServerCart();
        } catch {
          /* ignore */
        }
      })();
    }

    // On logout reset the merge guard
    if (!user) {
      mergedRef.current = false;
    }
  }, [user, authLoading, hydrated, fetchServerCart]);

  const showToast = useCallback((msg: string, tone: ToastTone = "success") => {
    setToast(msg);
    setToastTone(tone);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    // Errors stay up longer: they usually need reading, not just noticing.
    toastTimer.current = setTimeout(() => setToast(null), tone === "error" ? 5000 : 2400);
  }, []);

  const add = useCallback(
    (slug: string, size?: string, qty = 1, product?: Product) => {
      // Cache the product if the caller provided it (e.g. from the shop grid)
      if (product) {
        setProducts((prev) => (prev[product.slug] ? prev : { ...prev, [product.slug]: product }));
      }

      const known = product ?? products[slug];
      const sz = size ?? (known ? known.sizes[0]?.label ?? "" : "");

      const applyAdd = (resolvedSize: string, resolved?: Product) => {
        // Stock check first, so the cart never shows more than can be bought.
        const stock = resolved?.sizes.find((s) => s.label === resolvedSize)?.stock;
        if (typeof stock === "number") {
          const inCart = itemsRef.current.find((i) => i.slug === slug && i.size === resolvedSize)?.qty ?? 0;
          if (stock <= 0) {
            showToast("Out of Stock: ukuran ini sedang habis", "error");
            return;
          }
          if (inCart + qty > stock) {
            showToast(
              inCart >= stock
                ? `Keranjang sudah berisi semua stok yang ada (${stock})`
                : `Stok tinggal ${stock}, ${inCart} sudah ada di keranjang`,
              "error",
            );
            return;
          }
        }
        setItems((prev) => {
          const idx = prev.findIndex((i) => i.slug === slug && i.size === resolvedSize);
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = { ...next[idx], qty: next[idx].qty + qty };
            return next;
          }
          return [...prev, { slug, size: resolvedSize, qty }];
        });
        if (resolved) showToast(`${resolved.name} ditambahkan ke keranjang`);
        if (resolved) {
          if (lastAddedTimer.current) clearTimeout(lastAddedTimer.current);
          setLastAdded({ product: resolved, qty, size: resolvedSize });
          lastAddedTimer.current = setTimeout(() => setLastAdded(null), 8000);
        }

        // Sync to DB if logged in; remember the row id for later updates
        if (user && resolvedSize) {
          fetch("/api/cart", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ product_slug: slug, size_label: resolvedSize, qty }),
          })
            .then(async (res) => {
              const json = await res.json();
              if (json.success && json.data?.id) {
                serverIds.current.set(itemKey(slug, resolvedSize), json.data.id);
                return;
              }
              // The server refused (usually stock): undo the optimistic add so
              // the cart matches what checkout will actually order.
              setItems((prev) =>
                prev
                  .map((i) => (i.slug === slug && i.size === resolvedSize ? { ...i, qty: i.qty - qty } : i))
                  .filter((i) => i.qty > 0),
              );
              setLastAdded(null);
              showToast(json.error || "Gagal menambahkan ke keranjang", "error");
            })
            .catch(() => {});
        }
      };

      if (known) {
        applyAdd(sz, known);
      } else {
        // Product not cached (DB-only). Fetch it so we get a valid size + name.
        void ensureProduct(slug).then((fetched) => {
          const resolvedSize = size ?? (fetched ? fetched.sizes[0]?.label ?? "" : "");
          applyAdd(resolvedSize, fetched);
        });
      }
    },
    [showToast, user, products, ensureProduct],
  );

  const updateQty = useCallback(
    (slug: string, size: string, qty: number) => {
      const safeQty = Math.max(1, qty);
      setItems((prev) =>
        prev.map((i) => (i.slug === slug && i.size === size ? { ...i, qty: safeQty } : i)),
      );

      if (user) {
        (async () => {
          try {
            const id = await resolveServerId(slug, size);
            if (id) {
              await fetch(`/api/cart/${id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ qty: safeQty }),
              });
            }
          } catch {
            /* ignore */
          }
        })();
      }
    },
    [user, resolveServerId],
  );

  const remove = useCallback(
    (slug: string, size: string) => {
      setItems((prev) => prev.filter((i) => !(i.slug === slug && i.size === size)));

      if (user) {
        (async () => {
          try {
            const id = await resolveServerId(slug, size);
            if (id) {
              await fetch(`/api/cart/${id}`, { method: "DELETE" });
              serverIds.current.delete(itemKey(slug, size));
            }
          } catch {
            /* ignore */
          }
        })();
      }
    },
    [user, resolveServerId],
  );

  const clear = useCallback(() => {
    setItems([]);
    serverIds.current.clear();
    if (user) {
      fetch("/api/cart", { method: "DELETE" }).catch(() => {});
    }
  }, [user]);

  // Memoised so these values only recompute when items or products change,
  // not on every render triggered by context consumers.
  const count = useMemo(() => items.reduce((s, i) => s + i.qty, 0), [items]);
  const detailed: DetailedItem[] = useMemo(
    () =>
      items
        .map((i) => ({ ...i, product: products[i.slug] }))
        .filter((i): i is DetailedItem => Boolean(i.product)),
    [items, products],
  );
  // Per-size, so a 250ml in the cart is not totalled at the 100ml price. This
  // figure is for display and for the shipping-threshold hint only — checkout
  // re-derives the real subtotal server-side in create_order_from_cart.
  const subtotal = useMemo(
    () => detailed.reduce((s, i) => s + priceForSize(i.product, i.size) * i.qty, 0),
    [detailed],
  );

  const showToastMsg = useCallback((msg: string, tone: ToastTone = "success") => {
    showToast(msg, tone);
  }, [showToast]);

  const dismissLastAdded = useCallback(() => {
    setLastAdded(null);
    if (lastAddedTimer.current) clearTimeout(lastAddedTimer.current);
  }, []);

  return (
    <CartContext.Provider
      value={{ items, detailed, count, subtotal, toast, toastTone, lastAdded, dismissLastAdded, add, updateQty, remove, clear, refresh, showToastMsg }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within a CartProvider");
  return ctx;
}

export { FREE_SHIPPING_THRESHOLD } from "@/lib/shipping";
export const SHIPPING_FEE = 20000;
