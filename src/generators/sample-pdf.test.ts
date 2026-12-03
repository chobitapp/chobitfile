import { describe, expect, it } from "vitest";
import { SAMPLE_PDF_STYLES } from "../lib/types";
import { hasPdfEof, isPdfSignature } from "./pdf";
import { generateSamplePdf } from "./sample-pdf";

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
