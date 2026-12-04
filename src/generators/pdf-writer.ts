import { concatBytes, utf8 } from "../lib/bytes";
import { type PdfEncryptor, pdfHexString } from "./pdf-encryption";

/**
 * 辞書や配列だけのオブジェクトと、ストリームを持つオブジェクト。
 * ストリームの /Length は書き出すときに data の長さから決める
 */
type ObjectBody = string | { extraDict: string; data: Uint8Array };

/** 印字可能な ASCII と改行だけか（文字数 = バイト数として扱えるか） */
function assertAscii(text: string) {
  if (/[^\n\x20-\x7e]/.test(text)) {
    throw new Error("PDF 本体に印字可能な ASCII 以外の文字が混ざっています");
  }
}

/** 文字列オブジェクトのバイト列か、それ以外の地の文 */
type Segment = string | Uint8Array;

const ESCAPES: Record<string, number> = {
  n: 0x0a,
  r: 0x0d,
  t: 0x09,
  b: 0x08,
  f: 0x0c,
};

/**
 * オブジェクトの本文を、文字列オブジェクト（`(...)` と `<...>`）とそれ以外に分ける。
 * 暗号化するときに文字列だけを取り出して置き換えるために使う
 */
function splitStrings(body: string): Segment[] {
  const segments: Segment[] = [];
  let text = "";
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === "<" && body[i + 1] === "<") {
      text += "<<";
      i += 2;
    } else if (ch === "<") {
      const end = body.indexOf(">", i);
      if (end < 0) throw new Error("16 進文字列が閉じていません");
      const digits = body.slice(i + 1, end).replace(/\s/g, "");
      const padded = digits.length % 2 === 0 ? digits : `${digits}0`;
      const bytes = new Uint8Array(padded.length / 2);
      for (let j = 0; j < bytes.length; j++) {
        bytes[j] = Number.parseInt(padded.slice(j * 2, j * 2 + 2), 16);
      }
      segments.push(text, bytes);
      text = "";
      i = end + 1;
    } else if (ch === "(") {
      const bytes: number[] = [];
      let depth = 1;
      i++;
      while (depth > 0) {
        if (i >= body.length) throw new Error("文字列が閉じていません");
        const c = body[i] as string;
        if (c === "\\") {
          const next = body[i + 1] ?? "";
          const octal = /^[0-7]{1,3}/.exec(body.slice(i + 1, i + 4));
          if (octal) {
            bytes.push(Number.parseInt(octal[0], 8) & 0xff);
            i += 1 + octal[0].length;
          } else if (next === "\n") {
            // 行末の \ は改行ごと無視する（行の継続）
            i += 2;
          } else {
            bytes.push(ESCAPES[next] ?? next.charCodeAt(0));
            i += 2;
          }
          continue;
        }
        if (c === "(") depth++;
        if (c === ")") depth--;
        if (depth > 0) bytes.push(c.charCodeAt(0));
        i++;
      }
      segments.push(text, new Uint8Array(bytes));
      text = "";
    } else {
      text += ch;
      i++;
    }
  }
  segments.push(text);
  return segments;
}

/** 本文の文字列オブジェクトをすべて暗号化し、16 進文字列に置き換える */
async function encryptStrings(
  body: string,
  encryptor: PdfEncryptor,
): Promise<string> {
  const parts = await Promise.all(
    splitStrings(body).map(async (segment) =>
      typeof segment === "string"
        ? segment
        : pdfHexString(await encryptor.encrypt(segment)),
    ),
  );
  return parts.join("");
}

/** PDF のオブジェクトを番号順に貯め、最後に xref 付きで書き出す */
export class PdfWriter {
  private readonly bodies: (ObjectBody | null)[] = [];
  private encryption: { encryptId: number; fileId: Uint8Array } | null = null;

  /** @param version ヘッダーに書く PDF のバージョン */
  constructor(private readonly version = "1.4") {}

  /** 番号だけ先に確保する（前方参照用） */
  reserve(): number {
    if (this.encryption) {
      throw new Error("暗号化した後にはオブジェクトを足せません");
    }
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

  /** ASCII のストリーム（コンテンツストリームや CMap） */
  addStream(content: string): number {
    assertAscii(content);
    return this.addBinaryStream(utf8(content));
  }

  /**
   * バイナリのストリーム。extraDict は /Length 以外の辞書項目
   */
  addBinaryStream(data: Uint8Array, extraDict = ""): number {
    const id = this.reserve();
    this.bodies[id - 1] = { extraDict, data };
    return id;
  }

  /**
   * それまでに足したオブジェクトの文字列とストリームをすべて暗号化し、
   * /Encrypt 辞書を足す。すべてのオブジェクトを設定した後、build の前に呼ぶ
   */
  async encrypt(encryptor: PdfEncryptor): Promise<void> {
    if (this.encryption) throw new Error("すでに暗号化しています");
    await Promise.all(
      this.bodies.map(async (body, i) => {
        if (body === null) {
          throw new Error(`PDF オブジェクト ${i + 1} が未設定です`);
        }
        this.bodies[i] =
          typeof body === "string"
            ? await encryptStrings(body, encryptor)
            : {
                extraDict: await encryptStrings(body.extraDict, encryptor),
                data: await encryptor.encrypt(body.data),
              };
      }),
    );
    const encryptId = this.add(encryptor.encryptDict);
    this.encryption = { encryptId, fileId: encryptor.fileId };
  }

  build(rootId: number, infoId: number): Uint8Array {
    // 2 行目のコメントに非 ASCII を入れ、転送時にバイナリとして扱わせる
    const header = new Uint8Array([
      ...utf8(`%PDF-${this.version}\n`),
      0x25,
      0xe2,
      0xe3,
      0xcf,
      0xd3,
      0x0a,
    ]);

    const chunks: Uint8Array[] = [header];
    const offsets: number[] = [];
    let offset = header.byteLength;
    const push = (chunk: Uint8Array) => {
      chunks.push(chunk);
      offset += chunk.byteLength;
    };
    const pushText = (text: string) => {
      assertAscii(text);
      push(utf8(text));
    };

    this.bodies.forEach((body, i) => {
      if (body === null) {
        throw new Error(`PDF オブジェクト ${i + 1} が未設定です`);
      }
      offsets.push(offset);
      if (typeof body === "string") {
        pushText(`${i + 1} 0 obj\n${body}\nendobj\n`);
      } else {
        const extra = body.extraDict ? ` ${body.extraDict}` : "";
        pushText(
          `${i + 1} 0 obj\n<< /Length ${body.data.byteLength}${extra} >>\nstream\n`,
        );
        push(body.data);
        pushText("\nendstream\nendobj\n");
      }
    });

    // 暗号化したファイルは /ID が必須。2 つとも同じ値にする（新規作成時の慣習）
    const encryptEntries = this.encryption
      ? ` /Encrypt ${this.encryption.encryptId} 0 R /ID [${pdfHexString(this.encryption.fileId)} ${pdfHexString(this.encryption.fileId)}]`
      : "";
    const size = this.bodies.length + 1;
    const xrefOffset = offset;
    pushText(
      [
        "xref",
        `0 ${size}`,
        "0000000000 65535 f ",
        ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n `),
        "trailer",
        `<< /Size ${size} /Root ${rootId} 0 R /Info ${infoId} 0 R${encryptEntries} >>`,
        "startxref",
        String(xrefOffset),
        "%%EOF",
        "",
      ].join("\n"),
    );

    return concatBytes(chunks);
  }
}
