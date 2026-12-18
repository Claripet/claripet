import type { Metadata } from "next";
import { jsonLdScript } from "@/lib/seo";
import { notFound, permanentRedirect } from "next/navigation";
import { CATEGORIES, menuCategory } from "@/data/categories";
import {
  getCategoryBySlug,
  getProductsByCategory,
  getAllCategories,
} from "@/lib/data";
import { CollectionView } from "@/components/shop/CollectionView";
import { ShopCategoryPills } from "@/components/shop/ShopCategoryPills";
import { SITE_URL } from "@/lib/site";

// Prerendered at build, refreshed in the background every 5 minutes so
// catalogue edits land without a redeploy.
export const revalidate = 300;

export function generateStaticParams() {
  return CATEGORIES.map((c) => ({ category: c.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ category: string }>;
}): Promise<Metadata> {
  const { category: categorySlug } = await params;
  const category = await getCategoryBySlug(categorySlug);
  if (!category) return {};
  return {
    title: `${category.name} Collection`,
    description: category.blurb,
    alternates: { canonical: `/shop/${category.slug}` },
    openGraph: {
      title: `${category.name} — ClariPet`,
      description: category.blurb,
      url: `/shop/${category.slug}`,
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: `${category.name} Collection`,
      description: category.blurb,
    },
  };
}

export default async function CollectionPage({
  params,
}: {
  params: Promise<{ category: string }>;
}) {
  const { category: categorySlug } = await params;
  // Product pages used to link to the database's own categories (/shop/hygiene).
  if (menuCategory(categorySlug) !== categorySlug) {
    permanentRedirect(`/shop/${menuCategory(categorySlug)}`);
  }
  const category = await getCategoryBySlug(categorySlug);
  if (!category) notFound();

  const [products, categories] = await Promise.all([
    getProductsByCategory(categorySlug),
    getAllCategories(),
  ]);

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
      {
        "@type": "ListItem",
        position: 2,
        name: "Shop",
        item: `${SITE_URL}/shop`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: category.name,
        item: `${SITE_URL}/shop/${category.slug}`,
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(breadcrumbJsonLd) }}
      />
      <ShopCategoryPills />
      <CollectionView
        products={products}
        category={category}
        categories={categories}
      />
    </>
  );
}
