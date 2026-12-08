// SPDX-License-Identifier: Apache-2.0
/** Read-only explanation of the four recognition layers. */
import { Modal } from "antd";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";

interface Props {
  onClose: () => void;
}

const LAYERS = [
  ["mail.classifier.l1", "mail.classifier.l1Desc"],
  ["mail.classifier.l2", "mail.classifier.l2Desc"],
  ["mail.classifier.l3", "mail.classifier.l3Desc"],
  ["mail.classifier.l4", "mail.classifier.l4Desc"],
] as const;

export default function MailClassifierInfoModal({ onClose }: Props) {
  useLocale();
  return (
    <Modal
      open
      footer={null}
      width={680}
      title={t("mail.classifier.title")}
      onCancel={onClose}
      destroyOnHidden
    >
      <p className="rf-mail-modal-intro">{t("mail.classifier.intro")}</p>
      <ol className="rf-mail-classifier-list">
        {LAYERS.map(([titleKey, descKey], index) => (
          <li key={titleKey} className="rf-mail-classifier-item">
            <span className="rf-mail-classifier-index" aria-hidden="true">
              {index + 1}
            </span>
            <span className="rf-mail-classifier-copy">
              <span className="rf-mail-classifier-title">{t(titleKey)}</span>
              <span className="rf-mail-classifier-desc">{t(descKey)}</span>
            </span>
          </li>
        ))}
      </ol>
    </Modal>
  );
}
