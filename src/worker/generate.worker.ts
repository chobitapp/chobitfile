import {
  generateBulkZip,
  generateFile,
  generateSamplePdf,
} from "../generators";
import { MIME_TYPES } from "../lib/types";
import {
  type BulkGenerateRequest,
  type GenerateRequest,
  parseWorkerRequest,
  type SamplePdfGenerateRequest,
} from "./validate-request";

export type { WorkerRequest } from "./validate-request";
export type { BulkGenerateRequest, GenerateRequest, SamplePdfGenerateRequest };

export type GenerateResponse =
  | {
      ok: true;
      buffer: ArrayBuffer;
      filename: string;
      mimeType: string;
    }
  | {
      ok: false;
      error: string;
    };

type GenerateSuccess = Extract<GenerateResponse, { ok: true }>;

const workerScope = self as unknown as {
  postMessage: (message: GenerateResponse, transfer?: Transferable[]) => void;
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
};

function toTransferableBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

async function handleSingle(
  request: GenerateRequest,
): Promise<GenerateSuccess> {
  const { type, targetBytes, filename, imageLabel } = request;
  const bytes = await generateFile(type, targetBytes, { imageLabel });
  if (bytes.byteLength !== targetBytes) {
    throw new Error(
      `Generated size mismatch: expected ${targetBytes}, got ${bytes.byteLength}`,
    );
  }
  const buffer = toTransferableBuffer(bytes);
  return {
    ok: true,
    buffer,
    filename,
    mimeType: MIME_TYPES[type],
  };
}

async function handleBulk(
  request: BulkGenerateRequest,
): Promise<GenerateSuccess> {
  const bytes = await generateBulkZip({
    count: request.count,
    types: request.types,
    directories: request.directories === true,
    nameMode: request.nameMode,
    nameLocale: request.nameLocale,
  });
  const buffer = toTransferableBuffer(bytes);
  return {
    ok: true,
    buffer,
    filename: request.filename,
    mimeType: "application/zip",
  };
}

function handleSamplePdf(request: SamplePdfGenerateRequest): GenerateSuccess {
  const bytes = generateSamplePdf({
    pageCount: request.pageCount,
    style: request.style,
  });
  return {
    ok: true,
    buffer: toTransferableBuffer(bytes),
    filename: request.filename,
    mimeType: MIME_TYPES.pdf,
  };
}

async function handleRequest(data: unknown): Promise<GenerateSuccess> {
  const request = parseWorkerRequest(data);
  switch (request.mode) {
    case "bulk":
      return handleBulk(request);
    case "sample":
      return handleSamplePdf(request);
    default:
      return handleSingle(request);
  }
}

workerScope.onmessage = (event: MessageEvent<unknown>) => {
  void (async () => {
    try {
      const response = await handleRequest(event.data);
      workerScope.postMessage(response, [response.buffer]);
    } catch (error) {
      const response: GenerateResponse = {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
      workerScope.postMessage(response);
    }
  })();
};
