import { describe, expect, it } from "vitest";
import { palettes, type Colors } from "./theme";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [dark, bright] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (bright! + 0.05) / (dark! + 0.05);
}

// Every text-on-background pair the screens use. 4.5 is the WCAG AA minimum.
const PAIRS: [keyof Colors, (keyof Colors)[]][] = [
  ["background", ["ink", "inkMuted", "primary", "danger", "success", "accent"]],
  ["surface", ["ink", "inkMuted", "primary", "danger", "success", "accent"]],
  ["surfaceMuted", ["ink", "inkMuted", "primary"]],
  ["primarySoft", ["ink", "primary"]],
  ["accentSoft", ["ink", "accent"]],
  ["dangerSoft", ["ink", "danger"]],
  ["successSoft", ["ink", "success"]],
  ["primaryFill", ["white", "onFillMuted", "onFillDanger"]],
  ["bar", ["white"]],
];

describe("dark palette", () => {
  for (const [background, texts] of PAIRS) {
    it.each(texts)(`%s is readable on ${background}`, (text) => {
      expect(contrast(palettes.dark[text], palettes.dark[background])).toBeGreaterThanOrEqual(4.5);
    });
  }
});
