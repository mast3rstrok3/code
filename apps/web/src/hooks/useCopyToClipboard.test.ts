import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { COMPOSER_CONTEXT_CLIPBOARD_MIME } from "@t3tools/shared/composerContextClipboard";

import {
  ClipboardReadApiUnavailableError,
  ClipboardReadError,
  namedClipboardTarget,
  readTextFromClipboard,
  writePngToClipboard,
  writeTextToClipboard,
} from "./useCopyToClipboard";

const terminalInput = namedClipboardTarget("terminal input");

describe("readTextFromClipboard", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads clipboard text exactly", async () => {
    const value = "long-secret-🔐\nsecond line";
    const readText = vi.fn().mockResolvedValue(value);
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { clipboard: { readText } });

    await expect(readTextFromClipboard(terminalInput)).resolves.toBe(value);
    expect(readText).toHaveBeenCalledOnce();
  });

  it("reports unavailable clipboard reads without exposing the target contents", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", {});

    const error = await readTextFromClipboard(terminalInput).then(
      () => undefined,
      (cause: unknown) => cause,
    );

    expect(error).toBeInstanceOf(ClipboardReadApiUnavailableError);
    expect(error).toMatchObject({
      target: "terminal input",
    });
  });

  it("preserves clipboard read failures without exposing clipboard contents", async () => {
    const cause = new Error("browser clipboard failure");
    const readText = vi.fn().mockRejectedValue(cause);
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { clipboard: { readText } });

    const error = await readTextFromClipboard(terminalInput).then(
      () => undefined,
      (failure: unknown) => failure,
    );

    expect(error).toBeInstanceOf(ClipboardReadError);
    expect(error).toMatchObject({
      target: "terminal input",
      cause,
    });
    expect((error as Error).message).not.toContain("browser clipboard failure");
  });
});

describe("writeTextToClipboard", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps caller-built rich HTML when attaching a context fragment", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { clipboard: { write, writeText: vi.fn() } });
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(readonly data: Record<string, Blob>) {}
      },
    );
    const fragment = JSON.stringify({ version: 1, source: {}, records: [] });
    const rich = "<p><strong>Message</strong></p>";

    await expect(
      writeTextToClipboard("Message", undefined, {
        [COMPOSER_CONTEXT_CLIPBOARD_MIME]: fragment,
        "text/html": rich,
      }),
    ).resolves.toBe(true);

    const items = write.mock.calls[0]![0] as Array<{ data: Record<string, Blob> }>;
    const html = await items[0]!.data["text/html"]!.text();
    expect(html).toContain(rich);
    expect(html).toContain("data-t3-context-fragment=");
  });
});

describe("writePngToClipboard", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("starts the write before the image is ready, so the click still counts", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { write } });
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(readonly data: Record<string, Promise<Blob>>) {}
      },
    );
    let finish: (png: Blob) => void = () => {};
    const png = new Promise<Blob>((resolve) => {
      finish = resolve;
    });

    const copied = writePngToClipboard(() => png);
    expect(write).toHaveBeenCalledTimes(1);
    const items = write.mock.calls[0]![0] as Array<{ data: Record<string, Promise<Blob>> }>;
    expect(items[0]!.data["image/png"]).toBe(png);
    finish(new Blob([], { type: "image/png" }));
    await expect(copied).resolves.toBe(true);
  });
});
