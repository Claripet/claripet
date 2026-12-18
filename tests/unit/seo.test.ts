import { describe, expect, it } from "vitest";
import { jsonLdScript, sharePreview } from "@/lib/seo";

describe("jsonLdScript", () => {
  it("cannot end the script tag early, and still reads back the same", () => {
    const name = "Shampoo</script><script>alert(1)</script> & co\u2028\u2029";
    const out = jsonLdScript({ name });
    expect(out).not.toMatch(/[<>&\u2028\u2029]/);
    expect(JSON.parse(out)).toEqual({ name });
  });
});

describe("sharePreview", () => {
  it("falls back to the shop's own picture", () => {
    expect(sharePreview("/shop").openGraph).toMatchObject({
      url: "/shop",
      siteName: "ClariPet",
      images: [{ url: "/opengraph-image.jpg" }],
    });
  });

  it("uses the product photo when there is one", () => {
    const photo = { url: "/images/products/a.webp", alt: "A" };
    expect(sharePreview("/product/a", photo).openGraph).toMatchObject({ images: [photo] });
  });
});
