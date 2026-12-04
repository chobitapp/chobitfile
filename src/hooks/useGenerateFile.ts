import { useCallback, useRef, useState } from "react";
import { imageLabelFromParams } from "../generators";
import type { Locale } from "../i18n/locales";
import { downloadBlob } from "../lib/download";
import {
  buildBulkZipFilename,
  buildFilename,
  buildSamplePdfFilename,
} from "../lib/filename";
import { targetBytesFor } from "../lib/sizes";
import type {
  BulkNameLocale,
  BulkNameMode,
  FileType,
  GeneratorParams,
  SamplePdfEncryption,
  SamplePdfStyle,
} from "../lib/types";
import type {
  BulkGenerateRequest,
  GenerateRequest,
  GenerateResponse,
  WorkerRequest,
} from "../worker/generate.worker";

type Status = "idle" | "generating" | "error";

export type BulkGenerateParams = {
  count: number;
  types: readonly FileType[];
  /** 最大2階層までのディレクトリにランダム配置（デフォルト false） */
  directories?: boolean;
  nameMode?: BulkNameMode;
  nameLocale?: BulkNameLocale;
};

export type SamplePdfGenerateParams = {
  style: SamplePdfStyle;
  pageCount: number;
  embedFont: boolean;
  encryption: SamplePdfEncryption;
  /** encryption が password のときだけ使う */
  password: string;
};

export function useGenerateFile() {
  const workerRef = useRef<Worker | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);

  const ensureWorker = useCallback(() => {
    if (!workerRef.current) {
      workerRef.current = new Worker(
        new URL("../worker/generate.worker.ts", import.meta.url),
        { type: "module" },
      );
    }
    return workerRef.current;
  }, []);

  const postToWorker = useCallback(
    async (request: WorkerRequest) => {
      const worker = ensureWorker();
      return new Promise<GenerateResponse>((resolve, reject) => {
        const onMessage = (event: MessageEvent<GenerateResponse>) => {
          worker.removeEventListener("message", onMessage);
          worker.removeEventListener("error", onError);
          resolve(event.data);
        };
        const onError = (event: ErrorEvent) => {
          worker.removeEventListener("message", onMessage);
          worker.removeEventListener("error", onError);
          reject(new Error(event.message || "Worker error"));
        };
        worker.addEventListener("message", onMessage);
        worker.addEventListener("error", onError);
        worker.postMessage(request);
      });
    },
    [ensureWorker],
  );

  const generate = useCallback(
    async (params: GeneratorParams, locale: Locale = "ja") => {
      setStatus("generating");
      setError(null);

      const targetBytes = targetBytesFor(params.sizeMb, params.boundary);
      const filename = buildFilename(
        params.type,
        params.sizeMb,
        params.boundary,
      );
      const request: GenerateRequest = {
        mode: "single",
        type: params.type,
        targetBytes,
        filename,
        imageLabel:
          params.type === "png" || params.type === "jpeg"
            ? imageLabelFromParams(
                params.sizeMb,
                params.boundary,
                targetBytes,
                locale,
              )
            : undefined,
      };

      try {
        const response = await postToWorker(request);

        if (!response.ok) {
          throw new Error(response.error);
        }

        const blob = new Blob([response.buffer], { type: response.mimeType });
        if (blob.size !== targetBytes) {
          throw new Error(
            `Size mismatch before download: expected ${targetBytes}, got ${blob.size}`,
          );
        }
        downloadBlob(blob, response.filename);
        setStatus("idle");
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        setStatus("error");
      }
    },
    [postToWorker],
  );

  const generateBulk = useCallback(
    async (params: BulkGenerateParams) => {
      setStatus("generating");
      setError(null);

      const request: BulkGenerateRequest = {
        mode: "bulk",
        count: params.count,
        types: [...params.types],
        filename: buildBulkZipFilename(params.count),
        directories: params.directories === true,
        nameMode: params.nameMode,
        nameLocale: params.nameLocale,
      };

      try {
        const response = await postToWorker(request);

        if (!response.ok) {
          throw new Error(response.error);
        }

        const blob = new Blob([response.buffer], { type: response.mimeType });
        downloadBlob(blob, response.filename);
        setStatus("idle");
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        setStatus("error");
      }
    },
    [postToWorker],
  );

  const generateSamplePdf = useCallback(
    async (params: SamplePdfGenerateParams) => {
      setStatus("generating");
      setError(null);

      try {
        const response = await postToWorker({
          mode: "sample",
          style: params.style,
          pageCount: params.pageCount,
          filename: buildSamplePdfFilename(
            params.style,
            params.pageCount,
            params.embedFont,
            params.encryption,
          ),
          embedFont: params.embedFont,
          encryption: params.encryption,
          ...(params.encryption === "password"
            ? { password: params.password }
            : {}),
        });

        if (!response.ok) {
          throw new Error(response.error);
        }

        const blob = new Blob([response.buffer], { type: response.mimeType });
        downloadBlob(blob, response.filename);
        setStatus("idle");
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        setStatus("error");
      }
    },
    [postToWorker],
  );

  return {
    status,
    error,
    isGenerating: status === "generating",
    generate,
    generateBulk,
    generateSamplePdf,
    clearError: () => {
      setError(null);
      setStatus("idle");
    },
  };
}
