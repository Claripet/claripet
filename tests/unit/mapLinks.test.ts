import { describe, expect, it } from "vitest";
import { coordsFromMapText, firstUrl, isShortMapLink } from "@/lib/mapLinks";

describe("coordsFromMapText", () => {
  it("reads bare coordinates", () => {
    expect(coordsFromMapText("-6.150536, 106.9077903")).toEqual({ latitude: -6.150536, longitude: 106.90779 });
    expect(coordsFromMapText("  -6.2,106.8  ")).toEqual({ latitude: -6.2, longitude: 106.8 });
  });

  it("prefers the place pin over the view centre", () => {
    const url =
      "https://www.google.com/maps/place/Jl.+Pelepah+Elok+III+Blok+QB2+No.7/@-6.1400000,106.9000000,17z/data=!3m1!4b1!4m6!3m5!1s0x2e69f54a3b319829:0xf4cc449cbc7275db!8m2!3d-6.150536!4d106.9077903!16s%2Fg%2F11c290k1pm?entry=ttu";
    expect(coordsFromMapText(url)).toEqual({ latitude: -6.150536, longitude: 106.90779 });
  });

  it("reads q= and query= links", () => {
    expect(coordsFromMapText("https://maps.google.com/?q=-6.1575,106.9087")).toEqual({ latitude: -6.1575, longitude: 106.9087 });
    expect(coordsFromMapText("https://www.google.com/maps/search/?api=1&query=-6.1575%2C106.9087")).toEqual({
      latitude: -6.1575,
      longitude: 106.9087,
    });
  });

  it("reads coordinates in the path", () => {
    expect(coordsFromMapText("https://www.google.com/maps/search/-6.1575,+106.9087?entry=tts")).toEqual({
      latitude: -6.1575,
      longitude: 106.9087,
    });
    expect(coordsFromMapText("https://www.google.com/maps/place/-6.1575,106.9087")).toEqual({
      latitude: -6.1575,
      longitude: 106.9087,
    });
  });

  it("falls back to the view centre", () => {
    expect(coordsFromMapText("https://www.google.com/maps/@-6.2088,106.8456,12z")).toEqual({ latitude: -6.2088, longitude: 106.8456 });
  });

  it("finds the link inside a WhatsApp share text", () => {
    const text = "Lokasi rumah saya\nhttps://www.google.com/maps?q=-6.1575,106.9087 ditunggu ya";
    expect(coordsFromMapText(text)).toEqual({ latitude: -6.1575, longitude: 106.9087 });
  });

  it("rejects points outside Indonesia and junk", () => {
    expect(coordsFromMapText("51.5072, -0.1276")).toBeNull();
    expect(coordsFromMapText("https://www.google.com/maps/place/Monas")).toBeNull();
    expect(coordsFromMapText("rumah saya dekat masjid")).toBeNull();
    expect(coordsFromMapText("")).toBeNull();
  });
});

describe("short links", () => {
  it("recognises maps.app.goo.gl and goo.gl/maps only", () => {
    expect(isShortMapLink("https://maps.app.goo.gl/AbCdEf123?g_st=iw")).toBe(true);
    expect(isShortMapLink("https://goo.gl/maps/AbCdEf123")).toBe(true);
    expect(isShortMapLink("https://goo.gl/other")).toBe(false);
    expect(isShortMapLink("https://evil.example/maps.app.goo.gl")).toBe(false);
    expect(isShortMapLink("javascript:alert(1)")).toBe(false);
  });

  it("pulls the first URL out of text", () => {
    expect(firstUrl("Dropped pin\nNear Kelapa Gading\nhttps://maps.app.goo.gl/AbC123),")).toBe("https://maps.app.goo.gl/AbC123");
    expect(firstUrl("no link here")).toBeNull();
  });
});
