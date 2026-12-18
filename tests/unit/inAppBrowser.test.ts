import { describe, expect, it } from "vitest";
import { isInAppBrowser } from "@/lib/inAppBrowser";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const ANDROID = "AppleWebKit/537.36 (KHTML, like Gecko)";

describe("isInAppBrowser", () => {
  it.each([
    ["Instagram, iPhone", `${IPHONE} Mobile/22C152 Instagram 360.0.0.30.85 (iPhone14,5; iOS 18_2; id_ID)`],
    ["Instagram, Android", `Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A; wv) ${ANDROID} Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 360.0.0.52.192 Android`],
    ["Facebook, iPhone", `${IPHONE} Mobile/22C152 [FBAN/FBIOS;FBAV/490.0.0.34.101;FBDV/iPhone14,5]`],
    ["TikTok, iPhone", `${IPHONE} Mobile/22C152 musical_ly_37.5.0 JsSdk/2.0 NetType/WIFI WKWebView/1 BytedanceWebview/d8a21c6`],
    ["LINE, iPhone", `${IPHONE} Mobile/22C152 Safari Line/14.20.0`],
    ["any other Android app", `Mozilla/5.0 (Linux; Android 13; Redmi Note 12; wv) ${ANDROID} Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36`],
  ])("recognises %s", (_app, ua) => expect(isInAppBrowser(ua)).toBe(true));

  it.each([
    ["Safari, iPhone", `${IPHONE} Version/18.2 Mobile/15E148 Safari/604.1`],
    ["the shop on an iPhone home screen", `${IPHONE} Mobile/15E148`],
    ["Chrome, iPhone", `${IPHONE} CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1`],
    ["Chrome, Android", `Mozilla/5.0 (Linux; Android 10; K) ${ANDROID} Chrome/131.0.0.0 Mobile Safari/537.36`],
    ["Samsung Internet", `Mozilla/5.0 (Linux; Android 10; K) ${ANDROID} SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36`],
    ["Edge, Windows", `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${ANDROID} Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0`],
  ])("leaves %s alone", (_browser, ua) => expect(isInAppBrowser(ua)).toBe(false));
});
