// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 模拟面试 /interview — S32/S33/S65: prep sets, records, reviews + practice. */
import { EditOutlined, PlusOutlined, RobotOutlined } from "@ant-design/icons";
import { Alert, Button, Collapse, Popconfirm, Segmented, Tag } from "antd";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import {
  deleteExperienceRecord,
  deletePrepRecord,
  deleteReviewRecord,
  listExperienceRecords,
  listJobOptions,
  listPrepRecords,
  listReviewRecords,
} from "../../../features/interview/repository";
import type { ExperienceRecord, PrepRecord, ReviewRecord } from "../../../features/interview/types";
import {
  analysisFollowUps,
  analysisFramework,
  analysisHasContent,
  analysisKeyPoints,
  analysisPitfalls,
} from "../../../features/interview/helpers";
import { difficultyText, roundTypeText } from "../../../features/interview/labels";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { Blank, LinkBtn, Panel } from "../../ui/primitives";
import PrepFormModal from "./PrepFormModal";
import PracticeModal from "./PracticeModal";
import RecordFormModal, { type RecordPrefill } from "./RecordFormModal";
import ReviewFormModal from "./ReviewFormModal";
import "./interview.css";

const TAB_LABELS = [V3.s_538e0348, V3.s_295112cc, V3.s_56211dd7] as const;
type TabLabel = (typeof TAB_LABELS)[number];

type FormState =
  | { kind: "prep"; record: PrepRecord | null }
  | { kind: "record"; record: ExperienceRecord | null; prefill: RecordPrefill | null }
  | { kind: "review"; record: ReviewRecord | null };

function initialTab(param: string | null): TabLabel {
  return (TAB_LABELS as readonly string[]).includes(param ?? "")
    ? (param as TabLabel)
    : V3.s_538e0348;
}

function CardActions({
  noun,
  onEdit,
  onDelete,
}: {
  noun: string;
  onEdit: () => void;
  onDelete: () => Promise<void>;
}) {
  return (
    <div className="iv-card-actions">
      <LinkBtn icon={<EditOutlined />} onClick={onEdit}>
        {V3.s_fda22a30}
      </LinkBtn>
      <Popconfirm
        title={V3.t_6d532c03(noun)}
        description={V3.s_d844ef48}
        okText={V3.s_3755f56f}
        cancelText={V3.s_4d0b4688}
        okButtonProps={{ danger: true }}
        onConfirm={onDelete}
      >
        <LinkBtn danger>{V3.s_3755f56f}</LinkBtn>
      </Popconfirm>
    </div>
  );
}

function PrepCard({
  prep,
  onEdit,
  onDelete,
  onRecord,
}: {
  prep: PrepRecord;
  onEdit: () => void;
  onDelete: () => Promise<void>;
  onRecord: () => void;
}) {
  const groups = prep.groups.filter((group) =>
    group.questions.some((item) => item.question.trim()),
  );
  const items = groups.flatMap((group) =>
    group.questions
      .filter((item) => item.question.trim())
      .map((item, index) => ({
        key: `${group.type}-${index}`,
        label: item.question,
        children: (
          <div className="stack tight">
            {item.purpose ? (
              <p className="muted">
                {V3.s_a5f200fe}
                {item.purpose}
              </p>
            ) : null}
            {item.answer_hint ? <p className="iv-measure">{item.answer_hint}</p> : null}
            {!item.purpose && !item.answer_hint ? <p className="muted">{V3.s_9429d475}</p> : null}
          </div>
        ),
      })),
  );
  return (
    <Panel
      title={prep.job_title.trim() || prep.company.trim() || V3.s_e4dee1a3}
      extra={
        <div className="row wrap">
          <Tag bordered={false}>{prep.company.trim() || V3.s_623c37fb}</Tag>
          <CardActions noun={V3.s_daac2e85} onEdit={onEdit} onDelete={onDelete} />
        </div>
      }
    >
      <div className="padded stack">
        {items.length ? <Collapse ghost items={items} /> : <p className="muted">{V3.s_67ee90b4}</p>}
        <LinkBtn className="self" onClick={onRecord}>
          {V3.s_1f71a9f6}
        </LinkBtn>
      </div>
    </Panel>
  );
}

function RecordCard({
  record,
  onEdit,
  onDelete,
}: {
  record: ExperienceRecord;
  onEdit: () => void;
  onDelete: () => Promise<void>;
}) {
  const { t } = useI18n();
  return (
    <Panel
      title={
        record.title.trim() || record.company.trim() || record.position.trim() || V3.s_bb6a8a90
      }
      extra={
        <div className="row wrap">
          <Tag bordered={false}>{record.company.trim() || V3.s_623c37fb}</Tag>
          <CardActions noun={V3.s_e25e2de1} onEdit={onEdit} onDelete={onDelete} />
        </div>
      }
    >
      <div className="padded stack">
        <div className="row wrap">
          {record.round_type ? (
            <Tag bordered={false} color="blue">
              {roundTypeText(record.round_type, t)}
            </Tag>
          ) : null}
          {record.difficulty ? (
            <Tag bordered={false}>{difficultyText(record.difficulty, t)}</Tag>
          ) : null}
          {record.interview_date ? <small>{record.interview_date}</small> : null}
          {record.tags.map((tag) => (
            <Tag bordered={false} key={tag}>
              {tag}
            </Tag>
          ))}
        </div>
        {record.questions.length ? (
          <div>
            <small>{V3.s_10aef57a}</small>
            <ul className="interviewQs">
              {record.questions.map((item, index) => (
                <li key={`${index}-${item}`}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="iv-measure">{record.content || V3.s_a8c37aea}</p>
      </div>
    </Panel>
  );
}

function ReviewCard({
  record,
  onEdit,
  onDelete,
}: {
  record: ReviewRecord;
  onEdit: () => void;
  onDelete: () => Promise<void>;
}) {
  const framework = analysisFramework(record.analysis);
  const keyPoints = analysisKeyPoints(record.analysis);
  const followUps = analysisFollowUps(record.analysis);
  const pitfalls = analysisPitfalls(record.analysis);
  const questionText =
    typeof record.analysis.question === "string" ? record.analysis.question.trim() : "";
  const empty =
    !record.questions.length &&
    !framework &&
    !keyPoints.length &&
    !followUps.length &&
    !pitfalls.length &&
    !analysisHasContent(record.analysis);
  return (
    <Panel
      title={
        [record.company.trim(), record.job_title.trim()].filter(Boolean).join(" · ") ||
        V3.s_56211dd7
      }
      extra={
        <div className="row wrap">
          <Tag bordered={false}>{record.company.trim() || V3.s_623c37fb}</Tag>
          <CardActions noun={V3.s_8af98fa9} onEdit={onEdit} onDelete={onDelete} />
        </div>
      }
    >
      <div className="padded stack">
        {record.questions.length ? (
          <div>
            <small>{V3.s_ccd1c055}</small>
            <ul className="interviewQs">
              {record.questions.map((item, index) => (
                <li key={`${index}-${item}`}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {questionText ? (
          <div>
            <small>{V3.s_f6be2300}</small>
            <p>{questionText}</p>
          </div>
        ) : null}
        <div className="iv-analysis">
          {framework ? (
            <div>
              <h4>{V3.s_92363284}</h4>
              <p className="iv-measure">{framework}</p>
            </div>
          ) : null}
          {keyPoints.length ? (
            <div>
              <h4>{V3.s_04e17768}</h4>
              <ul>
                {keyPoints.map((item, index) => (
                  <li key={`${index}-${item}`}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {followUps.length ? (
            <div>
              <h4>{V3.s_083553f1}</h4>
              <ul>
                {followUps.map((item, index) => (
                  <li key={`${index}-${item}`}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {pitfalls.length ? (
            <div>
              <h4>{V3.s_4576c31d}</h4>
              <ul>
                {pitfalls.map((item, index) => (
                  <li key={`${index}-${item}`}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
        {empty ? <p className="muted">{V3.s_d9d31750}</p> : null}
      </div>
    </Panel>
  );
}

export default function InterviewPage() {
  const { tab, go, refresh, message } = useV3();
  const { t } = useI18n();
  const db = useBrowserPlatform().db;
  const { data, error } = useAsyncData(async () => {
    const [prep, records, reviews, jobs] = await Promise.all([
      listPrepRecords(db),
      listExperienceRecords(db),
      listReviewRecords(db),
      listJobOptions(db),
    ]);
    return { prep, records, reviews, jobs };
  }, [db]);

  const [tabLabel, setTabLabel] = useState<TabLabel>(() => initialTab(tab));
  const [form, setForm] = useState<FormState | null>(null);
  const [practiceOpen, setPracticeOpen] = useState(false);

  useEffect(() => {
    if (tab && (TAB_LABELS as readonly string[]).includes(tab) && tab !== tabLabel) {
      setTabLabel(tab as TabLabel);
    }
  }, [tab, tabLabel]);

  const remove = async (kind: FormState["kind"], id: number) => {
    try {
      if (kind === "prep") await deletePrepRecord(db, id);
      else if (kind === "record") await deleteExperienceRecord(db, id);
      else await deleteReviewRecord(db, id);
      message.success(V3.s_fb5fe1e2);
      refresh();
    } catch (err) {
      message.error(errorText(t, err));
    }
  };

  const closeAndRefresh = (text: string) => {
    setForm(null);
    message.success(text);
    refresh();
  };

  const addLabel =
    tabLabel === V3.s_538e0348
      ? V3.s_d0f0fd5f
      : tabLabel === V3.s_295112cc
        ? V3.s_cedf1b25
        : V3.s_030cd58a;
  const openCreate = () => {
    if (tabLabel === V3.s_538e0348) setForm({ kind: "prep", record: null });
    else if (tabLabel === V3.s_295112cc) setForm({ kind: "record", record: null, prefill: null });
    else setForm({ kind: "review", record: null });
  };

  const prep = data?.prep ?? [];
  const records = data?.records ?? [];
  const reviews = data?.reviews ?? [];
  const activeEmpty =
    tabLabel === V3.s_538e0348
      ? prep.length === 0
      : tabLabel === V3.s_295112cc
        ? records.length === 0
        : reviews.length === 0;

  return (
    <>
      <div className="row between wrap responsive-tabs">
        <Segmented
          options={[...TAB_LABELS]}
          value={tabLabel}
          onChange={(value) => setTabLabel(value as TabLabel)}
        />
        <div className="row wrap">
          <Button onClick={() => setPracticeOpen(true)}>{V3.s_163b05c0}</Button>
          <Button icon={<RobotOutlined />} onClick={() => go(V3.s_f680bdba)}>
            {V3.s_7336a526}
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            {addLabel}
          </Button>
        </div>
      </div>

      {error ? (
        <Panel>
          <div className="padded">
            <Alert type="error" showIcon title={V3.t_782a3621(errorText(t, error))} />
          </div>
        </Panel>
      ) : !data ? (
        <div className="v3-loading">{V3.s_300ee3de}</div>
      ) : activeEmpty ? (
        <Panel>
          <Blank title={V3.s_8b74468d} />
        </Panel>
      ) : tabLabel === V3.s_538e0348 ? (
        prep.map((item) => (
          <PrepCard
            key={item.id}
            prep={item}
            onEdit={() => setForm({ kind: "prep", record: item })}
            onDelete={() => remove("prep", item.id)}
            onRecord={() =>
              setForm({
                kind: "record",
                record: null,
                prefill: {
                  title: item.job_title.trim() || item.company.trim(),
                  company: item.company.trim(),
                  jobId: item.job_id,
                },
              })
            }
          />
        ))
      ) : tabLabel === V3.s_295112cc ? (
        records.map((item) => (
          <RecordCard
            key={item.id}
            record={item}
            onEdit={() => setForm({ kind: "record", record: item, prefill: null })}
            onDelete={() => remove("record", item.id)}
          />
        ))
      ) : (
        reviews.map((item) => (
          <ReviewCard
            key={item.id}
            record={item}
            onEdit={() => setForm({ kind: "review", record: item })}
            onDelete={() => remove("review", item.id)}
          />
        ))
      )}

      {form?.kind === "prep" && data ? (
        <PrepFormModal
          record={form.record}
          jobs={data.jobs}
          onClose={() => setForm(null)}
          onSaved={closeAndRefresh}
        />
      ) : null}
      {form?.kind === "record" && data ? (
        <RecordFormModal
          record={form.record}
          prefill={form.prefill}
          jobs={data.jobs}
          onClose={() => setForm(null)}
          onSaved={closeAndRefresh}
        />
      ) : null}
      {form?.kind === "review" && data ? (
        <ReviewFormModal
          record={form.record}
          jobs={data.jobs}
          onClose={() => setForm(null)}
          onSaved={closeAndRefresh}
        />
      ) : null}
      {practiceOpen && data ? (
        <PracticeModal preps={data.prep} onClose={() => setPracticeOpen(false)} />
      ) : null}
    </>
  );
}
