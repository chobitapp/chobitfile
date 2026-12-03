import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseTrueType } from "./truetype";

const fontBytes = new Uint8Array(
  readFileSync(
    new URL("../../public/fonts/MPLUS1p-Regular.ttf", import.meta.url),
  ),
);
const font = parseTrueType(fontBytes);

/** グリフの glyf データ長（loca から読む） */
function glyphLength(bytes: Uint8Array, glyphId: number): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map<string, number>();
  for (let i = 0; i < view.getUint16(4); i++) {
    const p = 12 + i * 16;
    const tag = String.fromCharCode(...bytes.subarray(p, p + 4));
    tables.set(tag, view.getUint32(p + 8));
  }
  const head = tables.get("head") ?? 0;
  const loca = tables.get("loca") ?? 0;
  if (view.getInt16(head + 50) === 1) {
    return (
      view.getUint32(loca + glyphId * 4 + 4) -
      view.getUint32(loca + glyphId * 4)
    );
  }
  return (
    (view.getUint16(loca + glyphId * 2 + 2) -
      view.getUint16(loca + glyphId * 2)) *
    2
  );
}

function fontChecksum(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let sum = 0;
  for (let i = 0; i < bytes.byteLength; i += 4) {
    sum = (sum + view.getUint32(i)) >>> 0;
  }
  return sum;
}

describe("parseTrueType", () => {
  it("フォントの基本情報を読む", () => {
    expect(font.postScriptName).toBe("MPLUS1p-Regular");
    expect(font.unitsPerEm).toBe(1000);
    expect(font.numGlyphs).toBeGreaterThan(8000);
  });

  it("文字からグリフ ID と送り幅を引く", () => {
    const a = font.glyphIdOf("A".codePointAt(0) ?? 0);
    const kanji = font.glyphIdOf("章".codePointAt(0) ?? 0);
    expect(a).toBeGreaterThan(0);
    expect(kanji).toBeGreaterThan(0);
    expect(font.advanceWidth(kanji)).toBe(1000);
    expect(font.advanceWidth(a)).toBeLessThan(1000);
    // 収録していない文字（私用領域）は .notdef
    expect(font.glyphIdOf(0xe000)).toBe(0);
  });

  it("TrueType 以外は受け付けない", () => {
    expect(() => parseTrueType(new Uint8Array(64))).toThrow(/TrueType/);
  });
});

describe("TrueTypeFont.subset", () => {
  const kept = font.glyphIdOf("あ".codePointAt(0) ?? 0);
  const dropped = font.glyphIdOf("い".codePointAt(0) ?? 0);
  const subset = font.subset([kept]);

  it("指定したグリフだけアウトラインを残す", () => {
    expect(glyphLength(subset, kept)).toBe(glyphLength(fontBytes, kept));
    expect(glyphLength(subset, dropped)).toBe(0);
    expect(glyphLength(subset, 0)).toBe(glyphLength(fontBytes, 0));
    expect(subset.byteLength).toBeLessThan(fontBytes.byteLength / 10);
  });

  it("グリフ ID と送り幅は元のフォントと同じ", () => {
    const reparsedHead = new DataView(subset.buffer);
    expect(reparsedHead.getUint32(0)).toBe(0x00010000);
    // サブセットには cmap を入れないので、hmtx 経由で送り幅だけ比べる
    const view = new DataView(subset.buffer);
    let hmtx = 0;
    for (let i = 0; i < view.getUint16(4); i++) {
      const p = 12 + i * 16;
      if (String.fromCharCode(...subset.subarray(p, p + 4)) === "hmtx") {
        hmtx = view.getUint32(p + 8);
      }
    }
    expect(view.getUint16(hmtx + kept * 4)).toBe(font.advanceWidth(kept));
  });

  it("ファイル全体のチェックサムが仕様の値になる", () => {
    expect(fontChecksum(subset)).toBe(0xb1b0afba);
  });
});
