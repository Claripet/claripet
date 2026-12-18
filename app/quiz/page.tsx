import type { Metadata } from "next";
import { sharePreview } from "@/lib/seo";
import { Quiz } from "@/components/quiz/Quiz";
import { getAllProducts } from "@/lib/data";

// Recommendations show live prices and ratings, refreshed every 5 minutes.
export const revalidate = 300;

export const metadata: Metadata = {
  title: "Quiz Rekomendasi Produk",
  description:
    "Jawab beberapa pertanyaan singkat dan temukan produk ClariPet yang paling cocok untuk anjing atau kucing Anda — mandi, kulit, bulu dan nutrisi, mata, telinga, mulut, aroma, hingga perilaku dan bau di rumah.",
  alternates: { canonical: "/quiz" },
  ...sharePreview("/quiz"),
};

export default async function QuizPage() {
  return <Quiz products={await getAllProducts()} />;
}
