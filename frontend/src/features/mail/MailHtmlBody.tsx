// SPDX-License-Identifier: Apache-2.0
/**
 * Controlled HTML body: the backend sanitizes mail HTML, the client sanitizes again
 * (scripts/event handlers/remote images) and renders the markup inside a sandboxed
 * iframe, with a plain-text fallback when there is no HTML part.
 *
 * Remote images are blocked by default (open-tracking privacy), but the reader shows the
 * "show images" control at the top of the body and remembers the choice in localStorage:
 * once the user asks for images on this machine, later mails open with them visible too.
 *
 * Inline `cid:` images are fetched as Blobs and substituted by blob URL; the reader hides
 * only the ones that actually rendered. Failed ones stay visible in the attachment list.
 */
import { Button } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import { fetchAttachmentBlob } from "./api";
import { matchInlineAttachments, substituteCids } from "./mailInline";
import { buildMailSrcDoc, sanitizeMailHtml, textToParagraphs } from "./sanitizeMailHtml";
import type { MailAttachment } from "./typesContent";
import "./mailBodyFrame.css";

const REMOTE_IMAGES_KEY = "rf.mail.remoteImages";
const FRAME_MIN_HEIGHT = 40;

function preferredRemoteImages(): boolean {
  try {
    return window.localStorage.getItem(REMOTE_IMAGES_KEY) === "allow";
  } catch {
    return false;
  }
}

function rememberRemoteImages(allow: boolean): void {
  try {
    window.localStorage.setItem(REMOTE_IMAGES_KEY, allow ? "allow" : "block");
  } catch {
    // Private mode / disabled storage: the session state still works.
  }
}

interface Props {
  html: string;
  text: string;
  attachments: MailAttachment[];
  /** Reports attachment ids rendered inline (hidden from the list) vs. still in the list. */
  onInlineReady?: (resolvedIds: number[], failedIds: number[]) => void;
}

export default function MailHtmlBody({ html, text, attachments, onInlineReady }: Props) {
  useLocale();
  const [remoteAllowed, setRemoteAllowed] = useState(preferredRemoteImages);
  const inlineMap = useMemo(() => matchInlineAttachments(html, attachments), [html, attachments]);
  const [blobByCid, setBlobByCid] = useState<Map<string, string>>(new Map());
  const readyCallback = useRef(onInlineReady);
  useEffect(() => {
    readyCallback.current = onInlineReady;
  }, [onInlineReady]);

  useEffect(() => {
    if (inlineMap.size === 0) return undefined;
    let cancelled = false;
    const collectedUrls: string[] = [];
    const resolved: number[] = [];
    const failed: number[] = [];
    const nextBlob = new Map<string, string>();
    const fetches = [...inlineMap.entries()].map(async ([cid, attachment]) => {
      try {
        const blob = await fetchAttachmentBlob(attachment.id);
        if (cancelled) return;
        const url = URL.createObjectURL(blob);
        nextBlob.set(cid, url);
        collectedUrls.push(url);
        resolved.push(attachment.id);
      } catch {
        if (cancelled) return;
        failed.push(attachment.id);
      }
    });
    void Promise.all(fetches).then(() => {
      if (cancelled) return;
      setBlobByCid(nextBlob);
      readyCallback.current?.([...resolved], [...failed]);
    });
    return () => {
      cancelled = true;
      for (const url of collectedUrls) URL.revokeObjectURL(url);
    };
  }, [inlineMap]);

  const resolvedHtml = useMemo(() => substituteCids(html, blobByCid), [html, blobByCid]);
  const sanitized = useMemo(
    () => sanitizeMailHtml(resolvedHtml, { allowRemoteImages: remoteAllowed }),
    [resolvedHtml, remoteAllowed],
  );
  const paragraphs = useMemo(() => textToParagraphs(text), [text]);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [frameHeight, setFrameHeight] = useState(FRAME_MIN_HEIGHT);

  // Reset the frame height when the source HTML changes so a previously measured
  // tall mail cannot prop up a short one; the fresh measurement below re-sizes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 入参 html 变化时重置派生高度，随即由挂载/onLoad 重新测量
    setFrameHeight(FRAME_MIN_HEIGHT);
  }, [html]);

  const measureFrame = useCallback(() => {
    const frame = frameRef.current;
    const doc = frame?.contentDocument;
    if (!frame || !doc) return;
    // Collapse the frame to 0 first so the documentElement height is not clamped by
    // the old iframe viewport; then read the document-level scrollHeight, which
    // includes paragraph vertical margins that body.scrollHeight omits.
    frame.style.height = "0px";
    const measured = doc.documentElement.scrollHeight || doc.body.scrollHeight;
    const next = Math.max(FRAME_MIN_HEIGHT, measured || FRAME_MIN_HEIGHT);
    // Apply imperatively so a no-op state update (next == prev) does not leave the
    // frame stuck at the 0px intermediate value.
    frame.style.height = `${next}px`;
    setFrameHeight((prev) => (Math.abs(prev - next) <= 1 ? prev : next));
  }, []);

  useEffect(() => {
    if (!sanitized.html) return;
    measureFrame();
    const frame = frameRef.current;
    const body = frame?.contentDocument?.body ?? null;
    if (!body) return;
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measureFrame);
      observer.observe(body);
    }
    const images = [...body.querySelectorAll("img")];
    for (const image of images) image.addEventListener("load", measureFrame);
    return () => {
      observer?.disconnect();
      for (const image of images) image.removeEventListener("load", measureFrame);
    };
  }, [sanitized.html, remoteAllowed, measureFrame]);

  const setRemote = (allow: boolean) => {
    setRemoteAllowed(allow);
    rememberRemoteImages(allow);
  };

  return (
    <div className="rf-mail-body-wrap">
      {/* The control sits before the body so it is visible without scrolling a long mail. */}
      {sanitized.blockedImages > 0 ? (
        <p className="rf-mail-blocked-note">
          {t("mail.reader.blockedImages", { count: sanitized.blockedImages })}
          <Button size="small" type="link" onClick={() => setRemote(true)}>
            {t("mail.reader.showRemoteImages")}
          </Button>
        </p>
      ) : remoteAllowed ? (
        <p className="rf-mail-blocked-note">
          {t("mail.reader.remoteImagesShown")}
          <Button size="small" type="link" onClick={() => setRemote(false)}>
            {t("mail.reader.hideRemoteImages")}
          </Button>
        </p>
      ) : null}
      {sanitized.html ? (
        <iframe
          ref={frameRef}
          className="rf-mail-body-frame"
          title={t("mail.reader.htmlFrameTitle")}
          sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          srcDoc={buildMailSrcDoc(sanitized.html, remoteAllowed)}
          style={{ height: frameHeight }}
          onLoad={measureFrame}
        />
      ) : paragraphs.length > 0 ? (
        <div className="rf-mail-body">
          {paragraphs.map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
        </div>
      ) : (
        <p className="rf-mail-body-empty">{t("mail.reader.emptyBody")}</p>
      )}
    </div>
  );
}
