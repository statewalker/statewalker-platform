import { describe, expect, it } from "vitest";
import {
  fitScale,
  formatBytes,
  formatZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  scaleOf,
  stepZoom,
  wheelZoom,
} from "./zoom.js";

describe("fitScale", () => {
  it("shrinks a large image into the box, never enlarges a small one", () => {
    expect(fitScale({ width: 2000, height: 1000 }, { width: 1000, height: 1000 })).toBe(0.5);
    expect(fitScale({ width: 1000, height: 2000 }, { width: 1000, height: 500 })).toBe(0.25);
    expect(fitScale({ width: 320, height: 200 }, { width: 1000, height: 800 })).toBe(1);
  });
  it("is 1 for empty sizes", () => {
    expect(fitScale({ width: 0, height: 0 }, { width: 10, height: 10 })).toBe(1);
    expect(fitScale({ width: 10, height: 10 }, { width: -5, height: 10 })).toBe(1);
  });
  it("reads the zoom mode", () => {
    const image = { width: 400, height: 400 };
    expect(scaleOf("fit", image, { width: 200, height: 300 })).toBe(0.5);
    expect(scaleOf(2, image, { width: 200, height: 300 })).toBe(2);
  });
});

describe("stepZoom", () => {
  it("steps through the presets from any scale", () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.75);
    expect(stepZoom(0.8, 1)).toBe(1);
    expect(stepZoom(0.8, -1)).toBe(0.75);
  });
  it("stays at the ends", () => {
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
  });
});

describe("wheelZoom", () => {
  it("zooms in on wheel up, out on wheel down, within bounds", () => {
    expect(wheelZoom(1, -100)).toBeGreaterThan(1);
    expect(wheelZoom(1, 100)).toBeLessThan(1);
    expect(wheelZoom(15, -10_000)).toBe(MAX_ZOOM);
    expect(wheelZoom(0.1, 10_000)).toBe(MIN_ZOOM);
  });
});

describe("formatting", () => {
  it("formats zoom and sizes", () => {
    expect(formatZoom(0.333)).toBe("33%");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(256_307)).toBe("250.3 KB");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.0 MB");
  });
});
