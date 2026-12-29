// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/**
 * Job list view shared by 岗位广场 / 收藏夹 / 回收站 (S07, S08, S35, S37, S61).
 * Filters, sorting and pagination run against the real job table through `listJobs`.
 */
import {
  DeleteOutlined,
  ImportOutlined,
  PlusOutlined,
  RobotOutlined,
  RollbackOutlined,
} from "@ant-design/icons";
import { App, Checkbox, Pagination, Table, Tag } from "antd";
import type { TableColumnsType, TableProps } from "antd";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useI18n } from "../../../../i18n/i18nContext";
import { jobTypeLabel } from "../../../features/jobs/jobFields";
import {
  getJob,
  listJobs,
  restoreJob,
  softDeleteJob,
  type JobListResult,
  type JobRecord,
} from "../../../features/jobs/repository";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import { shortTime, useAsyncData, useMediaQuery } from "../../ui/data";
import type { MoreItem } from "../../ui/primitives";
import { Action, Blank, Ico, LinkBtn, More, Panel, Pick, Query } from "../../ui/primitives";
import JobDetailDrawer from "./JobDetailDrawer";
import JobFormModal from "./JobFormModal";
import JobImportModal from "./JobImportModal";
import {
  ALL_STATUS,
  ALL_TYPE,
  JobStar,
  JobStatusTag,
  STATUS_FILTERS,
  TYPE_FILTERS,
  jobDate,
  parseJobId,
} from "./jobUi";

export type JobsVariant = "jobs" | "favorites" | "trash";

type SortField = "title" | "date";

interface Sort {
  field: SortField;
  order: "ascend" | "descend";
}

interface ViewData {
  res: JobListResult;
  /** Rows in this view ignoring every filter — tells "empty dataset" from "no match". */
  totalAll: number;
}

export default function JobsView({ variant = "jobs" }: { variant?: JobsVariant }) {
  const platform = useBrowserPlatform();
  const db = platform.db;
  const { t } = useI18n();
  const { go, refresh, message } = useV3();
  const { modal } = App.useApp();
  const [params] = useSearchParams();
  const trash = variant === "trash";
  const favorites = variant === "favorites";

  const [v, setV] = useState(() => params.get("q") ?? "");
  const [queryText, setQueryText] = useState(() => (params.get("q") ?? "").trim());
  const [status, pickStatus] = useState(() => {
    const tab = params.get("tab") ?? "";
    return tab && tab !== ALL_STATUS && STATUS_FILTERS.includes(tab) ? tab : ALL_STATUS;
  });
  const [type, pickType] = useState(() => {
    const raw = params.get("job_type") ?? "";
    return raw && raw !== ALL_TYPE && TYPE_FILTERS.includes(raw) ? raw : ALL_TYPE;
  });
  const [star, like] = useState(() => favorites || params.get("favorite") === "1");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [sort, setSort] = useState<Sort | null>(null);
  const [detail, setDetail] = useState<JobRecord | null>(null);
  const [editing, setEditing] = useState<JobRecord | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const compact = useMediaQuery("(max-width: 970px)");
  const hideNote = useMediaQuery("(max-width: 1230px)");

  const q = queryText;
  const activeStar = favorites || star;

  // Typing stays instant; the query itself is debounced so each keystroke is not a new read.
  useEffect(() => {
    const timer = window.setTimeout(() => setQueryText(v.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [v]);

  useEffect(() => {
    setPage(1);
  }, [q, status, type, activeStar, variant]);

  const jobIdParam = parseJobId(params.get("job_id"));
  useEffect(() => {
    if (jobIdParam === null) return;
    let alive = true;
    getJob(db, jobIdParam)
      .then((job) => {
        if (!alive || !job) return;
        const deleted = job.deleted_at !== null;
        if (trash ? !deleted : deleted) return;
        setDetail(job);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [db, jobIdParam, trash]);

  const state = useAsyncData<ViewData>(async () => {
    const view = trash ? "trash" : "active";
    const [res, all] = await Promise.all([
      listJobs(db, {
        view,
        q,
        status: status === ALL_STATUS ? "" : status,
        jobType: type === ALL_TYPE ? "" : type,
        favoriteOnly: !trash && activeStar,
        limit: 500,
      }),
      listJobs(db, { view, limit: 1 }),
    ]);
    return { res, totalAll: all.total };
  }, [db, variant, q, status, type, activeStar]);

  const items = state.data?.res.items ?? [];
  const totalAll = state.data?.totalAll ?? 0;

  const sorted = useMemo(() => {
    const arr = [...items];
    if (!sort) return arr;
    const compare =
      sort.field === "title"
        ? (a: JobRecord, b: JobRecord) => a.title.localeCompare(b.title, "zh-Hans-CN")
        : (a: JobRecord, b: JobRecord) => jobDate(a).localeCompare(jobDate(b));
    arr.sort(compare);
    if (sort.order === "descend") arr.reverse();
    return arr;
  }, [items, sort]);

  const current = Math.min(page, Math.max(1, Math.ceil(sorted.length / limit)));
  const seg = sorted.slice((current - 1) * limit, current * limit);

  const openDetail = (job: JobRecord) => setDetail(job);
  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (job: JobRecord) => {
    setEditing(job);
    setFormOpen(true);
  };
  const makeResume = (job: JobRecord) => go(`/resumes/edit?new=1&job_id=${job.id}`);
  const aiMatch = (job: JobRecord) => go(V3.t_a64d342b(job.id));
  const recordTrack = (job: JobRecord) =>
    go(V3.t_d6721290(job.id, encodeURIComponent(job.title), encodeURIComponent(job.company)));

  const recycle = (job: JobRecord) => {
    modal.confirm({
      title: V3.s_b33b929c,
      content: V3.t_60dd5261(job.title),
      okText: V3.s_b33b929c,
      okButtonProps: { danger: true },
      cancelText: V3.s_4d0b4688,
      onOk: async () => {
        try {
          await softDeleteJob(db, job.id);
          message.success(V3.s_3cb7d25e);
          refresh();
        } catch (error) {
          message.error(errorText(t, error));
          throw error;
        }
      },
    });
  };

  const restore = async (job: JobRecord) => {
    try {
      await restoreJob(db, job.id);
      message.success(V3.s_053600f6);
      refresh();
    } catch (error) {
      message.error(errorText(t, error));
    }
  };

  const titleCell = (job: JobRecord) => (
    <div className="stack tight">
      <LinkBtn onClick={() => openDetail(job)}>{job.title}</LinkBtn>
      {job.keywords.length > 0 ? (
        <div className="row wrap tags">
          {job.keywords.map((keyword) => (
            <Tag key={keyword.name} bordered={false}>
              {keyword.name}
            </Tag>
          ))}
        </div>
      ) : null}
    </div>
  );

  const actions = (job: JobRecord) => {
    if (trash) {
      return (
        <div className="row ops">
          <LinkBtn onClick={() => void restore(job)} icon={<RollbackOutlined />}>
            {V3.s_83dadd90}
          </LinkBtn>
        </div>
      );
    }
    const moreItems: MoreItem[] = [
      [V3.s_2f458441, () => openEdit(job)],
      [V3.s_addc0273, () => aiMatch(job)],
      [V3.s_93a7e1e0, () => recordTrack(job)],
      [V3.s_b33b929c, () => recycle(job), true],
    ];
    return (
      <div className="row ops">
        <LinkBtn onClick={() => openDetail(job)}>{V3.s_4f55ee1e}</LinkBtn>
        <LinkBtn onClick={() => makeResume(job)}>{V3.s_3b02db49}</LinkBtn>
        <More items={moreItems} />
      </div>
    );
  };

  const favoriteColumns: TableColumnsType<JobRecord> = trash
    ? []
    : [
        {
          title: V3.s_d07cee78,
          key: "favorite",
          width: 62,
          align: "center" as const,
          render: (_: unknown, job: JobRecord) => <JobStar job={job} />,
        },
      ];
  const noteColumns: TableColumnsType<JobRecord> = hideNote
    ? []
    : [{ title: V3.s_e0361480, dataIndex: "note", width: "13%", ellipsis: true }];

  const columns: TableColumnsType<JobRecord> = [
    ...favoriteColumns,
    {
      title: V3.s_f0f3e908,
      key: "title",
      dataIndex: "title",
      sorter: true,
      sortOrder: sort?.field === "title" ? sort.order : null,
      render: (_: unknown, job: JobRecord) => titleCell(job),
    },
    { title: V3.s_5d80806d, dataIndex: "company", width: "14%", ellipsis: true },
    { title: V3.s_590157b8, dataIndex: "location", width: "9%", ellipsis: true },
    {
      title: V3.s_e4e46c72,
      key: "job_type",
      width: 66,
      render: (_: unknown, job: JobRecord) => jobTypeLabel(job.job_type, t),
    },
    {
      title: V3.s_62e951a6,
      key: "status",
      width: 84,
      render: (_: unknown, job: JobRecord) => <JobStatusTag value={job.status} />,
    },
    ...noteColumns,
    {
      title: V3.s_f01b0079,
      key: "date",
      width: 105,
      sorter: true,
      sortOrder: sort?.field === "date" ? sort.order : null,
      render: (_: unknown, job: JobRecord) => shortTime(jobDate(job)),
    },
    {
      title: V3.s_f3ea6d34,
      key: "actions",
      width: trash ? 90 : 174,
      align: "right" as const,
      render: (_: unknown, job: JobRecord) => actions(job),
    },
  ];

  const onTableChange: TableProps<JobRecord>["onChange"] = (_pagination, _filters, sorter) => {
    const first = Array.isArray(sorter) ? sorter[0] : sorter;
    const columnKey = typeof first?.columnKey === "string" ? first.columnKey : "";
    const order = first?.order ?? null;
    if (order && columnKey === "title") setSort({ field: "title", order });
    else if (order && columnKey === "date") setSort({ field: "date", order });
    else setSort(null);
    setPage(1);
  };

  const emptyText = trash
    ? V3.s_4e070157
    : totalAll === 0
      ? V3.s_ddea571f
      : favorites && !q && status === ALL_STATUS && type === ALL_TYPE
        ? V3.s_9a323373
        : V3.s_ce89a45d;

  const card = (job: JobRecord) => (
    <Panel key={job.id} cls="listtile jobtile">
      <div className="row between">
        <LinkBtn onClick={() => openDetail(job)}>{job.title}</LinkBtn>
        {trash ? null : <JobStar job={job} />}
      </div>
      <div className="muted">
        {[job.company, job.location, jobTypeLabel(job.job_type, t)].filter(Boolean).join(" · ")}
      </div>
      <div className="pay">{job.salary}</div>
      <div className="row between">
        <JobStatusTag value={job.status} />
        {actions(job)}
      </div>
    </Panel>
  );

  const rememberDetail = (job: JobRecord) => {
    if (detail && detail.id === job.id) setDetail(job);
  };

  return (
    <>
      <div className="row toolbar wrap">
        <Query v={v} set={setV} hint={V3.s_c3501a5e} />
        <Pick label={V3.s_27399535} list={TYPE_FILTERS} value={type} onChange={pickType} />
        <Pick label={V3.s_f25914da} list={STATUS_FILTERS} value={status} onChange={pickStatus} />
        <div className="stretch" />
        {trash ? null : (
          <>
            <Ico title={V3.s_64ea8751} onClick={() => go("/trash")}>
              <DeleteOutlined />
            </Ico>
            <Action icon={<ImportOutlined />} onClick={() => setImportOpen(true)}>
              {V3.s_f27ac063}
            </Action>
            <Action type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              {V3.s_b152b04a}
            </Action>
          </>
        )}
      </div>
      {trash ? null : (
        <div className="row between">
          <Checkbox
            checked={star}
            onChange={(e) => {
              // 收藏夹里取消勾选等于回到岗位广场看全部岗位。
              if (favorites) {
                if (!e.target.checked) go("/jobs");
                return;
              }
              like(e.target.checked);
            }}
          >
            {V3.s_b85d90e9}
          </Checkbox>
          <LinkBtn icon={<RobotOutlined />} onClick={() => go(V3.s_96bbc874)}>
            {V3.s_0ef517a5}
          </LinkBtn>
        </div>
      )}

      {state.loading && !state.data ? (
        <div className="v3-loading">{V3.s_300ee3de}</div>
      ) : state.error && !state.data ? (
        <Panel>
          <div className="v3-loading" role="alert">
            {V3.s_bcff271e}
          </div>
        </Panel>
      ) : sorted.length === 0 ? (
        <Panel>
          <Blank title={emptyText} />
        </Panel>
      ) : (
        <>
          {compact ? (
            <div className="stack compact">{seg.map(card)}</div>
          ) : (
            <Table<JobRecord>
              className="rf-grid"
              rowKey="id"
              tableLayout="fixed"
              pagination={false}
              dataSource={seg}
              columns={columns}
              onChange={onTableChange}
            />
          )}
          <div className="row pager">
            <span>
              {V3.s_497064be}
              {sorted.length} {V3.s_ededae3c}
            </span>
            <Pagination
              size={compact ? "small" : undefined}
              current={current}
              total={sorted.length}
              pageSize={limit}
              showSizeChanger={!compact}
              pageSizeOptions={[5, 10, 20]}
              onChange={(nextPage, nextSize) => {
                setLimit(nextSize);
                setPage(nextPage);
              }}
            />
          </div>
        </>
      )}

      <JobDetailDrawer
        job={detail}
        onClose={() => setDetail(null)}
        onEdit={openEdit}
        onResume={makeResume}
        onAi={aiMatch}
        onTrack={recordTrack}
      />
      <JobFormModal
        open={formOpen}
        job={editing}
        onClose={() => setFormOpen(false)}
        onSaved={rememberDetail}
      />
      <JobImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </>
  );
}
