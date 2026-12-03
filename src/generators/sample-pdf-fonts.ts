import type { PdfWriter } from "./pdf-writer";
import { latinTextWidth } from "./sample-pdf-content";
import type { TrueTypeFont } from "./truetype";

/** 描画側が指定するフォントの役割。実際のフォントはフォントセットが決める */
export type FontRole = "latin" | "latinBold" | "jaMincho" | "jaGothic";

/** ページの描画とフォントの実体をつなぐ。使った字形やフォントを覚えておき、最後に書き出す */
export interface PdfFontSet {
  /** Tf に渡すリソース名 */
  resourceName(role: FontRole): string;
  /** Tj に渡す文字列オペランド */
  encode(role: FontRole, text: string): string;
  /** 描画幅（pt） */
  width(role: FontRole, text: string, size: number): number;
  /** 使ったフォントのオブジェクトを書き出し、/Font 辞書の中身を返す */
  writeResources(writer: PdfWriter): string;
}

const STANDARD_RESOURCE_NAMES: Record<FontRole, string> = {
  latin: "F1",
  latinBold: "F2",
  jaMincho: "F3",
  jaGothic: "F4",
};

function isJapaneseRole(role: FontRole): boolean {
  return role === "jaMincho" || role === "jaGothic";
}

/**
 * フォントを埋め込まない。欧文は標準 14 フォントの Helvetica、
 * 日本語は HeiseiMin-W3 / HeiseiKakuGo-W5 を名前で参照し、ビューアが手持ちのフォントで代替表示する
 */
export class StandardFontSet implements PdfFontSet {
  private readonly used = new Set<FontRole>();

  resourceName(role: FontRole): string {
    return STANDARD_RESOURCE_NAMES[role];
  }

  encode(role: FontRole, text: string): string {
    this.used.add(role);
    if (isJapaneseRole(role)) {
      // UniJIS-UCS2-H は BMP の文字を UTF-16BE の 2 バイトで受け取る
      let hex = "";
      for (let i = 0; i < text.length; i++) {
        hex += text.charCodeAt(i).toString(16).padStart(4, "0");
      }
      return `<${hex}>`;
    }
    // WinAnsi で表せない文字を避けるため、欧文の素材は ASCII に限っている
    if (!/^[\x20-\x7e]*$/.test(text)) {
      throw new Error(`ASCII 以外の文字は Helvetica で描けません: ${text}`);
    }
    return `(${text.replace(/[\\()]/g, (c) => `\\${c}`)})`;
  }

  width(role: FontRole, text: string, size: number): number {
    if (isJapaneseRole(role)) {
      // /W で ASCII は半角幅、それ以外は全角幅（DW 1000）としている
      let units = 0;
      for (const ch of text) units += ch.charCodeAt(0) < 0x80 ? 500 : 1000;
      return (units * size) / 1000;
    }
    return latinTextWidth(
      text,
      size,
      role === "latinBold" ? "bold" : "regular",
    );
  }

  writeResources(writer: PdfWriter): string {
    const entries: string[] = [];
    const add = (role: FontRole, id: number) =>
      entries.push(`/${STANDARD_RESOURCE_NAMES[role]} ${id} 0 R`);

    if (this.used.has("latin")) {
      add(
        "latin",
        writer.add(
          "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        ),
      );
    }
    if (this.used.has("latinBold")) {
      add(
        "latinBold",
        writer.add(
          "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
        ),
      );
    }
    if (this.used.has("jaMincho")) {
      add(
        "jaMincho",
        addCjkFont(
          writer,
          "HeiseiMin-W3",
          "/Flags 6 /FontBBox [-123 -257 1001 910] /Ascent 723 /Descent -241 /CapHeight 709 /StemV 69",
        ),
      );
    }
    if (this.used.has("jaGothic")) {
      add(
        "jaGothic",
        addCjkFont(
          writer,
          "HeiseiKakuGo-W5",
          "/Flags 4 /FontBBox [-92 -250 1010 922] /Ascent 752 /Descent -221 /CapHeight 737 /StemV 114",
        ),
      );
    }
    return entries.join(" ");
  }
}

function addCjkFont(
  writer: PdfWriter,
  baseFont: string,
  descriptor: string,
): number {
  const descriptorId = writer.add(
    `<< /Type /FontDescriptor /FontName /${baseFont} ${descriptor} /ItalicAngle 0 >>`,
  );
  // CID 1〜95 は欧文のプロポーショナル字形、231〜632 は半角字形。どちらも半角幅として扱う
  const cidFontId = writer.add(
    `<< /Type /Font /Subtype /CIDFontType0 /BaseFont /${baseFont} /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor ${descriptorId} 0 R /DW 1000 /W [1 95 500 231 632 500] >>`,
  );
  return writer.add(
    `<< /Type /Font /Subtype /Type0 /BaseFont /${baseFont} /Encoding /UniJIS-UCS2-H /DescendantFonts [${cidFontId} 0 R] >>`,
  );
}

const EMBEDDED_RESOURCE_NAME = "E1";

function hex4(n: number): string {
  return n.toString(16).toUpperCase().padStart(4, "0");
}

/** UTF-16BE の 16 進表記（ToUnicode 用）。BMP 外はサロゲートペアになる */
function utf16Hex(char: string): string {
  let hex = "";
  for (let i = 0; i < char.length; i++) hex += hex4(char.charCodeAt(i));
  return hex;
}

/**
 * サブセットのフォント名に付ける 6 文字の大文字タグ。
 * 収録グリフから決めるので、同じ内容なら同じ名前になる
 */
function subsetTag(glyphIds: readonly number[]): string {
  let hash = 0x811c9dc5;
  for (const id of glyphIds) {
    hash = Math.imul(hash ^ id, 0x01000193) >>> 0;
  }
  // 26^6 は 2^32 より小さいので、32bit のハッシュ 1 つから 6 文字を取り出せる
  let tag = "";
  for (let i = 0; i < 6; i++) {
    tag += String.fromCharCode(65 + (hash % 26));
    hash = Math.floor(hash / 26);
  }
  return tag;
}

/**
 * TrueType フォントを 1 つ埋め込み、すべての役割をそのフォントで描く。
 * 使った字形だけをサブセットにし、文字コードはグリフ ID（Identity-H）にする
 */
export class EmbeddedFontSet implements PdfFontSet {
  /** グリフ ID → その字形で描いた文字（ToUnicode 用） */
  private readonly used = new Map<number, string>();

  constructor(private readonly font: TrueTypeFont) {}

  resourceName(): string {
    return EMBEDDED_RESOURCE_NAME;
  }

  encode(_role: FontRole, text: string): string {
    let hex = "";
    for (const char of text) {
      const glyphId = this.font.glyphIdOf(char.codePointAt(0) ?? 0);
      if (!this.used.has(glyphId)) this.used.set(glyphId, char);
      hex += hex4(glyphId);
    }
    return `<${hex}>`;
  }

  width(_role: FontRole, text: string, size: number): number {
    let units = 0;
    for (const char of text) {
      units += this.font.advanceWidth(
        this.font.glyphIdOf(char.codePointAt(0) ?? 0),
      );
    }
    return (units * size) / this.font.unitsPerEm;
  }

  writeResources(writer: PdfWriter): string {
    if (this.used.size === 0) return "";

    const font = this.font;
    const glyphIds = [...this.used.keys()].sort((a, b) => a - b);
    const scale = (n: number) => Math.round((n * 1000) / font.unitsPerEm);
    const baseFont = `${subsetTag(glyphIds)}+${font.postScriptName}`;

    const subset = font.subset(glyphIds);
    const fontFileId = writer.addBinaryStream(
      subset,
      `/Length1 ${subset.byteLength}`,
    );
    const [xMin, yMin, xMax, yMax] = font.bbox.map(scale);
    const descriptorId = writer.add(
      `<< /Type /FontDescriptor /FontName /${baseFont} /Flags 4 /FontBBox [${xMin} ${yMin} ${xMax} ${yMax}] /ItalicAngle ${font.italicAngle} /Ascent ${scale(font.ascent)} /Descent ${scale(font.descent)} /CapHeight ${scale(font.capHeight)} /StemV 80 /FontFile2 ${fontFileId} 0 R >>`,
    );

    // 連続するグリフ ID はまとめて「開始 ID [幅 幅 …]」の形にする
    const widths: string[] = [];
    let runStart = -1;
    let run: number[] = [];
    const flush = () => {
      if (run.length > 0) widths.push(`${runStart} [${run.join(" ")}]`);
    };
    for (const id of glyphIds) {
      if (run.length > 0 && id === runStart + run.length) {
        run.push(scale(font.advanceWidth(id)));
      } else {
        flush();
        runStart = id;
        run = [scale(font.advanceWidth(id))];
      }
    }
    flush();

    const cidFontId = writer.add(
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${baseFont} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptorId} 0 R /CIDToGIDMap /Identity /DW 1000 /W [${widths.join(" ")}] >>`,
    );
    const toUnicodeId = writer.addStream(this.toUnicodeCmap(glyphIds));
    const fontId = writer.add(
      `<< /Type /Font /Subtype /Type0 /BaseFont /${baseFont} /Encoding /Identity-H /DescendantFonts [${cidFontId} 0 R] /ToUnicode ${toUnicodeId} 0 R >>`,
    );
    return `/${EMBEDDED_RESOURCE_NAME} ${fontId} 0 R`;
  }

  /** テキストの検索・コピーができるよう、グリフ ID → 文字の対応を CMap にする */
  private toUnicodeCmap(glyphIds: readonly number[]): string {
    const lines = [
      "/CIDInit /ProcSet findresource begin",
      "12 dict begin",
      "begincmap",
      "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
      "/CMapName /Adobe-Identity-UCS def",
      "/CMapType 2 def",
      "1 begincodespacerange",
      "<0000> <FFFF>",
      "endcodespacerange",
    ];
    // bfchar は 1 ブロック 100 件まで
    for (let i = 0; i < glyphIds.length; i += 100) {
      const chunk = glyphIds.slice(i, i + 100);
      lines.push(`${chunk.length} beginbfchar`);
      for (const id of chunk) {
        lines.push(`<${hex4(id)}> <${utf16Hex(this.used.get(id) ?? "")}>`);
      }
      lines.push("endbfchar");
    }
    lines.push(
      "endcmap",
      "CMapName currentdict /CMap defineresource pop",
      "end",
      "end",
    );
    return lines.join("\n");
  }
}
