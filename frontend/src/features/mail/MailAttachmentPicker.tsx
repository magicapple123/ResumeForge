// SPDX-License-Identifier: Apache-2.0
/**
 * Mixed attachment picker: internal resumes, external resume originals and device
 * files (uploaded through the shared multipart endpoint). All three feed one list.
 */
import { InboxOutlined, UploadOutlined } from "@ant-design/icons";
import { Alert, Button, Checkbox, Segmented, Tag } from "antd";
import { useRef, useState } from "react";
import EmptyState from "../../components/common/EmptyState";
import LoadingBlock from "../../components/common/LoadingBlock";
import { useApi } from "../../hooks/useApi";
import { useToast } from "../../hooks/useToast";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import { getAttachmentSources, uploadAttachment } from "./api";
import { MAIL_ATTACHMENT_SOURCE_KEYS, formatMailSize } from "./mailLabels";
import type {
  MailAttachmentPick,
  MailComposeAttachment,
  MailDeviceFileOption,
  MailDeviceUpload,
  MailExternalResumeOption,
  MailInternalResumeOption,
} from "./types";

type SourceTab = "internal" | "external" | "device";
const MAX_FILE_BYTES = 25 * 1024 * 1024;

interface Props {
  attachments: MailComposeAttachment[];
  onAddPicks: (picks: MailAttachmentPick[]) => number;
  onAddUploaded: (upload: MailDeviceUpload) => void;
  onBack: () => void;
}

interface UploadRow {
  name: string;
  percent: number;
}

export default function MailAttachmentPicker({
  attachments,
  onAddPicks,
  onAddUploaded,
  onBack,
}: Props) {
  useLocale();
  const toast = useToast();
  const sources = useApi(() => getAttachmentSources(), []);
  const [tab, setTab] = useState<SourceTab>("internal");
  const [selected, setSelected] = useState<string[]>([]);
  const [uploads, setUploads] = useState<UploadRow[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  const internal: MailInternalResumeOption[] = sources.data?.internal_resumes ?? [];
  const external: MailExternalResumeOption[] = sources.data?.external_resumes ?? [];
  const device: MailDeviceFileOption[] = sources.data?.device_files ?? [];

  const toggle = (key: string) => {
    setSelected((previous) =>
      previous.includes(key) ? previous.filter((item) => item !== key) : [...previous, key],
    );
  };

  const pickInternal = (option: MailInternalResumeOption): MailAttachmentPick => ({
    source: "internal_resume",
    resume_id: option.resume_id,
    export_format: "pdf",
    filename: `${option.title || "resume"}.pdf`,
  });

  const pickExternal = (option: MailExternalResumeOption): MailAttachmentPick => ({
    source: "external_resume",
    external_resume_id: option.external_resume_id,
    filename: option.name,
  });

  const pickDevice = (option: MailDeviceFileOption): MailAttachmentPick => ({
    source: "device",
    user_file_id: option.user_file_id,
    filename: option.filename,
  });

  const optionsForTab = (): {
    key: string;
    pick: MailAttachmentPick;
    title: string;
    meta: string;
  }[] => {
    if (tab === "internal") {
      return internal.map((option) => ({
        key: `internal:${option.resume_id}`,
        pick: pickInternal(option),
        title: option.title || `${option.resume_id}`,
        meta: `${t(MAIL_ATTACHMENT_SOURCE_KEYS.internal_resume)} · ${option.version_count > 0 ? option.version_count : 1}`,
      }));
    }
    if (tab === "external") {
      return external.map((option) => ({
        key: `external:${option.external_resume_id}`,
        pick: pickExternal(option),
        title: option.name,
        meta: formatMailSize(option.size_bytes),
      }));
    }
    return device.map((option) => ({
      key: `device:${option.user_file_id}`,
      pick: pickDevice(option),
      title: option.filename,
      meta: formatMailSize(option.size_bytes),
    }));
  };

  const options = optionsForTab();

  const addSelected = () => {
    const picks = options
      .filter((option) => selected.includes(option.key))
      .map((option) => option.pick);
    if (picks.length === 0) {
      toast.warning(t("mail.compose.attachNoSelection"));
      return;
    }
    const added = onAddPicks(picks);
    if (added < picks.length) toast.info(t("mail.compose.attachDuplicate"));
    setSelected([]);
  };

  const uploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      if (file.size > MAX_FILE_BYTES) {
        toast.error(t("mail.compose.attachUploadFailed", { message: file.name }));
        continue;
      }
      setUploads((previous) => [...previous, { name: file.name, percent: 0 }]);
      try {
        const uploaded = await uploadAttachment(file, (percent) => {
          setUploads((previous) =>
            previous.map((item) => (item.name === file.name ? { ...item, percent } : item)),
          );
        });
        onAddUploaded(uploaded);
        toast.success(t("mail.compose.attachUploaded", { name: uploaded.filename }));
      } catch (uploadError) {
        toast.error(
          t("mail.compose.attachUploadFailed", { message: (uploadError as Error).message }),
        );
      } finally {
        setUploads((previous) => previous.filter((item) => item.name !== file.name));
      }
    }
  };

  return (
    <div className="rf-mail-attach-picker">
      <div className="rf-mail-attach-tabs">
        <Segmented
          size="small"
          value={tab}
          aria-label={t("mail.compose.attachSourcesAria")}
          options={[
            { value: "internal", label: t("mail.compose.attachInternal") },
            { value: "external", label: t("mail.compose.attachExternal") },
            { value: "device", label: t("mail.compose.attachDevice") },
          ]}
          onChange={(value) => {
            setTab(value as SourceTab);
            setSelected([]);
          }}
        />
        <span className="rf-mail-form-hint">
          {t("mail.compose.attachSelected", { count: attachments.length })}
        </span>
      </div>

      {sources.error ? (
        <Alert
          type="error"
          showIcon
          title={t("mail.compose.attachLoadFailed", { message: sources.error })}
        />
      ) : sources.loading && !sources.data ? (
        <LoadingBlock tip={t("mail.loading.mail")} />
      ) : options.length === 0 ? (
        <EmptyState inline description={t("mail.compose.attachEmpty")} />
      ) : (
        <ul className="rf-mail-attach-options">
          {options.map((option) => (
            <li key={option.key} className="rf-mail-attach-option">
              <Checkbox
                checked={selected.includes(option.key)}
                aria-label={option.title}
                onChange={() => toggle(option.key)}
              >
                <span className="rf-mail-attach-copy">
                  <span className="rf-mail-attach-name">{option.title}</span>
                  <span className="rf-mail-attach-meta">{option.meta}</span>
                </span>
              </Checkbox>
            </li>
          ))}
        </ul>
      )}

      {tab === "device" ? (
        <div className="rf-mail-attach-upload">
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              void uploadFiles(event.target.files);
              event.target.value = "";
            }}
          />
          <Button icon={<UploadOutlined />} onClick={() => fileInput.current?.click()}>
            {t("mail.compose.attachChoose")}
          </Button>
          <p className="rf-mail-form-hint">{t("mail.compose.attachDeviceHint")}</p>
          {uploads.map((upload) => (
            <p key={upload.name} className="rf-mail-attach-progress">
              {t("mail.compose.attachUploading", {
                name: upload.name,
                percent: upload.percent,
              })}
            </p>
          ))}
        </div>
      ) : null}

      <div className="rf-mail-attach-actions">
        <Button icon={<InboxOutlined />} onClick={onBack}>
          {t("mail.compose.attachBack")}
        </Button>
        <Button type="primary" onClick={addSelected} disabled={selected.length === 0 || undefined}>
          {t("mail.compose.attachAddSelected")}
        </Button>
      </div>
      {attachments.length > 0 ? (
        <ul className="rf-mail-attach-rows">
          {attachments.map((attachment) => (
            <li key={attachment.key} className="rf-mail-attach-row">
              <span className="rf-mail-attach-name">{attachment.filename}</span>
              <Tag>{t(MAIL_ATTACHMENT_SOURCE_KEYS[attachment.source])}</Tag>
              <span className="rf-mail-attach-meta">{formatMailSize(attachment.size_bytes)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
