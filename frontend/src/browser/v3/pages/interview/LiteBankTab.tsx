// SPDX-License-Identifier: Apache-2.0
/** Question bank list: generate by job/resume/material, append with dedupe, edit and practice. */
import { PlusOutlined } from "@ant-design/icons";
import { Alert, App, Button } from "antd";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { InterviewPrepResult } from "../../../core/ai/types";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import { Blank, LinkBtn, Panel } from "../../ui/primitives";
import LiteAiRunnerModal from "../ai/LiteAiRunnerModal";
import {
  appendBankGroups,
  bankDisplayTitle,
  createBank,
  deleteBank,
  flattenQuestions,
  listBanks,
  listLiteJobs,
  listLiteResumes,
  normalizeGroups,
  saveBankGroups,
} from "./liteBankRepo";
import LiteBankGenModal, { type BankDraft } from "./LiteBankGenModal";
import LiteBankPractice from "./LiteBankPractice";
import type { BankRecord, LiteJob, LiteResume } from "./liteRepoShared";

export default function LiteBankTab({ initialJobId }: { initialJobId?: number | null } = {}) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message } = useV3();
  const { modal } = App.useApp();
  const [banks, setBanks] = useState<BankRecord[]>([]);
  const [jobs, setJobs] = useState<LiteJob[]>([]);
  const [resumes, setResumes] = useState<LiteResume[]>([]);
  const [error, setError] = useState("");
  const [gen, setGen] = useState<{ bank: BankRecord | null } | null>(null);
  const [runner, setRunner] = useState<BankDraft | null>(null);
  const [practiceId, setPracticeId] = useState<number | null>(null);
  const autoOpenedRef = useRef(false);

  const reload = async () => {
    setBanks(await listBanks(platform.db));
  };

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [bankRows, jobRows, resumeRows] = await Promise.all([
          listBanks(platform.db),
          listLiteJobs(platform.db),
          listLiteResumes(platform.db),
        ]);
        if (!alive) return;
        setBanks(bankRows);
        setJobs(jobRows);
        setResumes(resumeRows);
      } catch (cause) {
        if (alive) setError(errorText(t, cause));
      }
    })();
    return () => {
      alive = false;
    };
  }, [initialJobId, platform, t]);

  useEffect(() => {
    // ?job=<id> from a job card opens the generator once for that job; closing it stays closed.
    if (autoOpenedRef.current || initialJobId == null) return;
    if (!jobs.some((job) => job.id === initialJobId)) return;
    autoOpenedRef.current = true;
    setGen({ bank: null });
  }, [initialJobId, jobs]);

  const practiceBank = banks.find((item) => item.id === practiceId) ?? null;

  const removeBank = (bank: BankRecord) => {
    const name = bankDisplayTitle(bank, V3.lite_iv_generic);
    modal.confirm({
      title: V3.lite_iv_delete_bank_title,
      content: V3.lite_iv_delete_bank_body.replace(V3.lite_ph_name, name),
      okText: V3.lite_iv_delete_bank_confirm,
      cancelText: V3.lite_cancel,
      okButtonProps: { danger: true },
      onOk: async () => {
        await deleteBank(platform.db, bank.id);
        message.success(V3.lite_iv_delete_bank_confirm);
        await reload();
      },
    });
  };

  const finishGenerate = async (result: unknown, model: string, mode: string) => {
    if (!runner) return;
    const prep = result as InterviewPrepResult;
    const incoming = normalizeGroups(prep.groups);
    if (incoming.length === 0) {
      message.error(V3.lite_iv_bank_empty);
      return;
    }
    const draft = runner;
    setRunner(null);
    try {
      if (draft.bankId !== null) {
        const existing = banks.find((item) => item.id === draft.bankId);
        if (!existing) {
          message.error(V3.lite_iv_bank_empty);
          return;
        }
        const { added, groups } = appendBankGroups(existing.groups, incoming);
        if (added.length === 0) {
          message.warning(V3.lite_iv_bank_dup);
          return;
        }
        await saveBankGroups(platform.db, existing.id, groups, {
          model: model || mode,
        });
        await reload();
        message.success(V3.lite_iv_bank_saved);
      } else {
        const id = await createBank(platform.db, {
          job_id: draft.jobId,
          job_title: draft.jobTitle,
          company: draft.company,
          resume_id: draft.resumeId,
          resume_title: draft.resumeTitle,
          groups: incoming,
          model: model || mode,
        });
        await reload();
        message.success(V3.lite_iv_bank_saved);
        setPracticeId(id);
      }
    } catch (cause) {
      setError(errorText(t, cause));
    }
  };

  const finishManual = async (draft: BankDraft, typeLabel: string, lines: string[]) => {
    setGen(null);
    const incoming = normalizeGroups([{ type: typeLabel, questions: lines }]);
    if (incoming.length === 0) {
      message.error(V3.lite_iv_bank_empty);
      return;
    }
    try {
      if (draft.bankId !== null) {
        const existing = banks.find((item) => item.id === draft.bankId);
        if (!existing) {
          message.error(V3.lite_iv_bank_empty);
          return;
        }
        const { added, groups } = appendBankGroups(existing.groups, incoming);
        if (added.length === 0) {
          message.warning(V3.lite_iv_bank_dup);
          return;
        }
        await saveBankGroups(platform.db, existing.id, groups, {
          model: "manual",
        });
        await reload();
        message.success(V3.lite_iv_bank_saved);
      } else {
        const id = await createBank(platform.db, {
          job_id: draft.jobId,
          job_title: draft.jobTitle,
          company: draft.company,
          resume_id: draft.resumeId,
          resume_title: draft.resumeTitle,
          groups: incoming,
          model: "manual",
        });
        await reload();
        message.success(V3.lite_iv_bank_saved);
        setPracticeId(id);
      }
    } catch (cause) {
      setError(errorText(t, cause));
    }
  };

  if (practiceBank) {
    return (
      <LiteBankPractice
        bank={practiceBank}
        onBack={() => setPracticeId(null)}
        onSaved={() => void reload()}
      />
    );
  }

  return (
    <div className="stack">
      <Panel
        title={V3.lite_iv_bank_title}
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setGen({ bank: null })}>
            {V3.lite_iv_bank_generate}
          </Button>
        }
      >
        <div className="padlist">
          {error ? <Alert type="error" showIcon title={error} /> : null}
          {banks.length === 0 ? (
            <Blank title={V3.lite_iv_bank_empty} inline />
          ) : (
            banks.map((bank) => {
              const count = flattenQuestions(bank.groups).length;
              const sub = V3.lite_iv_bank_questions_n.replace(V3.lite_ph_n, String(count));
              return (
                <div className="lr" key={bank.id}>
                  <div className="grow">
                    <strong>{bankDisplayTitle(bank, V3.lite_iv_generic)}</strong>
                    <small>{sub}</small>
                  </div>
                  <LinkBtn onClick={() => setPracticeId(bank.id)}>
                    {V3.lite_iv_bank_practice}
                  </LinkBtn>
                  <LinkBtn onClick={() => setGen({ bank })}>{V3.lite_iv_bank_append}</LinkBtn>
                  <LinkBtn danger onClick={() => removeBank(bank)}>
                    {V3.lite_iv_delete}
                  </LinkBtn>
                </div>
              );
            })
          )}
        </div>
      </Panel>
      {gen ? (
        <LiteBankGenModal
          bank={gen.bank}
          jobs={jobs}
          initialJobId={initialJobId}
          resumes={resumes}
          onClose={() => setGen(null)}
          onRun={(draft) => {
            setGen(null);
            setRunner(draft);
          }}
          onManual={(draft, typeLabel, lines) => void finishManual(draft, typeLabel, lines)}
        />
      ) : null}
      {runner ? (
        <LiteAiRunnerModal
          open
          workflow="interview_prep"
          input={runner.input}
          title={runner.bankId ? V3.lite_iv_bank_append_run : V3.lite_iv_bank_run}
          onClose={() => setRunner(null)}
          onResult={(result, meta) => void finishGenerate(result, meta.model, meta.mode)}
        />
      ) : null}
    </div>
  );
}
