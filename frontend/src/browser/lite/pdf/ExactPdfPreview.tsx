// SPDX-License-Identifier: Apache-2.0
/** Exact PDF preview: renders the very bytes that "Download PDF" saves. */
import { Alert, Button, Modal } from "antd";
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useEffect, useRef, useState } from "react";
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
import type { Work } from "../../v3/pages/resumes/workbenchTypes";
import { generateResumePdf } from "./resumePdf";
import { downloadBlob, printPdfBlob } from "./printPdf";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

type PdfDoc = Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]>;

function PdfPageCanvas({ doc, pageNo }: { doc: PdfDoc; pageNo: number }) {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let alive = true;
    const el = holder.current;
    if (!el) return;
    void (async () => {
      try {
        const page = await doc.getPage(pageNo);
        if (!alive) return;
        const base = page.getViewport({ scale: 1 });
        const width = el.clientWidth || 760;
        const scale = width / base.width;
        const viewport = page.getViewport({ scale: scale * 2 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = "100%";
        canvas.style.display = "block";
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        el.replaceChildren(canvas);
        await page.render({ canvas: null, canvasContext: ctx, viewport }).promise;
      } catch (error) {
        // A single failed page render leaves the rest of the preview usable.
        console.error("pdf page render failed", error);
      }
    })();
    return () => {
      alive = false;
    };
  }, [doc, pageNo]);
  return <div className="pdfpage" ref={holder} data-testid={`pdf-page-${pageNo}`} />;
}

export interface ExactPdfPreviewProps {
  work: Work;
  onClose: () => void;
}

export default function ExactPdfPreview({ work, onClose }: ExactPdfPreviewProps) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [detail, setDetail] = useState("");
  const [fontNote, setFontNote] = useState("");
  const [retry, setRetry] = useState(0);
  const workKey = JSON.stringify(work);

  useEffect(() => {
    let alive = true;
    let task: ReturnType<typeof pdfjs.getDocument> | null = null;
    setStatus("loading");
    setBlob(null);
    setDoc(null);
    setDetail("");
    void (async () => {
      try {
        const result = await generateResumePdf(work);
        if (!alive) return;
        setFontNote(
          V3.lite_pdf_font_embedded.replace("{font}", `${result.fontFamily} · ${result.fontFile}`),
        );
        task = pdfjs.getDocument({ data: result.bytes.slice() });
        const loaded = await task.promise;
        if (!alive) {
          void task.destroy();
          return;
        }
        setBlob(result.blob);
        setDoc(loaded);
        setStatus("ready");
      } catch (error) {
        // Never show or save a half-correct document: the reason (for example a
        // missing embedded font file) is surfaced and both actions stay disabled.
        if (alive) {
          setDetail(error instanceof Error ? error.message : String(error));
          setStatus("error");
        }
      }
    })();
    return () => {
      alive = false;
      if (task) void task.destroy();
    };
    // workKey captures the entire work snapshot
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workKey, retry]);

  const filename = `${(work.title || V3.lite_resume_title_default).replace(/[\\/:*?"<>|]+/g, "_").slice(0, 60) || "resume"}.pdf`;

  return (
    <Modal
      open
      title={V3.lite_exact_title}
      onCancel={onClose}
      width={860}
      footer={
        <>
          {status === "error" ? (
            <Button onClick={() => setRetry((n) => n + 1)}>{V3.lite_pdf_retry}</Button>
          ) : null}
          <Button
            disabled={!blob || undefined}
            onClick={() => {
              if (blob) {
                printPdfBlob(blob);
                void V3.lite_pdf_printed;
              }
            }}
          >
            {V3.lite_system_print}
          </Button>
          <Button
            type="primary"
            disabled={!blob || undefined}
            onClick={() => {
              if (blob) downloadBlob(blob, filename);
            }}
          >
            {V3.lite_download_pdf}
          </Button>
        </>
      }
    >
      <div className="pdfpreview stack">
        {status === "loading" ? (
          <Alert type="info" showIcon title={V3.lite_pdf_generating} />
        ) : null}
        {status === "error" ? (
          <Alert
            type="error"
            showIcon
            title={V3.lite_pdf_failed}
            description={detail ? `${V3.lite_pdf_font_note} ${detail}` : V3.lite_pdf_font_missing}
          />
        ) : null}
        {status === "ready" && doc ? (
          <>
            <div className="muted">{V3.t_lite_pages_text(doc.numPages)}</div>
            <div className="muted">{fontNote}</div>
            <div className="pdfpages">
              {Array.from({ length: doc.numPages }, (_, i) => (
                <PdfPageCanvas key={i + 1} doc={doc} pageNo={i + 1} />
              ))}
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
