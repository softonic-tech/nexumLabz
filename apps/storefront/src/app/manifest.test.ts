import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import manifest, { MANIFEST_ICONS } from "./manifest";

const appDir = __dirname;
const publicDir = join(__dirname, "..", "..", "public");

/** Width and height straight from a PNG's IHDR chunk. */
function pngSize(path: string): { width: number; height: number } {
  const bytes = readFileSync(path);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe("favicon and manifest", () => {
  it("ships the browser-tab icons through Next's file conventions", () => {
    for (const file of ["favicon.ico", "icon.png", "apple-icon.png"]) {
      expect(existsSync(join(appDir, file)), file).toBe(true);
    }
  });

  it("points the manifest only at icons that exist, at the size it claims", () => {
    for (const icon of MANIFEST_ICONS) {
      const path = join(publicDir, icon.src);
      expect(existsSync(path), icon.src).toBe(true);
      const { width, height } = pngSize(path);
      expect(`${width}x${height}`).toBe(icon.sizes);
    }
  });

  it("names the store and starts at the home page", () => {
    const result = manifest();
    expect(result.name).toBe("Nexum Labs");
    expect(result.start_url).toBe("/");
    expect(result.icons).toHaveLength(MANIFEST_ICONS.length);
  });
});
