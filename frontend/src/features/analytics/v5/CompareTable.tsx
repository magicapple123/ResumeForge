// SPDX-License-Identifier: Apache-2.0
/**
 * V5 comparison table: channel / internal resume / external resume / repeated
 * company. Internal and external resumes are separate scopes; the repeated
 * company view can toggle the stop-loss list (>=3 roles, no interview/Offer).
 * The ratio denominator is the whole group (incl. pending); small-sample badge
 * marks insufficient samples.
 */
import { useMemo, useState } from "react";
import { Button, Grid, Segmented, Table, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import type { AnalyticsDashboard } from "../../../types";
import { ratioText, STAGE_ICON_PATHS } from "./format";

type Dim = 0 | 1 | 2 | 3;

interface CompareRow {
  key: string;
  label: string;
  total: number;
  interview_count: number;
  offer_count: number;
  small_sample: boolean;
}

const CHANNEL_SHAPES: Record<string, string> = {
  job_platform: "M3 4h18v13H3z M8 21h8M12 17v4",
  official_website: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3Q4 12 12 21Q20 12 12 3",
  referral: "M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 20q1-5 7-5t7 5M19 8v7M16 11.5h6",
  headhunter: "M16 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0M15 15l6 6",
  unknown: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9a3 3 0 1 1 4 3q-1 0-1 2M12 17h.1",
};

function Symbol({ row, hasCompany }: { row: CompareRow; hasCompany: boolean }) {
  const shape = CHANNEL_SHAPES[row.key] ?? (hasCompany ? STAGE_ICON_PATHS[3] : STAGE_ICON_PATHS[1]);
  return (
    <span className={`symbol${row.key ? ` ${row.key}` : ""}`}>
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={shape} />
      </svg>
    </span>
  );
}

interface CompareTableProps {
  data: AnalyticsDashboard;
}

export default function CompareTable({ data }: CompareTableProps) {
  useLocale();
  const [dim, setDim] = useState<Dim>(0);
  const [noInterviewOnly, setNoInterviewOnly] = useState(false);
  const screens = Grid.useBreakpoint();
  // 原型窄屏（< sm）把维度 segmented 换成 small 档并用短标签，避免 4 个全名超出卡片宽度。
  const narrow = !screens.sm;

  const dimLabels = [
    t("analyticsPage.v5.compare.dimChannel"),
    t("analyticsPage.v5.compare.dimInternal"),
    t("analyticsPage.v5.compare.dimExternal"),
    t("analyticsPage.v5.compare.dimRepeat"),
  ];
  const dimOptions = narrow
    ? [
        t("analyticsPage.v5.compare.dimChannelShort"),
        dimLabels[1],
        dimLabels[2],
        t("analyticsPage.v5.compare.dimRepeatShort"),
      ]
    : dimLabels;

  const rows: CompareRow[] = useMemo(() => {
    let source: CompareRow[];
    if (dim === 0) {
      source = data.channel_stats.map((item) => ({
        key: item.channel,
        label: item.label,
        total: item.total,
        interview_count: item.interview_count,
        offer_count: item.offer_count,
        small_sample: item.small_sample,
      }));
    } else if (dim === 1) {
      source = data.resume_effects.map((item) => ({
        key: `internal-${item.resume_id}`,
        label: item.resume_title || `#${item.resume_id}`,
        total: item.total,
        interview_count: item.interview_count,
        offer_count: 0,
        small_sample: item.small_sample,
      }));
    } else if (dim === 2) {
      source = data.external_resume_effects.map((item) => ({
        key: `external-${item.resume_id}`,
        label: item.resume_title || `#${item.resume_id}`,
        total: item.total,
        interview_count: item.interview_count,
        offer_count: 0,
        small_sample: item.small_sample,
      }));
    } else {
      const list = noInterviewOnly
        ? data.company_repeats.no_interview
        : data.company_repeats.repeats;
      source = list.map((item) => ({
        key: item.company_key,
        label: item.company,
        total: item.total,
        interview_count: item.interview_count,
        offer_count: item.offer_count,
        small_sample: item.total < 5,
      }));
    }
    return source.filter((item) => item.total > 0).sort((a, b) => b.total - a.total);
  }, [data, dim, noInterviewOnly]);

  const hasOfferRate = dim === 0 || dim === 3;
  const linkedTotal = rows.reduce((sum, item) => sum + item.total, 0);

  const columns: ColumnsType<CompareRow> = [
    {
      title: dimLabels[dim],
      render: (_value, row) => (
        <span className="name">
          <Symbol row={row} hasCompany={dim === 3} />
          {row.label}
          {row.small_sample ? (
            <Tag style={{ marginLeft: 6 }}>{t("analyticsPage.v5.compare.smallSample")}</Tag>
          ) : null}
        </span>
      ),
    },
    {
      title: t("analyticsPage.v5.compare.colTotal"),
      dataIndex: "total",
      sorter: (a, b) => a.total - b.total,
    },
    {
      title: t("analyticsPage.v5.compare.colInterview"),
      render: (_value, row) => `${row.interview_count} / ${row.total}`,
    },
    {
      title: t("analyticsPage.v5.compare.colInterviewRate"),
      width: "30%",
      sorter: (a, b) => a.interview_count / a.total - b.interview_count / b.total,
      render: (_value, row) => (
        <div className="cv">
          <div className="track">
            <i
              style={{
                width: `${row.total ? Math.min(100, (row.interview_count / row.total) * 100) : 0}%`,
              }}
            />
          </div>
          <b>{ratioText(row.interview_count, row.total)}</b>
        </div>
      ),
    },
    ...(hasOfferRate
      ? [
          {
            title: t("analyticsPage.v5.compare.colOfferRate"),
            render: (_value: unknown, row: CompareRow) => (
              <span>
                {ratioText(row.offer_count, row.total)}
                {"\u3000"}
                <span className="tip">
                  {row.offer_count} / {row.total}
                </span>
              </span>
            ),
          },
        ]
      : []),
  ];

  const note =
    dim === 1 || dim === 2
      ? t("analyticsPage.v5.compare.noteLinked", {
          label: dimLabels[dim],
          total: linkedTotal,
          all: data.total_applications,
        })
      : dim === 0
        ? t("analyticsPage.v5.compare.noteChannel")
        : t("analyticsPage.v5.compare.noteRepeat");

  return (
    <section className="tile compare" aria-label={t("analyticsPage.v5.compare.title")}>
      <div className="pair">
        <h2>
          {t("analyticsPage.v5.compare.title")}
          <small>{t("analyticsPage.v5.compare.titleNote")}</small>
        </h2>
        <Segmented
          size={narrow ? "small" : "middle"}
          options={dimOptions}
          value={dimOptions[dim]}
          onChange={(value) => {
            setDim(dimOptions.indexOf(String(value)) as Dim);
            setNoInterviewOnly(false);
          }}
        />
      </div>
      {dim === 3 ? (
        <div className="row">
          <Button
            size="small"
            type={noInterviewOnly ? "primary" : "default"}
            onClick={() => setNoInterviewOnly((value) => !value)}
          >
            {t("analyticsPage.v5.compare.filter")}
          </Button>
        </div>
      ) : null}
      <Table<CompareRow>
        size="middle"
        rowKey={(row) => row.key}
        dataSource={rows}
        columns={columns}
        scroll={{ x: dim === 1 || dim === 2 ? 590 : 760 }}
        pagination={
          rows.length > 5 ? { pageSize: 3, size: "small", showSizeChanger: false } : false
        }
      />
      <div className="tip dataNote">
        {note}
        {t("analyticsPage.v5.compare.noteStatus")}
      </div>
    </section>
  );
}
