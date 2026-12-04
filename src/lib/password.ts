import { SAMPLE_PDF_PASSWORD_MAX_LENGTH } from "./types";

/**
 * サンプル PDF のパスワードとして使えるか。
 * 印字可能な ASCII に限るのは、PDF 2.0 が求める SASLprep の正規化を
 * 実装せずに済み、どの閲覧ソフトでも同じバイト列として扱われるため
 */
export function isValidSamplePdfPassword(password: string): boolean {
  return (
    password.length >= 1 &&
    password.length <= SAMPLE_PDF_PASSWORD_MAX_LENGTH &&
    /^[\x20-\x7e]+$/.test(password)
  );
}
