import { utf8 } from "../lib/bytes";
import type { SamplePdfStyle } from "../lib/types";
import {
  createRandom,
  EN_HEADING_WORDS,
  JA_HEADINGS,
  JA_SENTENCES,
  type LatinFont,
  LOREM_WORDS,
  latinTextWidth,
  pick,
  randomInt,
  SHAPE_COLORS,
  TABLE_CATEGORIES,
  TABLE_ITEM_ADJECTIVES,
  TABLE_ITEM_NOUNS,
} from "./sample-pdf-content";

export type SamplePdfOptions = {
  pageCount: number;
  style: SamplePdfStyle;
  /** Info 辞書の CreationDate。省略時は現在時刻 */
  creationDate?: Date;
};

/** 1 ページに描く内容。mixed は生成時にこのどれかへ展開する */
type PageStyle = Exclude<SamplePdfStyle, "mixed">;

const MIXED_CYCLE: readonly PageStyle[] = [
  "english",
  "japanese",
  "table",
  "shapes",
  "numbers",
];

// A4 縦（pt）
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN_X = 56;
const MARGIN_TOP = 64;
const BODY_BOTTOM = 72;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const CONTENT_TOP = PAGE_HEIGHT - MARGIN_TOP;

/**
 * フォントのリソース名。
 * F3 / F4 は埋め込まない日本語フォントで、ビューアが手持ちの明朝・ゴシックで代替表示する。
 * 埋め込むと 1 MB を超える上に、フォントのライセンスも絡むため避けている。
 */
const FONT = {
  latin: "F1",
  latinBold: "F2",
  jaMincho: "F3",
  jaGothic: "F4",
} as const;

type FontKey = keyof typeof FONT;

function num(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "");
}

function escapeLatin(text: string): string {
  // ASCII 以外は WinAnsi で表せない文字を含みうるので、本文素材は ASCII に限っている
  if (!/^[\x20-\x7e]*$/.test(text)) {
    throw new Error(`ASCII 以外の文字は Helvetica で描けません: ${text}`);
  }
  return `(${text.replace(/[\\()]/g, (c) => `\\${c}`)})`;
}

/** UniJIS-UCS2-H 用に、BMP の文字を UTF-16BE の 16 進文字列にする */
function hexUcs2(text: string): string {
  let hex = "";
  for (let i = 0; i < text.length; i++) {
    hex += text.charCodeAt(i).toString(16).padStart(4, "0");
  }
  return `<${hex}>`;
}

function toFullWidthDigits(n: number): string {
  return String(n).replace(/[0-9]/g, (d) =>
    String.fromCharCode(d.charCodeAt(0) + 0xfee0),
  );
}

/** コンテンツストリームの描画命令を貯める */
class Canvas {
  private readonly ops: string[] = [];

  toString(): string {
    return this.ops.join("\n");
  }

  fillGray(g: number): this {
    this.ops.push(`${num(g)} g`);
    return this;
  }

  strokeGray(g: number): this {
    this.ops.push(`${num(g)} G`);
    return this;
  }

  fillRgb([r, g, b]: readonly [number, number, number]): this {
    this.ops.push(`${num(r)} ${num(g)} ${num(b)} rg`);
    return this;
  }

  strokeRgb([r, g, b]: readonly [number, number, number]): this {
    this.ops.push(`${num(r)} ${num(g)} ${num(b)} RG`);
    return this;
  }

  lineWidth(w: number): this {
    this.ops.push(`${num(w)} w`);
    return this;
  }

  rect(x: number, y: number, w: number, h: number, paint: "f" | "S"): this {
    this.ops.push(`${num(x)} ${num(y)} ${num(w)} ${num(h)} re ${paint}`);
    return this;
  }

  line(x1: number, y1: number, x2: number, y2: number): this {
    this.ops.push(`${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S`);
    return this;
  }

  polygon(points: readonly (readonly [number, number])[]): this {
    const [first, ...rest] = points;
    if (!first) return this;
    const path = [`${num(first[0])} ${num(first[1])} m`];
    for (const [x, y] of rest) path.push(`${num(x)} ${num(y)} l`);
    this.ops.push(`${path.join(" ")} h f`);
    return this;
  }

  /** 4 本のベジェ曲線で円を近似する */
  circle(cx: number, cy: number, r: number): this {
    const k = r * 0.5523;
    this.ops.push(
      [
        `${num(cx + r)} ${num(cy)} m`,
        `${num(cx + r)} ${num(cy + k)} ${num(cx + k)} ${num(cy + r)} ${num(cx)} ${num(cy + r)} c`,
        `${num(cx - k)} ${num(cy + r)} ${num(cx - r)} ${num(cy + k)} ${num(cx - r)} ${num(cy)} c`,
        `${num(cx - r)} ${num(cy - k)} ${num(cx - k)} ${num(cy - r)} ${num(cx)} ${num(cy - r)} c`,
        `${num(cx + k)} ${num(cy - r)} ${num(cx + r)} ${num(cy - k)} ${num(cx + r)} ${num(cy)} c`,
        "f",
      ].join(" "),
    );
    return this;
  }

  text(font: FontKey, size: number, x: number, y: number, text: string): this {
    const encoded =
      font === "jaMincho" || font === "jaGothic"
        ? hexUcs2(text)
        : escapeLatin(text);
    this.ops.push(
      `BT /${FONT[font]} ${num(size)} Tf ${num(x)} ${num(y)} Td ${encoded} Tj ET`,
    );
    return this;
  }
}

function latinFontOf(font: "latin" | "latinBold"): LatinFont {
  return font === "latinBold" ? "bold" : "regular";
}

function textRight(
  canvas: Canvas,
  font: "latin" | "latinBold",
  size: number,
  right: number,
  y: number,
  text: string,
) {
  const w = latinTextWidth(text, size, latinFontOf(font));
  canvas.text(font, size, right - w, y, text);
}

function textCenter(
  canvas: Canvas,
  font: "latin" | "latinBold",
  size: number,
  centerX: number,
  y: number,
  text: string,
) {
  const w = latinTextWidth(text, size, latinFontOf(font));
  canvas.text(font, size, centerX - w / 2, y, text);
}

/** 英文を指定幅で単語単位に折り返す */
function wrapLatin(text: string, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(" ")) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && latinTextWidth(candidate, size) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** 行頭に来てはいけない文字（簡易な禁則処理） */
const NO_LINE_START = new Set([..."、。，．」』）！？ー・"]);

/** 日本語を 1 行の文字数で折り返す。行頭禁則の文字は前の行にぶら下げる */
function wrapJapanese(text: string, charsPerLine: number): string[] {
  const chars = [...text];
  const lines: string[] = [];
  let current = "";
  let count = 0;
  for (const ch of chars) {
    if (count >= charsPerLine && !NO_LINE_START.has(ch)) {
      lines.push(current);
      current = "";
      count = 0;
    }
    current += ch;
    count++;
  }
  if (current) lines.push(current);
  return lines;
}

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function loremParagraph(random: () => number): string {
  const sentences: string[] = [];
  const sentenceCount = randomInt(3, 6, random);
  for (let s = 0; s < sentenceCount; s++) {
    const words: string[] = [];
    const wordCount = randomInt(6, 14, random);
    for (let w = 0; w < wordCount; w++) words.push(pick(LOREM_WORDS, random));
    sentences.push(`${capitalize(words.join(" "))}.`);
  }
  return sentences.join(" ");
}

function japaneseParagraph(random: () => number): string {
  const sentences: string[] = [];
  const count = randomInt(3, 6, random);
  for (let s = 0; s < count; s++) sentences.push(pick(JA_SENTENCES, random));
  return `　${sentences.join("")}`;
}

function drawHeadingRule(canvas: Canvas, y: number) {
  canvas
    .strokeGray(0.8)
    .lineWidth(0.75)
    .line(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y);
}

function drawEnglishPage(canvas: Canvas, page: number, random: () => number) {
  const headingY = CONTENT_TOP - 20;
  canvas
    .fillGray(0)
    .text(
      "latinBold",
      20,
      MARGIN_X,
      headingY,
      `${page}. ${pick(EN_HEADING_WORDS, random)}`,
    );
  drawHeadingRule(canvas, headingY - 12);

  const size = 10.5;
  const leading = 15;
  let y = headingY - 40;
  canvas.fillGray(0.15);
  while (y >= BODY_BOTTOM) {
    for (const line of wrapLatin(loremParagraph(random), size, CONTENT_WIDTH)) {
      if (y < BODY_BOTTOM) break;
      canvas.text("latin", size, MARGIN_X, y, line);
      y -= leading;
    }
    y -= 8;
  }
}

function drawJapanesePage(canvas: Canvas, page: number, random: () => number) {
  const headingY = CONTENT_TOP - 20;
  canvas
    .fillGray(0)
    .text(
      "jaGothic",
      18,
      MARGIN_X,
      headingY,
      `第${toFullWidthDigits(page)}章　${pick(JA_HEADINGS, random)}`,
    );
  drawHeadingRule(canvas, headingY - 12);

  const size = 10.5;
  const leading = 18;
  const charsPerLine = Math.floor(CONTENT_WIDTH / size);
  let y = headingY - 40;
  canvas.fillGray(0.15);
  while (y >= BODY_BOTTOM) {
    for (const line of wrapJapanese(japaneseParagraph(random), charsPerLine)) {
      if (y < BODY_BOTTOM) break;
      canvas.text("jaMincho", size, MARGIN_X, y, line);
      y -= leading;
    }
    y -= 6;
  }
}

type TableColumn = {
  label: string;
  width: number;
  align: "left" | "right";
};

const TABLE_COLUMNS: readonly TableColumn[] = [
  { label: "No.", width: 40, align: "right" },
  { label: "Item", width: 150, align: "left" },
  { label: "Category", width: 90, align: "left" },
  { label: "Qty", width: 45, align: "right" },
  { label: "Unit Price", width: 75, align: "right" },
  { label: "Amount", width: CONTENT_WIDTH - 400, align: "right" },
];

const TABLE_ROW_HEIGHT = 20;
const TABLE_CELL_PADDING = 6;
const TABLE_HEADER_COLOR = [0.2, 0.29, 0.37] as const;

function formatMoney(n: number): string {
  return n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function drawTablePage(canvas: Canvas, page: number, random: () => number) {
  const titleY = CONTENT_TOP - 16;
  const tableTop = titleY - 36;
  const bodyRows = Math.floor((tableTop - BODY_BOTTOM) / TABLE_ROW_HEIGHT) - 1;
  const firstNo = (page - 1) * bodyRows + 1;

  canvas.fillGray(0).text("latinBold", 16, MARGIN_X, titleY, `Table ${page}`);
  canvas
    .fillGray(0.45)
    .text(
      "latin",
      9,
      MARGIN_X,
      titleY - 16,
      `Rows ${firstNo} - ${firstNo + bodyRows - 1}`,
    );

  const rows: string[][] = [TABLE_COLUMNS.map((c) => c.label)];
  for (let i = 0; i < bodyRows; i++) {
    const qty = randomInt(1, 50, random);
    const price = randomInt(100, 50_000, random) / 100;
    rows.push([
      String(firstNo + i),
      `${pick(TABLE_ITEM_ADJECTIVES, random)} ${pick(TABLE_ITEM_NOUNS, random)}`,
      pick(TABLE_CATEGORIES, random),
      String(qty),
      formatMoney(price),
      formatMoney(qty * price),
    ]);
  }

  rows.forEach((cells, rowIndex) => {
    const rowTop = tableTop - rowIndex * TABLE_ROW_HEIGHT;
    const rowBottom = rowTop - TABLE_ROW_HEIGHT;
    const isHeader = rowIndex === 0;
    if (isHeader) {
      canvas
        .fillRgb(TABLE_HEADER_COLOR)
        .rect(MARGIN_X, rowBottom, CONTENT_WIDTH, TABLE_ROW_HEIGHT, "f");
      canvas.fillGray(1);
    } else {
      if (rowIndex % 2 === 0) {
        canvas
          .fillGray(0.95)
          .rect(MARGIN_X, rowBottom, CONTENT_WIDTH, TABLE_ROW_HEIGHT, "f");
      }
      canvas.fillGray(0.1);
    }

    const font = isHeader ? "latinBold" : "latin";
    const baseline = rowBottom + 6.5;
    let x = MARGIN_X;
    TABLE_COLUMNS.forEach((column, i) => {
      const text = cells[i] ?? "";
      if (column.align === "right") {
        textRight(
          canvas,
          font,
          9,
          x + column.width - TABLE_CELL_PADDING,
          baseline,
          text,
        );
      } else {
        canvas.text(font, 9, x + TABLE_CELL_PADDING, baseline, text);
      }
      x += column.width;
    });

    canvas
      .strokeGray(0.82)
      .lineWidth(0.5)
      .line(MARGIN_X, rowBottom, PAGE_WIDTH - MARGIN_X, rowBottom);
  });

  const tableBottom = tableTop - rows.length * TABLE_ROW_HEIGHT;
  canvas
    .strokeGray(0.6)
    .lineWidth(0.75)
    .rect(MARGIN_X, tableBottom, CONTENT_WIDTH, tableTop - tableBottom, "S");
}

function drawShapesPage(canvas: Canvas, page: number, random: () => number) {
  const titleY = CONTENT_TOP - 16;
  canvas.fillGray(0).text("latinBold", 16, MARGIN_X, titleY, `Shapes ${page}`);

  const left = MARGIN_X;
  const right = PAGE_WIDTH - MARGIN_X;
  const bottom = BODY_BOTTOM + 8;
  const top = titleY - 24;
  const shapeCount = randomInt(10, 16, random);

  for (let i = 0; i < shapeCount; i++) {
    const color = pick(SHAPE_COLORS, random);
    const kind = randomInt(0, 3, random);
    if (kind === 0) {
      const w = randomInt(40, 180, random);
      const h = randomInt(40, 180, random);
      const x = left + random() * (right - left - w);
      const y = bottom + random() * (top - bottom - h);
      canvas.fillRgb(color).rect(x, y, w, h, "f");
    } else if (kind === 1) {
      const r = randomInt(20, 80, random);
      const cx = left + r + random() * (right - left - r * 2);
      const cy = bottom + r + random() * (top - bottom - r * 2);
      canvas.fillRgb(color).circle(cx, cy, r);
    } else if (kind === 2) {
      const size = randomInt(60, 180, random);
      const x = left + random() * (right - left - size);
      const y = bottom + random() * (top - bottom - size);
      canvas.fillRgb(color).polygon([
        [x, y],
        [x + size, y],
        [x + size / 2, y + size * 0.87],
      ]);
    } else {
      const x1 = left + random() * (right - left);
      const y1 = bottom + random() * (top - bottom);
      const x2 = left + random() * (right - left);
      const y2 = bottom + random() * (top - bottom);
      canvas
        .strokeRgb(color)
        .lineWidth(randomInt(2, 10, random))
        .line(x1, y1, x2, y2);
    }
  }
}

function drawNumbersPage(canvas: Canvas, page: number, pageCount: number) {
  // フッター（y=32）に掛からない位置に枠を置く
  const inset = 48;
  canvas
    .strokeGray(0.8)
    .lineWidth(1)
    .rect(inset, inset, PAGE_WIDTH - inset * 2, PAGE_HEIGHT - inset * 2, "S");

  const centerX = PAGE_WIDTH / 2;
  const centerY = PAGE_HEIGHT / 2;
  canvas.fillGray(0.5);
  textCenter(canvas, "latinBold", 16, centerX, centerY + 150, "PAGE");
  canvas.fillGray(0.1);
  textCenter(canvas, "latinBold", 180, centerX, centerY - 40, String(page));
  canvas.fillGray(0.5);
  textCenter(canvas, "latin", 28, centerX, centerY - 110, `of ${pageCount}`);
}

function drawFooter(canvas: Canvas, page: number, pageCount: number) {
  canvas.fillGray(0.55);
  textCenter(
    canvas,
    "latin",
    8,
    PAGE_WIDTH / 2,
    32,
    `chobitfile sample PDF  |  Page ${page} of ${pageCount}`,
  );
}

function pageStyleAt(style: SamplePdfStyle, page: number): PageStyle {
  if (style !== "mixed") return style;
  return MIXED_CYCLE[(page - 1) % MIXED_CYCLE.length] as PageStyle;
}

/** 1 ページ分のコンテンツストリーム。白紙は空文字列 */
function renderPage(style: PageStyle, page: number, pageCount: number): string {
  if (style === "blank") return "";
  const canvas = new Canvas();

  // ページ番号だけで決まる seed にして、同じ設定なら毎回同じ内容にする
  const random = createRandom(page * 7919 + 17);
  switch (style) {
    case "english":
      drawEnglishPage(canvas, page, random);
      break;
    case "japanese":
      drawJapanesePage(canvas, page, random);
      break;
    case "table":
      drawTablePage(canvas, page, random);
      break;
    case "shapes":
      drawShapesPage(canvas, page, random);
      break;
    case "numbers":
      drawNumbersPage(canvas, page, pageCount);
      break;
  }
  drawFooter(canvas, page, pageCount);
  return canvas.toString();
}

function pdfDate(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `D:${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}Z`;
}

/** PDF のオブジェクトを番号順に貯め、最後に xref 付きで書き出す */
class PdfWriter {
  private readonly bodies: (string | null)[] = [];

  /** 番号だけ先に確保する（前方参照用） */
  reserve(): number {
    this.bodies.push(null);
    return this.bodies.length;
  }

  set(id: number, body: string): void {
    this.bodies[id - 1] = body;
  }

  add(body: string): number {
    const id = this.reserve();
    this.set(id, body);
    return id;
  }

  addStream(content: string): number {
    return this.add(
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    );
  }

  build(rootId: number, infoId: number): Uint8Array {
    // 2 行目のコメントに非 ASCII を入れ、転送時にバイナリとして扱わせる
    const header = new Uint8Array([
      ...utf8("%PDF-1.4\n"),
      0x25,
      0xe2,
      0xe3,
      0xcf,
      0xd3,
      0x0a,
    ]);

    // オブジェクト本体はすべて ASCII なので、文字数 = バイト数として位置を数える
    const chunks: string[] = [];
    const offsets: number[] = [];
    let offset = header.byteLength;
    this.bodies.forEach((body, i) => {
      if (body === null) {
        throw new Error(`PDF オブジェクト ${i + 1} が未設定です`);
      }
      const chunk = `${i + 1} 0 obj\n${body}\nendobj\n`;
      offsets.push(offset);
      chunks.push(chunk);
      offset += chunk.length;
    });

    const size = this.bodies.length + 1;
    const xref = [
      "xref",
      `0 ${size}`,
      "0000000000 65535 f ",
      ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n `),
      "trailer",
      `<< /Size ${size} /Root ${rootId} 0 R /Info ${infoId} 0 R >>`,
      "startxref",
      String(offset),
      "%%EOF",
      "",
    ].join("\n");

    const body = chunks.join("") + xref;
    if (/[^\n\x20-\x7e]/.test(body)) {
      throw new Error("PDF 本体に印字可能な ASCII 以外の文字が混ざっています");
    }
    const bodyBytes = utf8(body);
    const out = new Uint8Array(header.byteLength + bodyBytes.byteLength);
    out.set(header, 0);
    out.set(bodyBytes, header.byteLength);
    return out;
  }
}

function addJapaneseFont(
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

export function generateSamplePdf(options: SamplePdfOptions): Uint8Array {
  const { pageCount, style } = options;
  if (!Number.isInteger(pageCount) || pageCount <= 0) {
    throw new Error(`不正なページ数: ${pageCount}`);
  }

  const writer = new PdfWriter();
  const catalogId = writer.reserve();
  const pagesId = writer.reserve();
  const infoId = writer.add(
    `<< /Title (chobitfile sample PDF) /Producer (chobitfile) /CreationDate (${pdfDate(options.creationDate ?? new Date())}) >>`,
  );

  const fonts = [
    `/${FONT.latin} ${writer.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")} 0 R`,
    `/${FONT.latinBold} ${writer.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")} 0 R`,
  ];
  if (style === "japanese" || style === "mixed") {
    const mincho = addJapaneseFont(
      writer,
      "HeiseiMin-W3",
      "/Flags 6 /FontBBox [-123 -257 1001 910] /Ascent 723 /Descent -241 /CapHeight 709 /StemV 69",
    );
    const gothic = addJapaneseFont(
      writer,
      "HeiseiKakuGo-W5",
      "/Flags 4 /FontBBox [-92 -250 1010 922] /Ascent 752 /Descent -221 /CapHeight 737 /StemV 114",
    );
    fonts.push(`/${FONT.jaMincho} ${mincho} 0 R`);
    fonts.push(`/${FONT.jaGothic} ${gothic} 0 R`);
  }
  const resourcesId = writer.add(`<< /Font << ${fonts.join(" ")} >> >>`);

  const pageIds: number[] = [];
  for (let page = 1; page <= pageCount; page++) {
    const content = renderPage(pageStyleAt(style, page), page, pageCount);
    // 白紙ページは /Contents を持たせない（仕様上有効な空ページ）
    const contents =
      content === "" ? "" : ` /Contents ${writer.addStream(content)} 0 R`;
    pageIds.push(
      writer.add(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources ${resourcesId} 0 R${contents} >>`,
      ),
    );
  }

  writer.set(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  writer.set(
    pagesId,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageCount} >>`,
  );

  return writer.build(catalogId, infoId);
}
