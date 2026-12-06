import { describe, expect, it } from "vitest";
import { isXlsxResponse } from "./templateDownload";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

describe("template download check", () => {
  it("accepts a real XLSX and rejects an HTML fallback", () => {
    expect(isXlsxResponse(XLSX, new Uint8Array([0x50, 0x4b, 3, 4]))).toBe(true);
    expect(isXlsxResponse("text/html; charset=utf-8", new TextEncoder().encode("<!do"))).toBe(false);
    expect(isXlsxResponse(XLSX, new TextEncoder().encode("<!do"))).toBe(false);
    expect(isXlsxResponse(null, new Uint8Array([0x50, 0x4b]))).toBe(false);
  });
});
