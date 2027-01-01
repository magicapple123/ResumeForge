// SPDX-License-Identifier: Apache-2.0
import { CalendarOutlined, LeftOutlined, RightOutlined } from "@ant-design/icons";
import { Button, Segmented, Tag } from "antd";
import { useMemo, useState } from "react";
import type { ReminderRow } from "../../../features/tracker/reminderRepository";
import { parseUtcStamp } from "../../../features/tracker/trackerUtils";
import { useV3 } from "../../ui/context";
import { Blank, Ico, LinkBtn, Panel } from "../../ui/primitives";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";

export const KIND_LABEL: Record<string, string> = {
  interview: V3.s_ba913dc3,
  assessment_deadline: V3.s_8450d38f,
  hr_reply: V3.s_0a96a4a2,
  other: V3.s_1a26edf9,
};
const KIND_COLOR: Record<string, string> = {
  interview: "blue",
  assessment_deadline: "purple",
  hr_reply: "cyan",
  other: "default",
};

function pad(n: number): string {
  return String(n).padStart(2, V3.s_zero);
}

function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function reminderDate(reminder: ReminderRow): Date | null {
  return parseUtcStamp(reminder.remind_at);
}

function dayLabel(reminder: ReminderRow): string {
  const d = reminderDate(reminder);
  if (!d) return "--";
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (localDayKey(d) === localDayKey(today)) return V3.s_17e83cc2;
  if (localDayKey(d) === localDayKey(tomorrow)) return V3.s_b76ce230;
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
}

function timeLabel(reminder: ReminderRow): string {
  const d = reminderDate(reminder);
  return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : "";
}

export function formatShort(value: string): string {
  if (!value) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (m) return `${m[2]}-${m[3]}`;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value.slice(0, 10);
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function Calendar({ list }: { list: ReminderRow[] }) {
  const now = new Date();
  const [cursor, setCursor] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const [active, setActive] = useState(localDayKey(now));
  const first = new Date(cursor.year, cursor.month, 1);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(cursor.year, cursor.month + 1, 0).getDate();
  const marked = new Set(
    list
      .map(reminderDate)
      .filter((d): d is Date => Boolean(d))
      .filter((d) => d.getFullYear() === cursor.year && d.getMonth() === cursor.month)
      .map((d) => d.getDate()),
  );
  const hits = list.filter((r) => {
    const d = reminderDate(r);
    return d && localDayKey(d) === active;
  });
  const previous = () =>
    setCursor((c) =>
      c.month === 0 ? { year: c.year - 1, month: 11 } : { year: c.year, month: c.month - 1 },
    );
  const next = () =>
    setCursor((c) =>
      c.month === 11 ? { year: c.year + 1, month: 0 } : { year: c.year, month: c.month + 1 },
    );
  return (
    <div className="padded">
      <div className="row between">
        <b>
          {cursor.year} {V3.s_06c498ff}
          {cursor.month + 1} {V3.s_8241cfc3}
        </b>
        <div>
          <Ico title={V3.s_d2de3c73} onClick={previous}>
            <LeftOutlined />
          </Ico>
          <Ico title={V3.s_1d6b5914} onClick={next}>
            <RightOutlined />
          </Ico>
        </div>
      </div>
      <div className="cal">
        {[...V3.s_fb8dddcb].map((x) => (
          <span key={x}>{x}</span>
        ))}
        {Array.from({ length: offset + days }, (_, i) => {
          if (i < offset) return <span key={i} />;
          const day = i - offset + 1;
          const key = `${cursor.year}-${pad(cursor.month + 1)}-${pad(day)}`;
          return (
            <Button
              key={i}
              className={marked.has(day) ? "marked" : ""}
              type={active === key ? "primary" : "text"}
              onClick={() => setActive(key)}
            >
              {day}
            </Button>
          );
        })}
      </div>
      <div className="muted">
        {hits.length
          ? hits.map((x) => (
              <div key={x.id}>
                {timeLabel(x)}
                {V3.s_ideospace}
                {x.title}
              </div>
            ))
          : V3.s_51436011}
      </div>
    </div>
  );
}

export function ReminderCard({ list }: { list: ReminderRow[] }) {
  const { go } = useV3();
  const [view, setView] = useState(V3.s_d46f82fd);
  const sorted = useMemo(
    () => list.slice().sort((a, b) => a.remind_at.localeCompare(b.remind_at)),
    [list],
  );
  return (
    <Panel
      title={V3.s_19a47794}
      icon={<CalendarOutlined />}
      extra={
        <div className="row">
          <Segmented
            size="small"
            value={view}
            onChange={(v) => setView(String(v))}
            options={[V3.s_d46f82fd, V3.s_08f7087b]}
          />
          <LinkBtn onClick={() => go(V3.s_1930f928)}>{V3.s_ed2172fd}</LinkBtn>
        </div>
      }
    >
      {view === V3.s_08f7087b ? (
        <Calendar list={sorted} />
      ) : sorted.length ? (
        <div className="lines">
          {sorted.slice(0, 3).map((x) => (
            <a
              key={x.id}
              href={V3.s_1930f928}
              className="rem line"
              onClick={(event) => {
                event.preventDefault();
                go(V3.s_1930f928);
              }}
            >
              <div className="date">
                <b>{dayLabel(x)}</b>
                <span>{timeLabel(x)}</span>
              </div>
              <span className="vline" />
              <div className="grow">
                <strong>{x.title}</strong>
                {x.note ? <small>{x.note}</small> : null}
              </div>
              <Tag bordered={false} color={KIND_COLOR[x.kind] ?? "default"}>
                {KIND_LABEL[x.kind] ?? x.kind}
              </Tag>
            </a>
          ))}
        </div>
      ) : (
        <div className="padded">
          <Blank inline title={V3.s_2fdaad21}>
            <LinkBtn onClick={() => go(V3.s_1930f928)}>{V3.s_5e477f53}</LinkBtn>
          </Blank>
        </div>
      )}
    </Panel>
  );
}
