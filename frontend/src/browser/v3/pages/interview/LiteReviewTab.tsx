// SPDX-License-Identifier: Apache-2.0
/** Interview review list, detail, edit and creation views. */
import { App, Alert, Button, Modal, Tag } from "antd";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import { Blank } from "../../ui/primitives";
import { listLiteJobs, listLiteResumes } from "./liteBankRepo";
import type { InterviewSession, Json, LiteJob, LiteResume, ReviewRecord } from "./liteRepoShared";
import LiteReviewForm from "./LiteReviewForm";
import LiteReviewNewModal from "./LiteReviewNewModal";
import { deleteReview, listReviews } from "./liteReviewRepo";
import { listSessions } from "./liteSessionRepo";

interface Props {
  initialNew: boolean;
  initialSessionId: number | null;
}

function textOf(value: unknown): string {
  return Array.isArray(value)
    ? value.map(String).join("\n")
    : typeof value === "string"
      ? value
      : "";
}

export default function LiteReviewTab({ initialNew, initialSessionId }: Props) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message } = useV3();
  const { modal } = App.useApp();
  const [, setSearchParams] = useSearchParams();
  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [sessions, setSessions] = useState<InterviewSession[]>([]);
  const [jobs, setJobs] = useState<LiteJob[]>([]);
  const [resumes, setResumes] = useState<LiteResume[]>([]);
  const [error, setError] = useState("");
  const [view, setView] = useState<"list" | "form" | "detail">("list");
  const [editing, setEditing] = useState<ReviewRecord | null>(null);
  const [detail, setDetail] = useState<ReviewRecord | null>(null);
  const [formSession, setFormSession] = useState<number | null>(null);
  const [newOpen, setNewOpen] = useState(initialNew || initialSessionId != null);
  const [newSession, setNewSession] = useState<number | null>(initialSessionId);
  const [historyOpen, setHistoryOpen] = useState(false);

  const reload = async () => {
    setReviews(await listReviews(platform.db));
  };

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [reviewRows, sessionRows, jobRows, resumeRows] = await Promise.all([
          listReviews(platform.db),
          listSessions(platform.db, { limit: 100 }),
          listLiteJobs(platform.db),
          listLiteResumes(platform.db),
        ]);
        if (!alive) return;
        setReviews(reviewRows);
        setSessions(sessionRows);
        setJobs(jobRows);
        setResumes(resumeRows);
      } catch (cause) {
        if (alive) setError(errorText(t, cause));
      }
    })();
    return () => {
      alive = false;
    };
  }, [platform, t]);

  const openNew = (sessionId: number | null = null) => {
    setEditing(null);
    setFormSession(sessionId);
    setNewSession(sessionId);
    setNewOpen(true);
  };

  const remove = (record: ReviewRecord) => {
    modal.confirm({
      title: V3.lite_rev_delete_title,
      content: V3.lite_rev_delete_body.replace(
        V3.lite_ph_name,
        record.title || record.job_title || V3.lite_rev_new,
      ),
      okText: V3.lite_rev_delete_confirm,
      cancelText: V3.lite_cancel,
      okButtonProps: { danger: true },
      onOk: async () => {
        await deleteReview(platform.db, record.id);
        message.success(V3.lite_rev_delete_confirm);
        setView("list");
        setDetail(null);
        await reload();
      },
    });
  };

  if (view === "form") {
    return (
      <LiteReviewForm
        key={`${editing?.id ?? "new"}-${formSession ?? "none"}`}
        record={editing}
        initialSessionId={formSession}
        sessions={sessions}
        jobs={jobs}
        onBack={() => {
          setView("list");
          setEditing(null);
        }}
        onSaved={() => {
          void reload();
          setView("list");
          setEditing(null);
        }}
      />
    );
  }

  if (view === "detail" && detail) {
    const analysis = detail.analysis as Json;
    const listBlock = (label: string, value: unknown) => {
      const text = textOf(value);
      if (!text) return null;
      return (
        <div>
          <b>{label}</b>
          <div style={{ whiteSpace: "pre-wrap" }}>{text}</div>
        </div>
      );
    };
    return (
      <div className="stack">
        <div className="row between wrap">
          <Button onClick={() => setView("list")}>{V3.lite_ai_batch_back}</Button>
          <div className="row wrap">
            <Button
              onClick={() => {
                setEditing(detail);
                setFormSession(null);
                setView("form");
              }}
            >
              {V3.lite_rev_edit}
            </Button>
            <Button danger onClick={() => remove(detail)}>
              {V3.lite_iv_delete}
            </Button>
          </div>
        </div>
        <div className="panel padded stack">
          <div className="row wrap">
            <h3>{detail.title || detail.job_title || V3.lite_rev_detail}</h3>
            {typeof analysis.score === "number" ? (
              <Tag color="blue" bordered={false}>
                {V3.lite_rev_score} {analysis.score}
              </Tag>
            ) : null}
            {detail.model ? <Tag bordered={false}>{detail.model}</Tag> : null}
          </div>
          <small className="muted">
            {[detail.job_title, detail.company].filter(Boolean).join(" · ")}
          </small>
          {detail.questions.length ? (
            <div>
              <b>{V3.lite_rev_questions}</b>
              <ol>
                {detail.questions.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ol>
            </div>
          ) : null}
          {listBlock(V3.lite_rev_summary, analysis.summary)}
          {listBlock(V3.lite_rev_intent, analysis.intent)}
          {listBlock(V3.lite_rev_gaps, analysis.gaps)}
          {listBlock(V3.lite_rev_strengths, analysis.strengths)}
          {listBlock(V3.lite_rev_suggestions, detail.suggestions)}
          {listBlock(V3.lite_rev_notes, analysis.notes)}
          {listBlock(V3.lite_rev_material, detail.material)}
        </div>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="panel">
        <div className="panelhead">
          <b>{V3.lite_iv_tab_review}</b>
          <div className="row wrap">
            {reviews.length > 0 ? (
              <Button onClick={() => setHistoryOpen(true)}>{V3.lite_rev_from_history}</Button>
            ) : null}
            <Button type="primary" onClick={() => openNew(null)}>
              {V3.lite_rev_new}
            </Button>
          </div>
        </div>
        <div className="padlist">
          {error ? <Alert type="error" showIcon title={error} /> : null}
          {reviews.length === 0 ? (
            <Blank title={V3.lite_rev_empty}>
              <Button type="link" onClick={() => setHistoryOpen(true)}>
                {V3.lite_rev_from_history}
              </Button>
            </Blank>
          ) : (
            reviews.map((record) => (
              <div className="row between wrap rule" key={record.id}>
                <div>
                  <b>{record.title || record.job_title || V3.lite_rev_new}</b>
                  <div>
                    <small className="muted">
                      {[record.job_title, record.company].filter(Boolean).join(" · ")}
                    </small>
                  </div>
                </div>
                <div className="row wrap">
                  <Button
                    size="small"
                    type="link"
                    onClick={() => {
                      setDetail(record);
                      setView("detail");
                    }}
                  >
                    {V3.lite_ai_view_result}
                  </Button>
                  <Button
                    size="small"
                    type="link"
                    onClick={() => {
                      setEditing(record);
                      setFormSession(null);
                      setView("form");
                    }}
                  >
                    {V3.lite_rev_edit}
                  </Button>
                  <Button size="small" danger type="link" onClick={() => remove(record)}>
                    {V3.lite_iv_delete}
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
      <Modal
        open={historyOpen}
        title={V3.lite_iv_history}
        footer={null}
        onCancel={() => setHistoryOpen(false)}
      >
        <div className="padlist">
          {sessions.length === 0 ? (
            <Alert type="info" showIcon title={V3.lite_history_empty} />
          ) : (
            sessions.map((item) => (
              <div className="row between wrap rule" key={item.id}>
                <div>
                  <b>{item.title || item.job_title || V3.lite_iv_generic}</b>
                  <div>
                    <small className="muted">
                      {item.status === "finished"
                        ? V3.lite_iv_status_finished
                        : V3.lite_iv_status_active}
                    </small>
                  </div>
                </div>
                <Button
                  size="small"
                  onClick={() => {
                    setHistoryOpen(false);
                    openNew(item.id);
                  }}
                >
                  {V3.lite_rev_new}
                </Button>
              </div>
            ))
          )}
        </div>
      </Modal>
      {newOpen ? (
        <LiteReviewNewModal
          open
          sessions={sessions}
          jobs={jobs}
          resumes={resumes}
          initialSessionId={newSession}
          onClose={() => {
            setNewOpen(false);
            setSearchParams({ tab: "review" });
          }}
          onSaved={() => {
            void reload();
            setNewOpen(false);
            setView("list");
            setSearchParams({ tab: "review" });
          }}
        />
      ) : null}
    </div>
  );
}
