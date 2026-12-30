// SPDX-License-Identifier: Apache-2.0
/** Header bar for the Lite interview room with timer and run controls. */
import { Button, Tag } from "antd";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";

interface Props {
  title: string;
  finished: boolean;
  elapsed: number;
  paused: boolean;
  progress: number;
  total: number;
  clock: (seconds: number) => string;
  onExit: () => void;
  onPause: () => void;
  onEnd: () => void;
}

export default function LiteRoomHeader({
  title,
  finished,
  elapsed,
  paused,
  progress,
  total,
  clock,
  onExit,
  onPause,
  onEnd,
}: Props) {
  return (
    <div className="row between wrap">
      <div className="row wrap">
        <Button onClick={onExit}>{V3.lite_room_leave}</Button>
        <b>{title}</b>
        <Tag bordered={false} color={finished ? "green" : "blue"}>
          {finished ? V3.lite_iv_status_finished : V3.lite_iv_status_active}
        </Tag>
      </div>
      {!finished ? (
        <div className="row wrap">
          <Tag bordered={false}>
            {V3.lite_room_time} {clock(elapsed)}
          </Tag>
          <Tag bordered={false}>
            {V3.lite_room_progress
              .replace(V3.lite_ph_n, String(progress))
              .replace(V3.lite_ph_m, String(total))}
          </Tag>
          <Button onClick={onPause}>{paused ? V3.lite_room_resume : V3.lite_room_pause}</Button>
          <Button danger onClick={onEnd}>
            {V3.lite_room_end}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
