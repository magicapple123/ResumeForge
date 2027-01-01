// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 求职统计 /analytics — S55: current-dataset track summary, stage distribution and per-company list. */
import { Alert, Button, Progress, Tag } from "antd";
import { useI18n } from "../../../../i18n/i18nContext";
import { TRACK_STATUSES } from "../../../../types/tracker";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { listTracks } from "../../../features/tracker/repository";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { Blank, Heading, Panel } from "../../ui/primitives";
import { trackStatusColor, trackStatusLabel } from "../tracker/trackerShared";
import "./local.css";

export default function AnalyticsPage() {
  const { go } = useV3();
  const { t } = useI18n();
  const db = useBrowserPlatform().db;
  const { data: tracks, error } = useAsyncData(() => listTracks(db), [db]);

  if (error) {
    return (
      <>
        <Heading
          title={V3.s_03c392b4}
          extra={<Button onClick={() => go("/tracker")}>{V3.s_1e4a91ff}</Button>}
        />
        <Panel>
          <div className="padded">
            <Alert type="error" showIcon title={V3.t_782a3621(errorText(t, error))} />
          </div>
        </Panel>
      </>
    );
  }
  if (!tracks) return <div className="v3-loading">{V3.s_300ee3de}</div>;

  const total = tracks.length;
  const active = tracks.filter((item) => ["interview", "offer"].includes(item.status)).length;
  const offers = tracks.filter((item) => item.status === "offer").length;
  const metrics: [string, number][] = [
    [V3.s_d760c063, total],
    [V3.s_4cd6789e, active],
    [V3.s_32d8ce01, offers],
  ];
  const counts = new Map<string, number>();
  for (const item of tracks) counts.set(item.status, (counts.get(item.status) ?? 0) + 1);
  const orderedStatuses = [
    ...TRACK_STATUSES.filter((status) => counts.has(status)),
    ...Array.from(counts.keys()).filter(
      (status) => !(TRACK_STATUSES as readonly string[]).includes(status),
    ),
  ];

  return (
    <>
      <Heading
        title={V3.s_03c392b4}
        extra={<Button onClick={() => go("/tracker")}>{V3.s_1e4a91ff}</Button>}
      />
      <div className="metrics">
        {metrics.map(([label, value]) => (
          <div className="metric" key={label}>
            <div>
              {label}
              <strong>{value}</strong>
            </div>
          </div>
        ))}
      </div>
      <div className="twins">
        <Panel title={V3.s_b623aef0}>
          <div className="padded stack">
            {total === 0 ? (
              <Blank title={V3.s_495b9971} />
            ) : (
              orderedStatuses.map((status) => {
                const count = counts.get(status) ?? 0;
                return (
                  <div key={status}>
                    <div className="row between">
                      <Tag bordered={false} color={trackStatusColor(status)}>
                        {trackStatusLabel(status)}
                      </Tag>
                      <span>
                        {count} {V3.s_bce2ef61}
                      </span>
                    </div>
                    <Progress percent={Math.round((count / total) * 100)} />
                  </div>
                );
              })
            )}
            <small>{V3.s_9b913c2b}</small>
          </div>
        </Panel>
        <Panel title={V3.s_f2d0c01a}>
          {total === 0 ? (
            <div className="padded">
              <Blank inline title={V3.s_0f32252a} />
            </div>
          ) : (
            <div className="lines">
              {tracks.map((item) => (
                <a
                  key={item.id}
                  href="#/tracker"
                  className="line"
                  onClick={(event) => {
                    event.preventDefault();
                    go("/tracker");
                  }}
                >
                  <div className="grow">
                    <b>{item.company || V3.s_623c37fb}</b>
                    <small>{item.title || V3.s_a7b5a605}</small>
                  </div>
                  <Tag bordered={false} color={trackStatusColor(item.status)}>
                    {trackStatusLabel(item.status)}
                  </Tag>
                </a>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
