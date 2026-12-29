// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Resume center: active / favorites / deleted views with real local persistence. */
import {
  PlusOutlined,
  RobotOutlined,
  RollbackOutlined,
  StarFilled,
  StarOutlined,
} from "@ant-design/icons";
import { Button, Pagination, Segmented, Table, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useState } from "react";
import { useBrowserPlatform } from "../../../platform/context";
import { restoreResume, softDeleteResume } from "../../../features/resumes/repository";
import { useV3 } from "../../ui/context";
import { useAsyncData, useMediaQuery, shortTime } from "../../ui/data";
import { Action, Blank, Ico, LinkBtn, More, Panel, Query } from "../../ui/primitives";
import { templateName } from "../../ui/resumeLabels";
import { createResume, fetchResumeRow, workFromRow } from "./resumeStore";

interface Row {
  id: number;
  title: string;
  job_title: string;
  company: string;
  template: string;
  note: string;
  favorite: number;
  updated_at: string | null;
  created_at: string;
  deleted_at: string | null;
}

type ViewName = string;

function viewFromTab(tab: string | null): ViewName {
  return tab === V3.s_d07cee78 || tab === V3.s_fb5fe1e2 ? tab : V3.s_336656c7;
}

export default function ResumesPage() {
  const platform = useBrowserPlatform();
  const db = platform.db;
  const { go, refresh, refreshKey, message, tab } = useV3();
  const compact = useMediaQuery("(max-width: 970px)");
  const narrowCols = useMediaQuery("(max-width: 1230px)");
  const [view, setView] = useState<ViewName>(viewFromTab(tab));
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [busyId, setBusyId] = useState<number | null>(null);

  const state = useAsyncData(async () => {
    return db.all<Row>(
      "SELECT id, title, job_title, company, template, note, favorite, updated_at, created_at, deleted_at FROM resume_record WHERE draft = 0 ORDER BY COALESCE(updated_at, created_at) DESC, id DESC",
    );
  }, [platform, refreshKey]);

  const all = state.data ?? [];
  const active = all.filter((r) => !r.deleted_at);
  const deleted = all.filter((r) => Boolean(r.deleted_at));
  const favorites = active.filter((r) => Boolean(r.favorite));
  const keyword = query.trim().toLowerCase();
  const baseList = view === V3.s_336656c7 ? active : view === V3.s_d07cee78 ? favorites : deleted;
  const list = keyword
    ? baseList.filter((r) =>
        `${r.title} ${r.job_title} ${r.company} ${r.note}`.toLowerCase().includes(keyword),
      )
    : baseList;
  const current = Math.min(page, Math.max(1, Math.ceil(list.length / limit)));
  const pageRows = list.slice((current - 1) * limit, current * limit);

  const switchView = (next: ViewName) => {
    setView(next);
    setPage(1);
    go(next === V3.s_336656c7 ? "/resumes" : `/resumes?tab=${next}`);
  };

  const toggleFavorite = async (row: Row) => {
    const next = !row.favorite;
    try {
      await db.mutate(async (tx) => {
        const now = new Date().toISOString().slice(0, 19).replace("T", " ");
        await tx.run(
          "UPDATE resume_record SET favorite = ?, favorited_at = ?, favorited_at_estimated = 0 WHERE id = ?",
          [next ? 1 : 0, next ? now : null, row.id],
        );
      });
      refresh();
    } catch {
      message.error(V3.s_ec4946ba);
    }
  };

  const remove = async (row: Row) => {
    setBusyId(row.id);
    try {
      await softDeleteResume(db, row.id);
      message.success(V3.s_573efe84);
      refresh();
    } catch {
      message.error(V3.s_2bb0d19c);
    } finally {
      setBusyId(null);
    }
  };

  const restore = async (row: Row) => {
    setBusyId(row.id);
    try {
      const ok = await restoreResume(db, row.id);
      if (ok) {
        message.success(V3.s_9033348c);
        refresh();
      } else {
        message.error(V3.s_9bdcfcf9);
        refresh();
      }
    } catch {
      message.error(V3.s_91014c24);
    } finally {
      setBusyId(null);
    }
  };

  const copy = async (row: Row) => {
    setBusyId(row.id);
    try {
      const stored = await fetchResumeRow(db, row.id);
      if (!stored) {
        message.error(V3.s_722cb37d);
        return;
      }
      const loaded = workFromRow(stored);
      const work = { ...loaded.work, title: V3.t_11b47093(row.title) };
      const created = await createResume(db, work, stored.job_id);
      message.success(V3.s_0a440202);
      refresh();
      go(`/resumes/edit?resume_id=${created.id}`);
    } catch {
      message.error(V3.s_f1db5f91);
    } finally {
      setBusyId(null);
    }
  };

  const ops = (row: Row) =>
    row.deleted_at ? (
      <LinkBtn
        icon={<RollbackOutlined />}
        disabled={busyId === row.id || undefined}
        onClick={() => void restore(row)}
      >
        {V3.s_aa413307}
      </LinkBtn>
    ) : (
      <div className="row ops">
        <LinkBtn onClick={() => go(`/resumes/edit?resume_id=${row.id}`)}>{V3.s_87534181}</LinkBtn>
        <LinkBtn onClick={() => go(`/resumes/preview?resume_id=${row.id}`)}>
          {V3.s_de61aa8e}
        </LinkBtn>
        <More
          items={[
            [V3.s_5afa003b, () => void copy(row)],
            [V3.s_576bbd6d, () => go(`/resumes/preview?resume_id=${row.id}`)],
            [V3.s_ae67b037, () => go(V3.t_fa312ca9(row.id))],
            [V3.s_22559349, () => void remove(row), true],
          ]}
        />
      </div>
    );

  const star = (row: Row) => (
    <Ico
      title={row.favorite ? V3.s_26acae04 : V3.s_d07cee78}
      onClick={() => void toggleFavorite(row)}
    >
      {row.favorite ? <StarFilled className="v3-star" /> : <StarOutlined />}
    </Ico>
  );

  const columns: ColumnsType<Row> = [
    { title: V3.s_d07cee78, width: 64, align: "center", render: (_, row) => star(row) },
    {
      title: V3.s_47dcce86,
      render: (_, row) => (
        <LinkBtn onClick={() => go(`/resumes/edit?resume_id=${row.id}`)}>{row.title}</LinkBtn>
      ),
    },
    {
      title: V3.s_a0176315,
      render: (_, row) => (
        <>
          {row.job_title || V3.s_d8ee1960}
          <small>{row.company || "—"}</small>
        </>
      ),
    },
    {
      title: V3.s_06d0f38d,
      width: 88,
      render: (_, row) => (
        <Tag color="blue" bordered={false}>
          {templateName(row.template)}
        </Tag>
      ),
    },
    ...(narrowCols
      ? []
      : [{ title: V3.s_e0361480, width: "17%", dataIndex: "note" as const, ellipsis: true }]),
    {
      title: V3.s_093dea88,
      width: 124,
      render: (_, row) => shortTime(row.updated_at || row.created_at),
    },
    { title: V3.s_f3ea6d34, width: 194, align: "right" as const, render: (_, row) => ops(row) },
  ];

  const emptyTitle = keyword
    ? V3.s_837bb84b
    : view === V3.s_fb5fe1e2
      ? V3.s_adf65ee5
      : view === V3.s_d07cee78
        ? V3.s_af023de7
        : V3.s_3b9a3bb9;

  return (
    <>
      <div className="row toolbar wrap">
        <Action icon={<PlusOutlined />} type="primary" onClick={() => go("/resumes/edit?new=1")}>
          {V3.s_484a100f}
        </Action>
        <Action icon={<RobotOutlined />} onClick={() => go(V3.s_680a11ff)}>
          {V3.s_869fa4d9}
        </Action>
        <Action className="external" onClick={() => go("/resumes/external")}>
          {V3.s_045d9b97}
        </Action>
        <div className="stretch" />
        <Query
          v={query}
          set={(v) => {
            setQuery(v);
            setPage(1);
          }}
          hint={V3.s_30a25e0c}
        />
      </div>
      <Segmented
        className="self"
        options={[V3.s_336656c7, V3.s_d07cee78, V3.s_fb5fe1e2]}
        value={view}
        onChange={(v) => switchView(String(v) as ViewName)}
      />

      {state.loading && !state.data ? (
        <div className="v3-loading">{V3.s_300ee3de}</div>
      ) : state.error && !state.data ? (
        <Panel>
          <div className="v3-error">{V3.s_5c832748}</div>
        </Panel>
      ) : !list.length ? (
        <Panel>
          <Blank title={emptyTitle}>
            {!keyword && view === V3.s_336656c7 ? (
              <Button type="primary" onClick={() => go("/resumes/edit?new=1")}>
                {V3.s_484a100f}
              </Button>
            ) : null}
          </Blank>
        </Panel>
      ) : (
        <>
          {compact ? (
            <div className="stack compact">
              {pageRows.map((row) => (
                <Panel key={row.id} cls="listtile">
                  <div className="row between">
                    <strong>
                      <LinkBtn onClick={() => go(`/resumes/edit?resume_id=${row.id}`)}>
                        {row.title}
                      </LinkBtn>
                    </strong>
                    {!row.deleted_at ? star(row) : null}
                  </div>
                  <div className="muted">
                    {row.job_title || V3.s_d8ee1960} · {templateName(row.template)}
                  </div>
                  <div className="row between">
                    <small>{shortTime(row.updated_at || row.created_at)}</small>
                    {ops(row)}
                  </div>
                </Panel>
              ))}
            </div>
          ) : (
            <Table<Row>
              className="rf-grid"
              rowKey="id"
              tableLayout="fixed"
              pagination={false}
              dataSource={pageRows}
              columns={columns}
            />
          )}
          <div className="row pager">
            <span>
              {V3.s_497064be}
              {list.length} {V3.s_69d28aa1}
            </span>
            <Pagination
              size={compact ? "small" : "middle"}
              current={current}
              total={list.length}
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
    </>
  );
}
