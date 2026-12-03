import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SAMPLE_PDF_STYLES } from "../lib/types";
import { hasPdfEof, isPdfSignature } from "./pdf";
import { generateSamplePdf } from "./sample-pdf";
import { JA_HEADINGS, JA_SENTENCES } from "./sample-pdf-content";
import { parseTrueType } from "./truetype";

const embedFont = parseTrueType(
  new Uint8Array(
    readFileSync(
      new URL("../../public/fonts/MPLUS1p-Regular.ttf", import.meta.url),
    ),
  ),
);

const FIXED_DATE = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));

function decode(pdf: Uint8Array): string {
  return new TextDecoder("latin1").decode(pdf);
}

/** xref の各オフセットが `N 0 obj` の先頭を指しているか確かめる */
function expectValidXref(text: string) {
  const startxref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)?.[1]);
  expect(text.startsWith("xref\n", startxref)).toBe(true);

  const [, sizeText] = /xref\n0 (\d+)\n/.exec(text.slice(startxref)) ?? [];
  const size = Number(sizeText);
  const entries = text
    .slice(startxref)
    .split("\n")
    .slice(2, 2 + size);
  expect(entries[0]).toBe("0000000000 65535 f ");
  for (let id = 1; id < size; id++) {
    const offset = Number(entries[id]?.slice(0, 10));
    expect(text.startsWith(`${id} 0 obj\n`, offset)).toBe(true);
  }
}

describe("generateSamplePdf", () => {
  it.each(SAMPLE_PDF_STYLES)(
    "%s で指定ページ数の有効な PDF になる",
    (style) => {
      const pdf = generateSamplePdf({
        pageCount: 7,
        style,
        creationDate: FIXED_DATE,
      });
      const text = decode(pdf);

      expect(isPdfSignature(pdf)).toBe(true);
      expect(hasPdfEof(pdf)).toBe(true);
      expect(text).toContain("/Count 7");
      expect(text.match(/\/Type \/Page /g)).toHaveLength(7);
      expect(text).toContain("/CreationDate (D:20260102030405Z)");
      expectValidXref(text);
    },
  );

  it("ストリームの /Length が実際の長さと一致する", () => {
    const text = decode(
      generateSamplePdf({
        pageCount: 5,
        style: "mixed",
        creationDate: FIXED_DATE,
      }),
    );
    const streams = [
      ...text.matchAll(/<< \/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g),
    ];
    expect(streams.length).toBe(5);
    for (const [, length, body] of streams) {
      expect(body?.length).toBe(Number(length));
    }
  });

  it("同じ設定なら同じ内容になる", () => {
    const options = {
      pageCount: 3,
      style: "table",
      creationDate: FIXED_DATE,
    } as const;
    expect(generateSamplePdf(options)).toEqual(generateSamplePdf(options));
  });

  it("日本語を含むスタイルだけ日本語フォントを持つ", () => {
    const ja = decode(generateSamplePdf({ pageCount: 1, style: "japanese" }));
    const en = decode(generateSamplePdf({ pageCount: 1, style: "english" }));
    expect(ja).toContain("/HeiseiMin-W3");
    expect(ja).toContain("/Encoding /UniJIS-UCS2-H");
    expect(en).not.toContain("/HeiseiMin-W3");
  });

  it("白紙ページはコンテンツを持たない", () => {
    const text = decode(generateSamplePdf({ pageCount: 3, style: "blank" }));
    expect(text).not.toContain("/Contents");
    expect(text).not.toContain("stream");
  });

  it("mixed はページごとにスタイルを切り替える", () => {
    const text = decode(generateSamplePdf({ pageCount: 5, style: "mixed" }));
    expect(text).toContain("/HeiseiKakuGo-W5");
    expect(text).toContain("(Table 3)");
    expect(text).toContain("(Shapes 4)");
    expect(text).toContain("(of 5)");
  });

  it.each([0, -1, 1.5, Number.NaN])(
    "不正なページ数 %s はエラー",
    (pageCount) => {
      expect(() => generateSamplePdf({ pageCount, style: "english" })).toThrow(
        /不正なページ数/,
      );
    },
  );
});

describe("generateSamplePdf（フォント埋め込み）", () => {
  it.each(SAMPLE_PDF_STYLES)("%s で有効な PDF になる", (style) => {
    const pdf = generateSamplePdf({
      pageCount: 4,
      style,
      creationDate: FIXED_DATE,
      embedFont,
    });
    const text = decode(pdf);
    expect(text.match(/\/Type \/Page /g)).toHaveLength(4);
    expect(text).not.toContain("/Helvetica");
    expect(text).not.toContain("/HeiseiMin-W3");
    expectValidXref(text);
  });

  it("サブセットにしたフォントを ToUnicode 付きで埋め込む", () => {
    const pdf = generateSamplePdf({
      pageCount: 2,
      style: "japanese",
      creationDate: FIXED_DATE,
      embedFont,
    });
    const text = decode(pdf);
    expect(text).toMatch(/\/BaseFont \/[A-Z]{6}\+MPLUS1p-Regular/);
    expect(text).toContain("/Subtype /CIDFontType2");
    expect(text).toContain("/Encoding /Identity-H");
    expect(text).toContain("/CIDToGIDMap /Identity");
    expect(text).toMatch(/\/ToUnicode \d+ 0 R/);

    const [, length, length1] =
      /\/Length (\d+) \/Length1 (\d+) >>\nstream\n/.exec(text) ?? [];
    expect(Number(length)).toBe(Number(length1));
    expect(Number(length)).toBeLessThan(500_000);
  });

  it("白紙ではフォントを埋め込まない", () => {
    const text = decode(
      generateSamplePdf({ pageCount: 2, style: "blank", embedFont }),
    );
    expect(text).not.toContain("/FontFile2");
    expect(text).toContain("/Resources");
  });

  it("本文素材の文字はすべて埋め込みフォントに収録されている", () => {
    const chars = new Set([
      ...JA_SENTENCES.join(""),
      ...JA_HEADINGS.join(""),
      ..."第０１２３４５６７８９章　",
    ]);
    const missing = [...chars].filter(
      (ch) => embedFont.glyphIdOf(ch.codePointAt(0) ?? 0) === 0,
    );
    expect(missing).toEqual([]);
  });
});
