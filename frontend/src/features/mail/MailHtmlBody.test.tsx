// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import MailHtmlBody from "./MailHtmlBody";

vi.mock("./api", () => ({ fetchAttachmentBlob: vi.fn() }));

interface FakeDoc {
  body: { scrollHeight: number };
  documentElement: { scrollHeight: number };
}

function fakeDoc(docElHeight: number, bodyHeight: number): FakeDoc {
  return {
    body: { scrollHeight: bodyHeight },
    documentElement: { scrollHeight: docElHeight },
  };
}

function mountFrame(html: string) {
  const view = render(<MailHtmlBody html={html} text="Body text" attachments={[]} />);
  const frame = view.container.querySelector<HTMLIFrameElement>("iframe.rf-mail-body-frame");
  if (!frame) throw new Error("mail iframe not rendered");
  return { view, frame };
}

function attachDoc(frame: HTMLIFrameElement, doc: FakeDoc) {
  Object.defineProperty(frame, "contentDocument", {
    configurable: true,
    value: doc,
  });
}

describe("MailHtmlBody frame height", () => {
  it("starts at the minimum height instead of a tall fallback", async () => {
    const { frame } = mountFrame("<p>short</p>");
    await waitFor(() => expect(frame.style.height).toBe("40px"));
  });

  it("measures the documentElement height including paragraph margins, not body.scrollHeight", async () => {
    const { frame } = mountFrame("<p>short</p>");
    attachDoc(frame, fakeDoc(66, 38));
    fireEvent.load(frame);
    await waitFor(() => expect(frame.style.height).toBe("66px"));
  });

  it("shrinks back down after a tall measurement when content gets shorter", async () => {
    const { frame } = mountFrame("<p>long</p>");
    attachDoc(frame, fakeDoc(900, 900));
    fireEvent.load(frame);
    await waitFor(() => expect(frame.style.height).toBe("900px"));

    attachDoc(frame, fakeDoc(120, 120));
    fireEvent.load(frame);
    await waitFor(() => expect(frame.style.height).toBe("120px"));
  });

  it("resets to the minimum height when the source HTML changes before a fresh measure", async () => {
    const { view, frame } = mountFrame("<p>first</p>");
    attachDoc(frame, fakeDoc(900, 900));
    fireEvent.load(frame);
    await waitFor(() => expect(frame.style.height).toBe("900px"));

    // The old document is gone after the HTML swap; the next measurement waits for
    // the freshly loaded document, so the stale tall height must not persist.
    Object.defineProperty(frame, "contentDocument", { configurable: true, value: null });
    view.rerender(<MailHtmlBody html="<p>second</p>" text="Body text" attachments={[]} />);
    await waitFor(() => expect(frame.style.height).toBe("40px"));
  });

  it("clamps an empty or extremely short body to the minimum height", async () => {
    const { frame } = mountFrame("<p></p>");
    attachDoc(frame, fakeDoc(0, 0));
    fireEvent.load(frame);
    await waitFor(() => expect(frame.style.height).toBe("40px"));
  });

  it("keeps the sandbox without allow-scripts", () => {
    const { frame } = mountFrame("<p>hi</p>");
    const sandbox = frame.getAttribute("sandbox") ?? "";
    expect(sandbox).not.toContain("allow-scripts");
    expect(sandbox).not.toContain("allow-forms");
  });
});
