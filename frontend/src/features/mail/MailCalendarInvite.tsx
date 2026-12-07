// SPDX-License-Identifier: Apache-2.0
/**
 * Read-only calendar invitation card: when the message carries an .ics attachment we
 * fetch its text and show date/time/summary/location/organizer. There is deliberately
 * no accept/decline action here - RSVP belongs to the original calendar service.
 */
import { CalendarOutlined, DownloadOutlined } from "@ant-design/icons";
import { Button } from "antd";
import { useEffect, useMemo, useState } from "react";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import { formatServerTime, parseServerTime } from "../../utils/serverTime";
import { fetchAttachmentText } from "./api";
import { parseCalendarInvite } from "./parseCalendarInvite";
import type { MailCalendarInviteData } from "./parseCalendarInvite";
import type { MailAttachment } from "./types";

interface Props {
  attachments: MailAttachment[];
  onDownload: (attachment: MailAttachment) => void;
}

function isCalendarFile(attachment: MailAttachment): boolean {
  return (
    attachment.content_type.toLowerCase().includes("text/calendar") ||
    attachment.filename.toLowerCase().endsWith(".ics")
  );
}

export default function MailCalendarInvite({ attachments, onDownload }: Props) {
  const locale = useLocale();
  const calendarAttachment = useMemo(
    () => attachments.find((attachment) => isCalendarFile(attachment)) ?? null,
    [attachments],
  );
  const [loaded, setLoaded] = useState<{ id: number; data: MailCalendarInviteData } | null>(null);

  useEffect(() => {
    if (!calendarAttachment) return undefined;
    let cancelled = false;
    void (async () => {
      try {
        const text = await fetchAttachmentText(calendarAttachment.id);
        if (cancelled) return;
        const parsed = parseCalendarInvite(text);
        setLoaded(parsed ? { id: calendarAttachment.id, data: parsed } : null);
      } catch {
        if (!cancelled) setLoaded(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [calendarAttachment]);

  // 只认当前这一封的解析结果：附件换掉（或本来就没有 .ics）时旧结果直接作废，
  // 不靠 effect 里的 setState 去清空。
  const invite =
    calendarAttachment && loaded && loaded.id === calendarAttachment.id ? loaded.data : null;
  if (!invite) return null;
  const start = parseServerTime(invite.startIso);
  if (!start) return null;

  const dateText = formatServerTime(invite.startIso, { dateOnly: true });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" }).format(start);
  const startTime = formatServerTime(invite.startIso, { timeOnly: true });
  const endTime = formatServerTime(invite.endIso, { timeOnly: true });
  const when = invite.allDay
    ? `${dateText} ${weekday}`
    : `${dateText} ${weekday} · ${startTime} – ${endTime}`;

  return (
    <section className="rf-mail-calendar" aria-label={t("mail.reader.calendar.title")}>
      <span className="rf-mail-calendar-icon" aria-hidden="true">
        <CalendarOutlined />
      </span>
      <div className="rf-mail-calendar-copy">
        <span className="rf-mail-calendar-when">{when}</span>
        <span className="rf-mail-calendar-title">
          {invite.summary || t("mail.reader.calendar.title")}
        </span>
        {invite.location ? (
          <span className="rf-mail-calendar-meta">
            {t("mail.reader.calendar.location")} · {invite.location}
          </span>
        ) : null}
        {invite.organizer ? (
          <span className="rf-mail-calendar-meta">
            {t("mail.reader.calendar.organizer")} · {invite.organizer}
          </span>
        ) : null}
      </div>
      <Button
        className="rf-mail-calendar-download"
        icon={<DownloadOutlined />}
        onClick={() => onDownload(calendarAttachment as MailAttachment)}
      >
        {t("mail.reader.calendar.download")}
      </Button>
    </section>
  );
}
