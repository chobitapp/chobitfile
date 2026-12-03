import { concatBytes, utf8 } from "../lib/bytes";

/** 辞書部分だけのオブジェクトと、バイナリのストリームを持つオブジェクト */
type ObjectBody = string | { dict: string; data: Uint8Array };

/** 印字可能な ASCII と改行だけか（文字数 = バイト数として扱えるか） */
function assertAscii(text: string) {
  if (/[^\n\x20-\x7e]/.test(text)) {
    throw new Error("PDF 本体に印字可能な ASCII 以外の文字が混ざっています");
  }
}

/** PDF のオブジェクトを番号順に貯め、最後に xref 付きで書き出す */
export class PdfWriter {
  private readonly bodies: (ObjectBody | null)[] = [];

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

  /** ASCII のストリーム（コンテンツストリームや CMap） */
  addStream(content: string): number {
    return this.add(
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    );
  }

  /**
   * バイナリのストリーム。extraDict は /Length 以外の辞書項目
   */
  addBinaryStream(data: Uint8Array, extraDict = ""): number {
    const id = this.reserve();
    const extra = extraDict ? ` ${extraDict}` : "";
    this.bodies[id - 1] = {
      dict: `<< /Length ${data.byteLength}${extra} >>`,
      data,
    };
    return id;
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
        pushText(`${i + 1} 0 obj\n${body.dict}\nstream\n`);
        push(body.data);
        pushText("\nendstream\nendobj\n");
      }
    });

    const size = this.bodies.length + 1;
    const xrefOffset = offset;
    pushText(
      [
        "xref",
        `0 ${size}`,
        "0000000000 65535 f ",
        ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n `),
        "trailer",
        `<< /Size ${size} /Root ${rootId} 0 R /Info ${infoId} 0 R >>`,
        "startxref",
        String(xrefOffset),
        "%%EOF",
        "",
      ].join("\n"),
    );

    return concatBytes(chunks);
  }
}
