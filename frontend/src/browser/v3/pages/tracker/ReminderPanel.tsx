// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Reminder list + month calendar for the tracker "提醒" tab (real remind_at data). */
import { CalendarOutlined, LeftOutlined, PlusOutlined, RightOutlined } from "@ant-design/icons";
import { Button, Segmented, Tag } from "antd";
import { useState } from "react";
import type { ReminderRow } from "../../../features/tracker/reminderRepository";
import { Blank, Ico, LinkBtn, Panel } from "../../ui/primitives";
import {
  localParts,
  pad2,
  reminderDayLabel,
  reminderKindMeta,
  sortReminders,
} from "./trackerShared";

interface Props {
  reminders: readonly ReminderRow[];
  onEdit: (reminder: ReminderRow) => void;
  onAdd: () => void;
}

function ReminderLine({
  reminder,
  onEdit,
}: {
  reminder: ReminderRow;
  onEdit: (r: ReminderRow) => void;
}) {
  const parts = localParts(reminder.remind_at);
  const meta = reminderKindMeta(reminder.kind);
  const label = parts ? reminderDayLabel(parts.key) : "—";
  const clock = parts?.clock ?? "--:--";
  return (
    <a
      className="rem line"
      href={V3.s_4d82b7bb}
      onClick={(event) => {
        event.preventDefault();
        onEdit(reminder);
      }}
    >
      <div className="date">
        <b>{label}</b>
        <span>{clock}</span>
      </div>
      <span className="vline" />
      <div className="grow">
        <strong>{reminder.title}</strong>
        <small>
          {reminder.status === "archived" ? V3.s_814a0b09 : ""}
          {reminder.note || (reminder.status === "archived" ? V3.s_2f4cc36c : V3.s_bc60089c)}
        </small>
      </div>
      <Tag bordered={false} color={meta.color}>
        {meta.label}
      </Tag>
    </a>
  );
}

function ReminderCalendar({
  reminders,
  onEdit,
}: {
  reminders: readonly ReminderRow[];
  onEdit: (r: ReminderRow) => void;
}) {
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const [cursor, setCursor] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const [active, setActive] = useState<string | null>(todayKey);

  const first = new Date(cursor.year, cursor.month, 1);
  const offset = (first.getDay() + 6) % 7; // Monday-first grid
  const days = new Date(cursor.year, cursor.month + 1, 0).getDate();

  const byDay = new Map<string, ReminderRow[]>();
  for (const reminder of reminders) {
    const parts = localParts(reminder.remind_at);
    if (!parts) continue;
    const bucket = byDay.get(parts.key);
    if (bucket) bucket.push(reminder);
    else byDay.set(parts.key, [reminder]);
  }
  const hits = active ? sortReminders(byDay.get(active) ?? []) : [];

  const shift = (delta: number) => {
    const next = new Date(cursor.year, cursor.month + delta, 1);
    setCursor({ year: next.getFullYear(), month: next.getMonth() });
    setActive(null);
  };

  return (
    <div className="padded">
      <div className="row between">
        <b>
          {cursor.year} {V3.s_06c498ff}
          {cursor.month + 1} {V3.s_8241cfc3}
        </b>
        <div className="row">
          <Ico title={V3.s_d2de3c73} onClick={() => shift(-1)}>
            <LeftOutlined />
          </Ico>
          <Ico title={V3.s_1d6b5914} onClick={() => shift(1)}>
            <RightOutlined />
          </Ico>
        </div>
      </div>
      <div className="cal">
        {[
          V3.s_d274eee8,
          V3.s_1d5639f7,
          V3.s_49ddb069,
          V3.s_4f88740b,
          V3.s_8f07f53d,
          V3.s_3d72c724,
          V3.s_15917f3b,
        ].map((label) => (
          <span key={label}>{label}</span>
        ))}
        {Array.from({ length: offset + days }, (_, index) => {
          if (index < offset) return <span key={`pad-${index}`} />;
          const day = index - offset + 1;
          const key = `${cursor.year}-${pad2(cursor.month + 1)}-${pad2(day)}`;
          const classes = [byDay.has(key) ? "marked" : "", key === todayKey ? "today" : ""]
            .filter(Boolean)
            .join(" ");
          return (
            <Button
              key={key}
              className={classes || undefined}
              type={active === key ? "primary" : "text"}
              aria-label={V3.t_373707ac(cursor.month + 1, day)}
              aria-pressed={active === key}
              onClick={() => setActive(key)}
            >
              {day}
            </Button>
          );
        })}
      </div>
      <div className="muted">
        {active === null
          ? V3.s_e4a9a6b3
          : hits.length
            ? hits.map((item) => {
                const parts = localParts(item.remind_at);
                return (
                  <div key={item.id}>
                    <a
                      className="calrow"
                      href={V3.s_4d82b7bb}
                      onClick={(event) => {
                        event.preventDefault();
                        onEdit(item);
                      }}
                    >
                      {parts?.clock ?? "--:--"}
                      {V3.s_ideospace}
                      {item.title}
                    </a>
                  </div>
                );
              })
            : V3.s_51436011}
      </div>
    </div>
  );
}

export default function ReminderPanel({ reminders, onEdit, onAdd }: Props) {
  const [view, setView] = useState(V3.s_d46f82fd);
  const sorted = sortReminders(reminders);
  return (
    <Panel
      title={V3.s_bbbe8852}
      icon={<CalendarOutlined />}
      extra={
        <div className="row">
          <Segmented
            size="small"
            value={view}
            options={[V3.s_d46f82fd, V3.s_08f7087b]}
            onChange={(value) => setView(String(value))}
          />
          <Ico title={V3.s_5e477f53} onClick={onAdd}>
            <PlusOutlined />
          </Ico>
        </div>
      }
    >
      {view === V3.s_08f7087b ? (
        <ReminderCalendar reminders={sorted} onEdit={onEdit} />
      ) : sorted.length ? (
        <div className="lines">
          {sorted.slice(0, 99).map((item) => (
            <ReminderLine key={item.id} reminder={item} onEdit={onEdit} />
          ))}
        </div>
      ) : (
        <div className="padded">
          <Blank inline title={V3.s_2fdaad21}>
            <LinkBtn onClick={onAdd}>{V3.s_5e477f53}</LinkBtn>
          </Blank>
        </div>
      )}
    </Panel>
  );
}
