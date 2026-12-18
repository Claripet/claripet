import type { Metadata } from "next";
import { sharePreview } from "@/lib/seo";
import { JournalView } from "@/components/journal/JournalView";
import { getAllArticles, getFeaturedArticle } from "@/lib/data";

// Prerendered at build, then refreshed in the background every 5 minutes so
// admin edits appear without a redeploy. Was `force-dynamic`, which made every
// visit a full SSR plus a Supabase round-trip inside the Worker.
export const revalidate = 300;

export const metadata: Metadata = {
  title: "Pet Care Journal",
  description:
    "Tips, guides, and insights for happy, healthy pets — from oral care and grooming to nutrition and skin health.",
  alternates: { canonical: "/journal" },
  ...sharePreview("/journal"),
};

export default async function JournalPage() {
  const [articles, featured] = await Promise.all([
    getAllArticles(),
    getFeaturedArticle(),
  ]);

  return <JournalView articles={articles} featured={featured} />;
}
