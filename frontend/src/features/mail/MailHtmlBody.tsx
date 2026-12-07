// SPDX-License-Identifier: Apache-2.0
/**
 * Controlled HTML body: the backend sanitizes mail HTML, the client sanitizes again
 * (scripts/event handlers/remote images) before it reaches the DOM, with a plain-text
 * fallback when there is no HTML part.
 *
 * Remote images are blocked by default (open-tracking privacy), but the reader shows the
 * "show images" control at the top of the body and remembers the choice in localStorage:
 * once the user asks for images on this machine, later mails open with them visible too.
 */
import { Button } from "antd";
import { useMemo, useState } from "react";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import { sanitizeMailHtml, textToParagraphs } from "./sanitizeMailHtml";

const REMOTE_IMAGES_KEY = "rf.mail.remoteImages";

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
}

export default function MailHtmlBody({ html, text }: Props) {
  useLocale();
  const [remoteAllowed, setRemoteAllowed] = useState(preferredRemoteImages);
  const sanitized = useMemo(
    () => sanitizeMailHtml(html, { allowRemoteImages: remoteAllowed }),
    [html, remoteAllowed],
  );
  const paragraphs = useMemo(() => textToParagraphs(text), [text]);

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
        // Safe by construction: sanitizeMailHtml() strips active content and remote
        // resources before serialization (see its unit test for the contract).
        <div
          className="rf-mail-body"
          // Safe by construction: sanitizeMailHtml() stripped active content above.
          dangerouslySetInnerHTML={{ __html: sanitized.html }}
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
