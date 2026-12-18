import type { Metadata } from "next";
import { jsonLdScript, sharePreview } from "@/lib/seo";
import { FaqView } from "@/components/faq/FaqView";
import { FAQS } from "@/data/faqs";

export const metadata: Metadata = {
  title: "FAQ",
  description:
    "Frequently asked questions about ClariPet products, shipping, and care.",
  alternates: { canonical: "/faq" },
  ...sharePreview("/faq"),
};

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map(({ q, a }) => ({
    "@type": "Question",
    name: q,
    acceptedAnswer: { "@type": "Answer", text: a },
  })),
};

export default function FaqPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(faqJsonLd) }}
      />
      <FaqView />
    </>
  );
}
