import { describe, expect, it } from "vitest";
import { isValidSamplePdfPassword } from "./password";

describe("isValidSamplePdfPassword", () => {
  it.each(["a", "chobitfile", "P@ss w0rd!~", "a".repeat(32)])(
    "%s は使える",
    (password) => {
      expect(isValidSamplePdfPassword(password)).toBe(true);
    },
  );

  it.each(["", "a".repeat(33), "パスワード", "tab\there", "ｐａｓｓ"])(
    "%s は使えない",
    (password) => {
      expect(isValidSamplePdfPassword(password)).toBe(false);
    },
  );
});
