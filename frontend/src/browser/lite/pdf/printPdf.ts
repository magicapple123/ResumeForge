// SPDX-License-Identifier: Apache-2.0
/** Local browser download and print helpers for the authoritative PDF blob. */

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}

/**
 * Print exactly the generated PDF bytes (never the HTML canvas or a screenshot).
 * The hidden frame loads the Blob URL; print fires on load so callers may await
 * PDF generation before calling this without relying on `window.print`.
 */
export function printPdfBlob(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  // Mobile browsers often ignore window.print() on a hidden iframe; opening the
  // real PDF in a new tab shows the native viewer with its own print action.
  const mobile =
    typeof window.matchMedia === "function" &&
    (window.matchMedia("(max-width: 768px)").matches ||
      window.matchMedia("(pointer: coarse)").matches);
  if (mobile) {
    window.open(url, "_blank", "noopener,noreferrer");
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return;
  }
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.position = "fixed";
  frame.style.right = "0";
  frame.style.bottom = "0";
  frame.style.width = "0";
  frame.style.height = "0";
  frame.style.border = "0";
  frame.src = url;
  let done = false;
  const cleanup = () => {
    frame.remove();
    URL.revokeObjectURL(url);
  };
  frame.onload = () => {
    if (done) return;
    done = true;
    try {
      const win = frame.contentWindow;
      if (win) {
        win.focus();
        win.print();
        return;
      }
    } catch {
      // fall through to a new tab
    }
    window.open(url, "_blank", "noopener");
    setTimeout(cleanup, 60000);
  };
  document.body.appendChild(frame);
}
