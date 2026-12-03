import { concatBytes } from "../lib/bytes";

/**
 * PDF に埋め込むための最小限の TrueType（glyf アウトライン）読み取りとサブセット化。
 * OpenType の CFF アウトライン（OTTO）は扱わない。
 */

type TableRecord = { offset: number; length: number };

export type TrueTypeFont = {
  /** name テーブルの PostScript 名（PDF の名前に使える文字だけに整えたもの） */
  postScriptName: string;
  unitsPerEm: number;
  numGlyphs: number;
  /** フォント単位の外接矩形 [xMin, yMin, xMax, yMax] */
  bbox: readonly [number, number, number, number];
  ascent: number;
  descent: number;
  capHeight: number;
  italicAngle: number;
  /** 文字に対応するグリフ ID。収録していない文字は 0（.notdef） */
  glyphIdOf(codePoint: number): number;
  /** グリフの送り幅（フォント単位） */
  advanceWidth(glyphId: number): number;
  /**
   * 指定グリフだけアウトラインを残した TrueType を作る。
   * グリフ ID は振り直さないので、PDF 側は CIDToGIDMap /Identity のまま使える
   */
  subset(glyphIds: Iterable<number>): Uint8Array;
};

/** サブセットに残すテーブル。PDF の CIDFontType2 で描画に要るものだけ */
const SUBSET_TABLES = [
  "cvt ",
  "fpgm",
  "glyf",
  "head",
  "hhea",
  "hmtx",
  "loca",
  "maxp",
  "prep",
] as const;

// 複合グリフの components を読むためのフラグ
const ARG_1_AND_2_ARE_WORDS = 0x0001;
const WE_HAVE_A_SCALE = 0x0008;
const MORE_COMPONENTS = 0x0020;
const WE_HAVE_AN_X_AND_Y_SCALE = 0x0040;
const WE_HAVE_A_TWO_BY_TWO = 0x0080;

export function parseTrueType(bytes: Uint8Array): TrueTypeFont {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint32(0);
  if (version !== 0x00010000 && version !== 0x74727565) {
    throw new Error("TrueType（glyf アウトライン）のフォントではありません");
  }

  const tables = new Map<string, TableRecord>();
  const numTables = view.getUint16(4);
  for (let i = 0; i < numTables; i++) {
    const p = 12 + i * 16;
    const tag = String.fromCharCode(
      bytes[p] ?? 0,
      bytes[p + 1] ?? 0,
      bytes[p + 2] ?? 0,
      bytes[p + 3] ?? 0,
    );
    tables.set(tag, {
      offset: view.getUint32(p + 8),
      length: view.getUint32(p + 12),
    });
  }
  const table = (tag: string): TableRecord => {
    const record = tables.get(tag);
    if (!record) throw new Error(`フォントに ${tag} テーブルがありません`);
    return record;
  };

  const head = table("head").offset;
  const unitsPerEm = view.getUint16(head + 18);
  const bbox = [
    view.getInt16(head + 36),
    view.getInt16(head + 38),
    view.getInt16(head + 40),
    view.getInt16(head + 42),
  ] as const;
  const longLoca = view.getInt16(head + 50) === 1;

  const hhea = table("hhea").offset;
  const ascent = view.getInt16(hhea + 4);
  const descent = view.getInt16(hhea + 6);
  const numHMetrics = view.getUint16(hhea + 34);

  const numGlyphs = view.getUint16(table("maxp").offset + 4);

  // OS/2 の sCapHeight は version 2 以降にしかない。無ければ ascent から見積もる
  let capHeight = Math.round(ascent * 0.7);
  const os2 = tables.get("OS/2");
  if (os2 && os2.length >= 90 && view.getUint16(os2.offset) >= 2) {
    capHeight = view.getInt16(os2.offset + 88);
  }

  const post = tables.get("post");
  const italicAngle = post ? view.getInt32(post.offset + 4) / 65536 : 0;

  const hmtx = table("hmtx").offset;
  const advanceWidth = (glyphId: number): number => {
    const i = Math.min(glyphId, numHMetrics - 1);
    return view.getUint16(hmtx + i * 4);
  };

  const loca = table("loca").offset;
  const glyf = table("glyf");
  const glyphRange = (glyphId: number): [number, number] => {
    if (longLoca) {
      return [
        view.getUint32(loca + glyphId * 4),
        view.getUint32(loca + glyphId * 4 + 4),
      ];
    }
    return [
      view.getUint16(loca + glyphId * 2) * 2,
      view.getUint16(loca + glyphId * 2 + 2) * 2,
    ];
  };

  const glyphIdOf = createCmapLookup(view, table("cmap").offset);

  /** 複合グリフが参照する部品のグリフ ID */
  const componentsOf = (glyphId: number): number[] => {
    const [start, end] = glyphRange(glyphId);
    if (end - start < 10) return [];
    let p = glyf.offset + start;
    if (view.getInt16(p) >= 0) return [];
    p += 10;
    const components: number[] = [];
    for (;;) {
      const flags = view.getUint16(p);
      components.push(view.getUint16(p + 2));
      p += 4 + (flags & ARG_1_AND_2_ARE_WORDS ? 4 : 2);
      if (flags & WE_HAVE_A_SCALE) p += 2;
      else if (flags & WE_HAVE_AN_X_AND_Y_SCALE) p += 4;
      else if (flags & WE_HAVE_A_TWO_BY_TWO) p += 8;
      if (!(flags & MORE_COMPONENTS)) break;
    }
    return components;
  };

  const subset = (glyphIds: Iterable<number>): Uint8Array => {
    // .notdef と、複合グリフの部品をたどって残すグリフを決める
    const keep = new Set<number>([0]);
    const queue = [...glyphIds];
    while (queue.length > 0) {
      const id = queue.pop() as number;
      if (id < 0 || id >= numGlyphs || keep.has(id)) continue;
      keep.add(id);
      queue.push(...componentsOf(id));
    }

    // 残さないグリフは長さ 0 にして、loca（long 形式）を作り直す
    const glyphParts: Uint8Array[] = [];
    const newLoca = new DataView(new ArrayBuffer((numGlyphs + 1) * 4));
    let glyfLength = 0;
    for (let id = 0; id < numGlyphs; id++) {
      newLoca.setUint32(id * 4, glyfLength);
      if (!keep.has(id)) continue;
      const [start, end] = glyphRange(id);
      const data = bytes.subarray(glyf.offset + start, glyf.offset + end);
      const padded = new Uint8Array(align4(data.byteLength));
      padded.set(data);
      glyphParts.push(padded);
      glyfLength += padded.byteLength;
    }
    newLoca.setUint32(numGlyphs * 4, glyfLength);

    const newHead = bytes.slice(head, head + table("head").length);
    const headView = new DataView(newHead.buffer);
    headView.setUint32(8, 0); // checkSumAdjustment は最後に入れる
    headView.setInt16(50, 1); // indexToLocFormat = long

    const output = new Map<string, Uint8Array>();
    for (const tag of SUBSET_TABLES) {
      if (tag === "glyf") output.set(tag, concatBytes(glyphParts));
      else if (tag === "loca") output.set(tag, new Uint8Array(newLoca.buffer));
      else if (tag === "head") output.set(tag, newHead);
      else {
        const record = tables.get(tag);
        if (record) {
          output.set(
            tag,
            bytes.slice(record.offset, record.offset + record.length),
          );
        }
      }
    }
    return writeFont(output);
  };

  return {
    postScriptName: readPostScriptName(view, tables.get("name")),
    unitsPerEm,
    numGlyphs,
    bbox,
    ascent,
    descent,
    capHeight,
    italicAngle,
    glyphIdOf,
    advanceWidth,
    subset,
  };
}

function align4(n: number): number {
  return (n + 3) & ~3;
}

/** cmap から文字 → グリフ ID の対応を引く関数を作る。format 12 を優先し、無ければ format 4 */
function createCmapLookup(
  view: DataView,
  cmap: number,
): (codePoint: number) => number {
  const numSubtables = view.getUint16(cmap + 2);
  let format4: number | undefined;
  let format12: number | undefined;
  for (let i = 0; i < numSubtables; i++) {
    const p = cmap + 4 + i * 8;
    const platform = view.getUint16(p);
    const encoding = view.getUint16(p + 2);
    const offset = cmap + view.getUint32(p + 4);
    const isUnicode =
      platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!isUnicode) continue;
    const format = view.getUint16(offset);
    if (format === 12) format12 ??= offset;
    if (format === 4) format4 ??= offset;
  }

  if (format12 !== undefined) {
    const sub = format12;
    const numGroups = view.getUint32(sub + 12);
    return (codePoint) => {
      let lo = 0;
      let hi = numGroups - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const p = sub + 16 + mid * 12;
        const start = view.getUint32(p);
        const end = view.getUint32(p + 4);
        if (codePoint < start) hi = mid - 1;
        else if (codePoint > end) lo = mid + 1;
        else return view.getUint32(p + 8) + (codePoint - start);
      }
      return 0;
    };
  }

  if (format4 !== undefined) {
    const sub = format4;
    const segCount = view.getUint16(sub + 6) / 2;
    const endCodes = sub + 14;
    const startCodes = endCodes + segCount * 2 + 2;
    const idDeltas = startCodes + segCount * 2;
    const idRangeOffsets = idDeltas + segCount * 2;
    return (codePoint) => {
      if (codePoint > 0xffff) return 0;
      for (let i = 0; i < segCount; i++) {
        if (codePoint > view.getUint16(endCodes + i * 2)) continue;
        const start = view.getUint16(startCodes + i * 2);
        if (codePoint < start) return 0;
        const delta = view.getInt16(idDeltas + i * 2);
        const rangeOffsetPos = idRangeOffsets + i * 2;
        const rangeOffset = view.getUint16(rangeOffsetPos);
        if (rangeOffset === 0) return (codePoint + delta) & 0xffff;
        const glyph = view.getUint16(
          rangeOffsetPos + rangeOffset + (codePoint - start) * 2,
        );
        return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
      }
      return 0;
    };
  }

  throw new Error("フォントに Unicode の cmap がありません");
}

function readPostScriptName(
  view: DataView,
  name: TableRecord | undefined,
): string {
  const fallback = "EmbeddedFont";
  if (!name) return fallback;
  const count = view.getUint16(name.offset + 2);
  const strings = name.offset + view.getUint16(name.offset + 4);
  for (let i = 0; i < count; i++) {
    const p = name.offset + 6 + i * 12;
    const platform = view.getUint16(p);
    const nameId = view.getUint16(p + 6);
    if (nameId !== 6) continue;
    const length = view.getUint16(p + 8);
    const offset = strings + view.getUint16(p + 10);
    let text = "";
    // Windows（3）は UTF-16BE、Mac（1）は 1 バイト文字
    const step = platform === 3 || platform === 0 ? 2 : 1;
    for (let j = 0; j < length; j += step) {
      text += String.fromCharCode(
        step === 2 ? view.getUint16(offset + j) : view.getUint8(offset + j),
      );
    }
    const sanitized = text.replace(/[^A-Za-z0-9-]/g, "");
    if (sanitized) return sanitized;
  }
  return fallback;
}

function checksum(data: Uint8Array): number {
  const padded = new Uint8Array(align4(data.byteLength));
  padded.set(data);
  const view = new DataView(padded.buffer);
  let sum = 0;
  for (let i = 0; i < padded.byteLength; i += 4) {
    sum = (sum + view.getUint32(i)) >>> 0;
  }
  return sum;
}

/** テーブル群から TrueType ファイルを組み立て、head の checkSumAdjustment を入れる */
function writeFont(tables: Map<string, Uint8Array>): Uint8Array {
  const tags = [...tables.keys()].sort();
  const numTables = tags.length;
  const entrySelector = Math.floor(Math.log2(numTables));
  const searchRange = 2 ** entrySelector * 16;

  const headerLength = 12 + numTables * 16;
  let total = headerLength;
  for (const tag of tags) total += align4(tables.get(tag)?.byteLength ?? 0);

  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x00010000);
  view.setUint16(4, numTables);
  view.setUint16(6, searchRange);
  view.setUint16(8, entrySelector);
  view.setUint16(10, numTables * 16 - searchRange);

  let offset = headerLength;
  let headOffset = -1;
  tags.forEach((tag, i) => {
    const data = tables.get(tag) as Uint8Array;
    const p = 12 + i * 16;
    for (let c = 0; c < 4; c++) view.setUint8(p + c, tag.charCodeAt(c));
    view.setUint32(p + 4, checksum(data));
    view.setUint32(p + 8, offset);
    view.setUint32(p + 12, data.byteLength);
    out.set(data, offset);
    if (tag === "head") headOffset = offset;
    offset += align4(data.byteLength);
  });

  if (headOffset >= 0) {
    view.setUint32(headOffset + 8, (0xb1b0afba - checksum(out)) >>> 0);
  }
  return out;
}
