import type { Metadata } from "next";

/**
 * Shared SEO helpers.
 *
 * Product and article copy is written for the page body, where length is a
 * virtue. Meta descriptions are the opposite: Google renders roughly 155-160
 * characters and truncates the rest mid-word, so the value proposition never
 * reaches the SERP. These helpers keep the long-form copy intact for the page
 * and derive a short form for the `<head>`.
 */

/** Google renders ~155-160 chars of a description before truncating. */
const META_DESCRIPTION_MAX = 155;

/**
 * Shortens `text` to fit a meta description, cutting on a word boundary and
 * appending an ellipsis. Text already within budget is returned untouched, so
 * hand-written short descriptions pass through verbatim.
 */
export function metaDescription(
  text: string | undefined | null,
  max: number = META_DESCRIPTION_MAX,
): string {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;

  // Reserve one character for the ellipsis, then back up to the last space so
  // the snippet never ends on a half-word. The 0.6 floor guards against a
  // pathological input with no spaces near the end, where backing up would
  // throw away most of the budget.
  const slice = clean.slice(0, max - 1);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > max * 0.6 ? slice.slice(0, lastSpace) : slice;

  return `${cut.replace(/[,;:.\s]+$/, "")}…`;
}

/** The shop's own link picture: app/opengraph-image.jpg. */
const SHOP_PICTURE = { url: "/opengraph-image.jpg", width: 1200, height: 630, alt: "ClariPet" };

/**
 * How a page looks when its link is shared on WhatsApp, Instagram and others.
 *
 * A page's own `openGraph` replaces the layout's completely, so the shop name
 * and a picture have to be given every time. Title and description are left
 * out on purpose: Next takes them from the page itself.
 */
export function sharePreview(
  path: string,
  picture: { url: string; alt: string } = SHOP_PICTURE,
): Pick<Metadata, "openGraph" | "twitter"> {
  return {
    openGraph: { url: path, type: "website", siteName: "ClariPet", locale: "id_ID", images: [picture] },
    twitter: { card: "summary_large_image" },
  };
}

/**
 * `Offer.priceValidUntil` is required for Google product rich results, but
 * ClariPet prices have no real expiry. Emitting a rolling one-year horizon
 * satisfies the requirement without asserting a discount deadline that does
 * not exist.
 */
export function rollingPriceValidUntil(from: Date = new Date()): string {
  const until = new Date(from);
  until.setFullYear(until.getFullYear() + 1);
  return until.toISOString().split("T")[0];
}

/**
 * Serialise a JSON-LD object for injection into a <script type="application/ld+json">.
 *
 * `JSON.stringify` does not escape `<`, so any string that reaches the markup
 * containing `</script>` closes the tag early and everything after it is parsed
 * as HTML. Product names, category names and article titles are all
 * admin-authored and flow into this markup, which makes it a stored-XSS path —
 * and `script-src` still carries 'unsafe-inline', so injected script would run.
 *
 * Escaping `<` to its \u003c form is the standard fix: it is a no-op for JSON
 * consumers (the parser resolves the escape back to `<`) but leaves no literal
 * `</script>` in the HTML for the tokenizer to trip on. `&` and the line/
 * paragraph separators are escaped for the same class of reason.
 */
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
