import type { SamplePdfStyle } from "../lib/types";
import { createPdfEncryptor } from "./pdf-encryption";
import { PdfWriter } from "./pdf-writer";
import {
  createRandom,
  EN_HEADING_WORDS,
  JA_HEADINGS,
  JA_SENTENCES,
  LOREM_WORDS,
  pick,
  randomInt,
  SHAPE_COLORS,
  TABLE_CATEGORIES,
  TABLE_ITEM_ADJECTIVES,
  TABLE_ITEM_NOUNS,
} from "./sample-pdf-content";
import {
  EmbeddedFontSet,
  type FontRole,
  type PdfFontSet,
  StandardFontSet,
} from "./sample-pdf-fonts";
import type { TrueTypeFont } from "./truetype";

export type SamplePdfOptions = {
  pageCount: number;
  style: SamplePdfStyle;
  /** Info 辞書の CreationDate。省略時は現在時刻 */
  creationDate?: Date;
  /**
   * 埋め込むフォント。指定するとすべての文字をこのフォントで描き、使った字形だけを埋め込む。
   * 省略時は埋め込まず、標準フォントと日本語フォントを名前で参照する
   */
  embedFont?: TrueTypeFont;
  /**
   * 指定すると AES-256 で暗号化する。userPassword が空文字列なら開くのにパスワードが要らない。
   * 省略時は暗号化しない
   */
  encryption?: { userPassword: string };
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

function num(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "");
}

function toFullWidthDigits(n: number): string {
  return String(n).replace(/[0-9]/g, (d) =>
    String.fromCharCode(d.charCodeAt(0) + 0xfee0),
  );
}

/** コンテンツストリームの描画命令を貯める */
class Canvas {
  private readonly ops: string[] = [];

  constructor(private readonly fonts: PdfFontSet) {}

  measure(font: FontRole, size: number, text: string): number {
    return this.fonts.width(font, text, size);
  }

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

  text(font: FontRole, size: number, x: number, y: number, text: string): this {
    this.ops.push(
      `BT /${this.fonts.resourceName(font)} ${num(size)} Tf ${num(x)} ${num(y)} Td ${this.fonts.encode(font, text)} Tj ET`,
    );
    return this;
  }
}

function textRight(
  canvas: Canvas,
  font: FontRole,
  size: number,
  right: number,
  y: number,
  text: string,
) {
  canvas.text(font, size, right - canvas.measure(font, size, text), y, text);
}

function textCenter(
  canvas: Canvas,
  font: FontRole,
  size: number,
  centerX: number,
  y: number,
  text: string,
) {
  const w = canvas.measure(font, size, text);
  canvas.text(font, size, centerX - w / 2, y, text);
}

/** 英文を指定幅で単語単位に折り返す */
function wrapLatin(
  canvas: Canvas,
  text: string,
  size: number,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(" ")) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && canvas.measure("latin", size, candidate) > maxWidth) {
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

/** 日本語を 1 文字ずつ指定幅で折り返す。行頭禁則の文字は前の行にぶら下げる */
function wrapJapanese(
  canvas: Canvas,
  text: string,
  size: number,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  let current = "";
  let width = 0;
  for (const ch of text) {
    const w = canvas.measure("jaMincho", size, ch);
    if (current && width + w > maxWidth && !NO_LINE_START.has(ch)) {
      lines.push(current);
      current = "";
      width = 0;
    }
    current += ch;
    width += w;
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
    const paragraph = loremParagraph(random);
    for (const line of wrapLatin(canvas, paragraph, size, CONTENT_WIDTH)) {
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
  let y = headingY - 40;
  canvas.fillGray(0.15);
  while (y >= BODY_BOTTOM) {
    const paragraph = japaneseParagraph(random);
    for (const line of wrapJapanese(canvas, paragraph, size, CONTENT_WIDTH)) {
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
function renderPage(
  fonts: PdfFontSet,
  style: PageStyle,
  page: number,
  pageCount: number,
): string {
  if (style === "blank") return "";
  const canvas = new Canvas(fonts);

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

export async function generateSamplePdf(
  options: SamplePdfOptions,
): Promise<Uint8Array> {
  const { pageCount, style, encryption } = options;
  if (!Number.isInteger(pageCount) || pageCount <= 0) {
    throw new Error(`不正なページ数: ${pageCount}`);
  }

  // AES-256（/R 6）は PDF 1.7 の Adobe 拡張レベル 8 として宣言する。
  // PDF 2.0 と名乗るより、古い閲覧ソフトでも開ける見込みが高い
  const writer = new PdfWriter(encryption ? "1.7" : "1.4");
  const catalogId = writer.reserve();
  const pagesId = writer.reserve();
  const infoId = writer.add(
    `<< /Title (chobitfile sample PDF) /Producer (chobitfile) /CreationDate (${pdfDate(options.creationDate ?? new Date())}) >>`,
  );

  // 使った字形が決まるのは全ページを描いた後なので、リソースは番号だけ先に取る
  const fonts: PdfFontSet = options.embedFont
    ? new EmbeddedFontSet(options.embedFont)
    : new StandardFontSet();
  const resourcesId = writer.reserve();

  const pageIds: number[] = [];
  for (let page = 1; page <= pageCount; page++) {
    const content = renderPage(
      fonts,
      pageStyleAt(style, page),
      page,
      pageCount,
    );
    // 白紙ページは /Contents を持たせない（仕様上有効な空ページ）
    const contents =
      content === "" ? "" : ` /Contents ${writer.addStream(content)} 0 R`;
    pageIds.push(
      writer.add(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources ${resourcesId} 0 R${contents} >>`,
      ),
    );
  }

  const fontEntries = fonts.writeResources(writer);
  writer.set(
    resourcesId,
    fontEntries ? `<< /Font << ${fontEntries} >> >>` : "<< >>",
  );
  const extensions = encryption
    ? " /Extensions << /ADBE << /BaseVersion /1.7 /ExtensionLevel 8 >> >>"
    : "";
  writer.set(
    catalogId,
    `<< /Type /Catalog /Pages ${pagesId} 0 R${extensions} >>`,
  );
  writer.set(
    pagesId,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageCount} >>`,
  );

  if (encryption) {
    await writer.encrypt(await createPdfEncryptor(encryption));
  }
  return writer.build(catalogId, infoId);
}
