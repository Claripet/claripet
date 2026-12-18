/**
 * True in the browsers built into apps such as Instagram, Facebook and TikTok.
 *
 * Google refuses to sign anyone in there (error "disallowed_useragent", see
 * https://developers.google.com/identity/protocols/oauth2/policies), so the
 * customer has to hear it from us instead of from Google's error page.
 *
 * Android marks every embedded browser with "; wv)". iPhone apps share no
 * marker, so the common ones are listed by name.
 */
export function isInAppBrowser(userAgent: string): boolean {
  return /; wv\)|Instagram|FBA[NV]\/|musical_ly|TikTok|BytedanceWebview|\bLine\//i.test(userAgent);
}
