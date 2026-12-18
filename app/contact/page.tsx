import type { Metadata } from "next";
import { sharePreview } from "@/lib/seo";
import { ContactView } from "@/components/contact/ContactView";

export const metadata: Metadata = {
  title: "Contact",
  description:
    "Get in touch with ClariPet — WhatsApp, email, and our contact form.",
  alternates: { canonical: "/contact" },
  ...sharePreview("/contact"),
};

export default function ContactPage() {
  return <ContactView />;
}
