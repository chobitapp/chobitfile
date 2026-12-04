import { createCipheriv, createDecipheriv, createHash } from "node:crypto";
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
    async (style) => {
      const pdf = await generateSamplePdf({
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

  it("ストリームの /Length が実際の長さと一致する", async () => {
    const text = decode(
      await generateSamplePdf({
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

  it("同じ設定なら同じ内容になる", async () => {
    const options = {
      pageCount: 3,
      style: "table",
      creationDate: FIXED_DATE,
    } as const;
    expect(await generateSamplePdf(options)).toEqual(
      await generateSamplePdf(options),
    );
  });

  it("日本語を含むスタイルだけ日本語フォントを持つ", async () => {
    const ja = decode(
      await generateSamplePdf({ pageCount: 1, style: "japanese" }),
    );
    const en = decode(
      await generateSamplePdf({ pageCount: 1, style: "english" }),
    );
    expect(ja).toContain("/HeiseiMin-W3");
    expect(ja).toContain("/Encoding /UniJIS-UCS2-H");
    expect(en).not.toContain("/HeiseiMin-W3");
  });

  it("白紙ページはコンテンツを持たない", async () => {
    const text = decode(
      await generateSamplePdf({ pageCount: 3, style: "blank" }),
    );
    expect(text).not.toContain("/Contents");
    expect(text).not.toContain("stream");
  });

  it("mixed はページごとにスタイルを切り替える", async () => {
    const text = decode(
      await generateSamplePdf({ pageCount: 5, style: "mixed" }),
    );
    expect(text).toContain("/HeiseiKakuGo-W5");
    expect(text).toContain("(Table 3)");
    expect(text).toContain("(Shapes 4)");
    expect(text).toContain("(of 5)");
  });

  it.each([0, -1, 1.5, Number.NaN])(
    "不正なページ数 %s はエラー",
    async (pageCount) => {
      await expect(
        generateSamplePdf({ pageCount, style: "english" }),
      ).rejects.toThrow(/不正なページ数/);
    },
  );
});

describe("generateSamplePdf（フォント埋め込み）", () => {
  it.each(SAMPLE_PDF_STYLES)("%s で有効な PDF になる", async (style) => {
    const pdf = await generateSamplePdf({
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

  it("サブセットにしたフォントを ToUnicode 付きで埋め込む", async () => {
    const pdf = await generateSamplePdf({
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

  it("白紙ではフォントを埋め込まない", async () => {
    const text = decode(
      await generateSamplePdf({ pageCount: 2, style: "blank", embedFont }),
    );
    expect(text).not.toContain("/FontFile2");
    expect(text).toContain("/Resources");
  });

  it("本文素材の文字はすべて埋め込みフォントに収録されている", async () => {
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

/**
 * ISO 32000-2 の Algorithm 2.B を node:crypto で書き直したもの。
 * 実装と同じ間違いをしないよう、テスト側で独立に計算する
 */
function hashR6(
  password: Buffer,
  salt: Buffer,
  userData: Buffer = Buffer.alloc(0),
): Buffer {
  let k = createHash("sha256")
    .update(Buffer.concat([password, salt, userData]))
    .digest();
  let e = Buffer.alloc(0);
  for (let round = 0; round < 64 || (e.at(-1) ?? 0) > round - 32; round++) {
    const unit = Buffer.concat([password, k, userData]);
    const cipher = createCipheriv(
      "aes-128-cbc",
      k.subarray(0, 16),
      k.subarray(16, 32),
    ).setAutoPadding(false);
    e = Buffer.concat([
      cipher.update(Buffer.concat(Array(64).fill(unit))),
      cipher.final(),
    ]);
    const sum = e.subarray(0, 16).reduce((a, b) => a + b, 0);
    const algorithm = ["sha256", "sha384", "sha512"][sum % 3] ?? "sha256";
    k = createHash(algorithm).update(e).digest();
  }
  return k.subarray(0, 32);
}

function hexEntry(text: string, name: string): Buffer {
  const match = new RegExp(`/${name} <([0-9a-f]+)>`).exec(text);
  if (!match?.[1]) throw new Error(`/${name} がありません`);
  return Buffer.from(match[1], "hex");
}

/** ユーザーパスワードを確かめ、/UE からファイル鍵を取り出す。違えば null */
function fileKeyFor(text: string, password: string): Buffer | null {
  const pw = Buffer.from(password, "utf8");
  const u = hexEntry(text, "U");
  if (!hashR6(pw, u.subarray(32, 40)).equals(u.subarray(0, 32))) return null;
  const decipher = createDecipheriv(
    "aes-256-cbc",
    hashR6(pw, u.subarray(40, 48)),
    Buffer.alloc(16),
  ).setAutoPadding(false);
  return Buffer.concat([
    decipher.update(hexEntry(text, "UE")),
    decipher.final(),
  ]);
}

/** 先頭 16 バイトを IV として AES-256-CBC で復号する */
function decryptObject(fileKey: Buffer, data: Buffer): Buffer {
  const decipher = createDecipheriv(
    "aes-256-cbc",
    fileKey,
    data.subarray(0, 16),
  );
  return Buffer.concat([decipher.update(data.subarray(16)), decipher.final()]);
}

describe("generateSamplePdf（暗号化）", () => {
  it("AES-256 の /Encrypt 辞書と /ID を持つ PDF 1.7 になる", async () => {
    const pdf = await generateSamplePdf({
      pageCount: 3,
      style: "mixed",
      creationDate: FIXED_DATE,
      encryption: { userPassword: "s3cret!" },
    });
    const text = decode(pdf);
    expect(text.startsWith("%PDF-1.7\n")).toBe(true);
    expect(text).toContain("/ExtensionLevel 8");
    expect(text).toContain("/Filter /Standard /V 5 /R 6");
    expect(text).toContain("/CFM /AESV3");
    expect(text).toMatch(
      /trailer\n<< .* \/Encrypt \d+ 0 R \/ID \[<[0-9a-f]{32}> <[0-9a-f]{32}>\] >>/,
    );
    expect(text.match(/\/Type \/Page /g)).toHaveLength(3);
    expectValidXref(text);
  });

  it("正しいパスワードでだけファイル鍵を取り出せる", async () => {
    const text = decode(
      await generateSamplePdf({
        pageCount: 1,
        style: "english",
        encryption: { userPassword: "s3cret!" },
      }),
    );
    expect(fileKeyFor(text, "s3cret!")).toHaveLength(32);
    expect(fileKeyFor(text, "")).toBeNull();
    expect(fileKeyFor(text, "wrong")).toBeNull();

    // オーナーパスワードはユーザーパスワードと同じにしている
    const o = hexEntry(text, "O");
    expect(
      hashR6(Buffer.from("s3cret!"), o.subarray(32, 40), hexEntry(text, "U")),
    ).toEqual(o.subarray(0, 32));
  });

  it("パスワードなしは空のパスワードで開ける", async () => {
    const text = decode(
      await generateSamplePdf({
        pageCount: 1,
        style: "english",
        encryption: { userPassword: "" },
      }),
    );
    expect(fileKeyFor(text, "")).toHaveLength(32);
  });

  it("/Perms がすべてを許可する /P と一致する", async () => {
    const text = decode(
      await generateSamplePdf({
        pageCount: 1,
        style: "blank",
        encryption: { userPassword: "s3cret!" },
      }),
    );
    const fileKey = fileKeyFor(text, "s3cret!");
    if (!fileKey) throw new Error("ファイル鍵を取り出せません");
    const decipher = createDecipheriv(
      "aes-256-ecb",
      fileKey,
      null,
    ).setAutoPadding(false);
    const perms = Buffer.concat([
      decipher.update(hexEntry(text, "Perms")),
      decipher.final(),
    ]);
    expect(perms.subarray(8, 12).toString("latin1")).toBe("Tadb");
    expect(perms.readInt32LE(0)).toBe(-4);
    expect(text).toContain("/P -4 ");
  });

  it("文字列とストリームを暗号化し、ファイル鍵で元に戻せる", async () => {
    const pdf = await generateSamplePdf({
      pageCount: 2,
      style: "japanese",
      creationDate: FIXED_DATE,
      encryption: { userPassword: "s3cret!" },
    });
    // TextDecoder の latin1 は windows-1252 なので、バイトをそのまま文字にする
    const text = Buffer.from(pdf).toString("latin1");
    expect(text).not.toContain("chobitfile sample PDF");
    expect(text).not.toContain("(Adobe)");
    expect(text).not.toContain(" Tf ");

    const fileKey = fileKeyFor(text, "s3cret!");
    if (!fileKey) throw new Error("ファイル鍵を取り出せません");
    const title = /\/Title <([0-9a-f]+)>/.exec(text)?.[1] ?? "";
    expect(
      decryptObject(fileKey, Buffer.from(title, "hex")).toString("latin1"),
    ).toBe("chobitfile sample PDF");
    const registry = /\/Registry <([0-9a-f]+)>/.exec(text)?.[1] ?? "";
    expect(
      decryptObject(fileKey, Buffer.from(registry, "hex")).toString("latin1"),
    ).toBe("Adobe");

    const streams = [
      ...text.matchAll(/<< \/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g),
    ];
    expect(streams).toHaveLength(2);
    for (const [, length, body = ""] of streams) {
      expect(body.length).toBe(Number(length));
      // IV の 16 バイトと、パディング込みで 16 バイトの倍数の暗号文
      expect(body.length % 16).toBe(0);
      const content = decryptObject(fileKey, Buffer.from(body, "latin1"));
      expect(content.toString("latin1")).toContain(" Tf ");
    }
  });

  it("埋め込んだフォントのストリームも暗号化する", async () => {
    const pdf = await generateSamplePdf({
      pageCount: 1,
      style: "japanese",
      embedFont,
      encryption: { userPassword: "" },
    });
    const text = decode(pdf);
    const [, length, length1] =
      /\/Length (\d+) \/Length1 (\d+) >>\nstream\n/.exec(text) ?? [];
    // 暗号化で IV とパディングの分だけ長くなる
    expect(Number(length)).toBeGreaterThan(Number(length1));
    expectValidXref(text);
  });

  it("毎回異なる鍵で暗号化する", async () => {
    const options = {
      pageCount: 1,
      style: "english",
      creationDate: FIXED_DATE,
      encryption: { userPassword: "" },
    } as const;
    expect(await generateSamplePdf(options)).not.toEqual(
      await generateSamplePdf(options),
    );
  });
});
