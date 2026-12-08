// SPDX-License-Identifier: Apache-2.0
/**
 * 划词「加提醒」弹窗（清单 #13C）。
 *
 * 从选中文字里预填两件事：标题（第一行截 40 字）与时间（`parseReminderTime` 能认出来才填）。
 * **时间解析不出就留空，并提示「请选择时间」**——绝不塞一个猜出来的时刻；用户自己选完再存。
 *
 * 保存复用现成接口 `createReminder`（`POST /reminders`），不新开端点、不改后端 schema。
 */
import { App, DatePicker, Flex, Input, Modal, Typography } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { createReminder } from "../../api/reminders";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { parseReminderTime, suggestReminderTitle } from "./selectionReminder";

interface Props {
  /** 选中的那段文字；null = 弹窗关闭。 */
  text: string | null;
  onClose: () => void;
}

export default function TouTouReminderModal({ text, onClose }: Props) {
  useLocale();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState<Dayjs | null>(null);
  // 时间是否"缺"：解析失败时首帧就为 true，用户点保存时再校验一次。
  const [timeMissing, setTimeMissing] = useState(false);
  const [saving, setSaving] = useState(false);

  // 每次打开都按这段文字重新预填（关闭后 text 为 null，不再动表单）。
  useEffect(() => {
    if (text === null) return;
    setTitle(suggestReminderTitle(text));
    const parsed = parseReminderTime(text);
    setWhen(parsed ? dayjs(parsed) : null);
    setTimeMissing(parsed === null);
    setSaving(false);
  }, [text]);

  const submit = () => {
    if (saving) return;
    if (!when) {
      setTimeMissing(true);
      return;
    }
    setSaving(true);
    void (async () => {
      try {
        const saved = await createReminder({
          title: title.trim() || t("touTou.reminder.untitled"),
          remind_at: when.toISOString(),
          kind: "other",
          note: "",
        });
        message.success(
          <Flex align="center" gap={8}>
            <span>{t("touTou.reminder.saved", { title: saved.title })}</span>
            <Typography.Link
              onClick={() => {
                navigate("/tracker");
                onClose();
              }}
            >
              {t("touTou.reminder.view")}
            </Typography.Link>
          </Flex>,
          5,
        );
        onClose();
      } catch (cause) {
        message.error(
          t("touTou.reminder.saveFailed", {
            reason: cause instanceof Error ? cause.message : String(cause),
          }),
        );
      } finally {
        setSaving(false);
      }
    })();
  };

  return (
    <Modal
      open={text !== null}
      title={t("touTou.reminder.title")}
      // 有写入动作的表单弹层：禁掉蒙层关闭（Esc 与 × 同义，仍然可关）。
      mask={{ closable: false }}
      okText={t("touTou.reminder.save")}
      cancelText={t("common.action.cancel")}
      confirmLoading={saving}
      onOk={submit}
      onCancel={saving ? undefined : onClose}
      closable={!saving}
      keyboard={!saving}
      destroyOnHidden
    >
      <Flex vertical gap={8}>
        <Typography.Text type="secondary">{t("touTou.reminder.titleLabel")}</Typography.Text>
        <Input
          value={title}
          maxLength={120}
          onChange={(event) => setTitle(event.target.value)}
          aria-label={t("touTou.reminder.titleLabel")}
        />
        <Typography.Text type="secondary">{t("touTou.reminder.timeLabel")}</Typography.Text>
        <DatePicker
          showTime={{ format: "HH:mm" }}
          format="YYYY-MM-DD HH:mm"
          value={when}
          onChange={(next) => {
            setWhen(next);
            if (next) setTimeMissing(false);
          }}
          placeholder={t("touTou.reminder.timePlaceholder")}
          aria-label={t("touTou.reminder.timeLabel")}
          status={timeMissing ? "error" : undefined}
        />
        {timeMissing ? (
          <Typography.Text type="danger">{t("touTou.reminder.timeRequired")}</Typography.Text>
        ) : null}
      </Flex>
    </Modal>
  );
}
