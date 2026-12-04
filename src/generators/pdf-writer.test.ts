import { describe, expect, it } from "vitest";
import type { PdfEncryptor } from "./pdf-encryption";
import { PdfWriter } from "./pdf-writer";

/** 受け取ったバイト列をそのまま返す。文字列の切り出し方だけを確かめるため */
const identityEncryptor: PdfEncryptor = {
  encryptDict: "<< /Filter /Standard >>",
  fileId: new Uint8Array(16),
  encrypt: async (data) => data,
};

function hexOf(text: string): string {
  return `<${Buffer.from(text, "latin1").toString("hex")}>`;
}

describe("PdfWriter#encrypt", () => {
  it("リテラル文字列と 16 進文字列を取り出して 16 進文字列に置き換える", async () => {
    const writer = new PdfWriter();
    const id = writer.add(
      String.raw`<< /A (a\(b\)c) /B (p(q)r) /C (x\\y\n\101) /D <414 2> /E [(s) /N] >>`,
    );
    await writer.encrypt(identityEncryptor);
    const text = Buffer.from(writer.build(id, id)).toString("latin1");

    expect(text).toContain(
      `<< /A ${hexOf("a(b)c")} /B ${hexOf("p(q)r")} /C ${hexOf("x\\y\nA")} /D ${hexOf("AB")} /E [${hexOf("s")} /N] >>`,
    );
  });

  it("/Encrypt 辞書を足し、トレーラーから参照する", async () => {
    const writer = new PdfWriter("1.7");
    const id = writer.add("<< /Type /Catalog >>");
    await writer.encrypt(identityEncryptor);
    const text = Buffer.from(writer.build(id, id)).toString("latin1");

    expect(text.startsWith("%PDF-1.7\n")).toBe(true);
    expect(text).toContain("2 0 obj\n<< /Filter /Standard >>\nendobj");
    expect(text).toContain(
      `/Encrypt 2 0 R /ID [<${"00".repeat(16)}> <${"00".repeat(16)}>]`,
    );
    expect(() => writer.reserve()).toThrow(/暗号化した後/);
  });
});
