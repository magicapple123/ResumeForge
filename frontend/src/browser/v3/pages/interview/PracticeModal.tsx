// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 逐题练习 (S32): real questions from prep sets, per-question answers, save to interview records. */
import { Alert, Button, Input, Modal } from "antd";
import { useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { createExperienceRecord } from "../../../features/interview/repository";
import type { PrepRecord } from "../../../features/interview/types";
import { splitLines } from "../../../features/interview/helpers";
import { todayLocalStamp } from "../../../features/tracker/trackerUtils";
import { useV3 } from "../../ui/context";

interface Props {
  preps: readonly PrepRecord[];
  onClose: () => void;
}

export default function PracticeModal({ preps, onClose }: Props) {
  const db = useBrowserPlatform().db;
  const { message, refresh } = useV3();
  const { t } = useI18n();
  const pool = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const prep of preps) {
      for (const group of prep.groups) {
        for (const item of group.questions) {
          const text = item.question.trim();
          if (!text || seen.has(text)) continue;
          seen.add(text);
          list.push(text);
        }
      }
    }
    return list;
  }, [preps]);

  const [questions, setQuestions] = useState<string[] | null>(pool.length ? pool : null);
  const [draft, setDraft] = useState("");
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const drafted = splitLines(draft);
  const current = questions ? (answers[step] ?? "") : "";
  const hasAnswers = answers.some((value) => (value ?? "").trim().length > 0);

  const requestClose = () => {
    if (saving) return;
    if (hasAnswers) setConfirmLeave(true);
    else onClose();
  };

  const startDraft = () => {
    if (!drafted.length) return;
    setQuestions(drafted);
    setStep(0);
    setAnswers([]);
    setError("");
  };

  const write = (value: string) => {
    setAnswers((prev) => {
      const next = [...prev];
      next[step] = value;
      return next;
    });
  };

  const save = async () => {
    if (!questions || saving) return;
    setSaving(true);
    setError("");
    try {
      const content = questions
        .map((question, index) => `${question}\n${(answers[index] ?? "").trim()}`)
        .join("\n\n");
      await createExperienceRecord(db, {
        title: V3.s_163b05c0,
        company: V3.s_76338580,
        position: "",
        job_id: null,
        content,
        questions,
        tags: [],
        difficulty: "",
        round_type: "",
        interview_date: todayLocalStamp(),
      });
      message.success(V3.s_cdffea5d);
      refresh();
      onClose();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setSaving(false);
    }
  };

  const last = questions ? step === questions.length - 1 : false;
  const title = questions ? V3.t_38e7bace(step + 1, questions.length) : V3.s_163b05c0;

  const footer = confirmLeave ? (
    <div className="row between wrap">
      <span className="muted">{V3.s_d9fe2ca3}</span>
      <div className="row">
        <Button onClick={() => setConfirmLeave(false)}>{V3.s_3062e958}</Button>
        <Button danger onClick={onClose}>
          {V3.s_21afd770}
        </Button>
      </div>
    </div>
  ) : (
    <div className="row between wrap">
      <Button onClick={requestClose} disabled={saving}>
        {V3.s_c4ca269f}
      </Button>
      {questions ? (
        <div className="row">
          {step > 0 ? (
            <Button onClick={() => setStep(step - 1)} disabled={saving}>
              {V3.s_c7f62d16}
            </Button>
          ) : null}
          <Button
            type="primary"
            loading={saving}
            disabled={!current.trim()}
            onClick={() => {
              if (last) void save();
              else setStep(step + 1);
            }}
          >
            {last ? V3.s_da28f81e : V3.s_2d4c3791}
          </Button>
        </div>
      ) : (
        <Button type="primary" disabled={!drafted.length} onClick={startDraft}>
          {V3.s_f880114f}
        </Button>
      )}
    </div>
  );

  return (
    <Modal
      open
      title={title}
      width={640}
      destroyOnHidden
      mask={{ closable: false }}
      onCancel={requestClose}
      footer={footer}
    >
      <div className="drawerform">
        {error ? <Alert type="warning" showIcon title={error} /> : null}
        {questions ? (
          <div className="stack">
            <b>{questions[step]}</b>
            <Input.TextArea
              rows={6}
              aria-label={V3.s_df2cc07f}
              placeholder={V3.s_df2cc07f}
              value={current}
              onChange={(event) => write(event.target.value)}
            />
            <p className="muted">{V3.s_79deedd8}</p>
          </div>
        ) : (
          <>
            <Alert type="info" showIcon title={V3.s_44f6b008} description={V3.s_2cf4d1e6} />
            <label className="v3-field">
              <span>{V3.s_d5b61565}</span>
              <Input.TextArea
                autoSize={{ minRows: 4, maxRows: 10 }}
                aria-label={V3.s_429cc55c}
                placeholder={V3.s_9aa8fab8}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
            </label>
          </>
        )}
      </div>
    </Modal>
  );
}
