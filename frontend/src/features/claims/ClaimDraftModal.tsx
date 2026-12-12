// SPDX-License-Identifier: Apache-2.0
/**
 * 从一段资料草拟台账条目：粘贴 → 生成草稿 → 逐条核对 → 保存。
 *
 * 草稿一律带「待确认」状态入库，所以这里的核对环节不是走过场：用户至少要看一眼
 * 原始事实有没有被曲解。候选表述允许就地改，因为那是最常需要调整的一栏。
 */
import {App, Button, Input, Modal, Popconfirm, Select, Space, Typography, } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import EmptyState from "../../components/common/EmptyState";
import InlineConfirmBar from "../../components/common/InlineConfirmBar";
import ClaimDraftRows, { type DraftRow } from "./ClaimDraftRows";
import { createClaim } from "../../api/claims";
import { startAiTask, attachAiTaskUi } from "../../utils/aiTaskEntry";
import {
  CLAIM_DRAFT_TASK_KIND,
  clearClaimDraftInput,
  clearClaimDraftResult,
  getClaimDraftResult,
  readClaimDraftInput,
  subscribeClaimDraftResult,
  writeClaimDraftInput,
} from "./claimDraftStore";
import { useApi } from "../../hooks/useApi";
import {
  buildClaimEntryGroups,
  claimCategoryForSection,
  claimSubjectForEntry,
  entryToClaimText,
  findClaimEntry,
} from "../../features/claims/entryOptions";
import { getWorkspace } from "../profile/library/api";
import { t } from "../../i18n";
import { CLAIM_CATEGORY_LABEL_KEYS } from "../../i18n/enum/claims";
import { useLocale } from "../../i18n/i18nContext";
import type { Claim, ClaimDraftPayload, ClaimPayload } from "../../types";
import { CLAIM_CATEGORIES } from "../../types";

/**
 * 一行草稿。可提交的内容单独放在 `payload` 里，而不是把 UI 状态（勾选、行号）混进
 * payload 再"提交时抠掉"——那样早晚会漏抠一个字段。
 */
interface Props {
  open: boolean;
  onClose: () => void;
  onSaved: (claims: Claim[]) => void;
}

export default function ClaimDraftModal({ open, onClose, onSaved }: Props) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后弹窗文案不重渲染。
  useLocale();
  const { message } = App.useApp();
  const [rawText, setRawText] = useState("");
  // i18n-ok: 分类兜底值是提交后端的协议值
  const [category, setCategory] = useState<ClaimDraftPayload["category"]>("项目经历");
  const [subject, setSubject] = useState("");
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  // 「生成过」与「生成出 0 条」是两种状态：只有前者为真时，0 条才值得显示空态；
  // 打开弹窗还没点生成时什么都不该显示。
  const [generated, setGenerated] = useState(false);
  const [busy, setBusy] = useState(false);
  /** 正在跑的任务登记键：用于"有人在看就不弹居中通知"以及取消。 */
  const [taskKey, setTaskKey] = useState<string | null>(null);
  /** 行状态的最新值：结果回调在 effect 里，读 state 会拿到闭包里的旧值。 */
  const rowsRef = useRef<DraftRow[]>([]);
  /**
   * 后台结果回来、而列表里已经有草稿时的**待定结果**。
   *
   * 以前这里开 `modal.confirm`：弹窗里再压一层居中弹窗（叠层守卫 P3 不允许）。现在改成
   * 列表上方的内联确认条——用户正在核对的那批草稿就在眼前，确认条紧挨着它，替换与否
   * 一目了然，也不必先关掉一层才能看见自己被换掉了什么。
   */
  const [pendingResult, setPendingResult] = useState<{
    rows: DraftRow[];
    notes: string[];
  } | null>(null);
  // 在 effect 里同步（渲染期写 ref 会被 `react-hooks/refs` 判错）：结果派发总发生在
  // 一次提交之后，读到的就是最新一轮的行。
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  // P3：从资料库选一条，把原文 / 主体 / 分类预填进来（纯前端，不改后端协议）。
  const workspace = useApi(() => getWorkspace(), [open], {
    enabled: open,
    // 与 `ClaimFormModal` 同款理由：编辑弹窗里的数据不许被"双击刷新"换掉。
    refreshOnRequest: false,
  });
  const entryGroups = buildClaimEntryGroups(workspace.data);
  const [entryId, setEntryId] = useState<string | undefined>(undefined);
  // 待确认的替换：用户改过内容后再选另一条资料，不能静默覆盖。
  const [pendingEntryId, setPendingEntryId] = useState<string | undefined>(undefined);
  // 上一次由"选资料"写入的三段值；用来区分"用户手改过"与"什么都没动"。
  const lastApplied = useRef<{ rawText: string; subject: string; category: string } | null>(null);

  const reset = () => {
    setRows([]);
    setNotes([]);
    setPendingResult(null);
    // 必须一起清掉：否则关掉再开会立刻说「没提取到事实」，把一次正常启动说成失败。
    setGenerated(false);
    setEntryId(undefined);
    setPendingEntryId(undefined);
    setTaskKey(null);
    lastApplied.current = null;
    // 已经保存成功，输入草稿没有留着的必要（下次打开应该是干净的）。
    clearClaimDraftInput();
  };

  /**
   * 把一批草稿落到列表上。直接回填与用户在内联确认条上选「替换」走的是同一条路，
   * 免得两条路各写一遍「0 条要提示」这类细节后渐渐长出差异。
   */
  const fillRows = useCallback(
    (nextRows: DraftRow[], nextNotes: string[]) => {
      setRows(nextRows);
      setNotes(nextNotes);
      setGenerated(true);
      if (nextRows.length === 0) message.info(t("claimDraftModal.toast.noDrafts"));
    },
    [message],
  );

  /**
   * 把任务结果落到界面。**已有草稿时先问再替换**：用户可能正在核对上一批，
   * 后台结果直接把列表换掉等于悄悄丢掉他改过的内容。
   */
  const applyTaskResult = useCallback(() => {
    const result = getClaimDraftResult();
    if (!result) return;
    const incoming: DraftRow[] = result.drafts.map((payload, index) => ({
      key: index,
      checked: true,
      payload,
    }));
    if (rowsRef.current.length === 0) {
      fillRows(incoming, result.notes);
    } else {
      // 只登记待定，不动列表：用户选「保留当前」时，他改过的内容一个字都不该被碰。
      setPendingResult({ rows: incoming, notes: result.notes });
    }
    setBusy(false);
    clearClaimDraftResult(result.taskId);
  }, [fillRows]);

  /** 内联确认条：选「替换为新草稿」。 */
  const acceptPendingResult = () => {
    const pending = pendingResult;
    setPendingResult(null);
    if (pending) fillRows(pending.rows, pending.notes);
  };

  /** 内联确认条：选「保留当前」，当前草稿原样不动。 */
  const keepCurrentDrafts = () => setPendingResult(null);

  // 订阅任务结果：任务在服务端跑，界面关掉也能跑完；重开时这里把结果接回来。
  useEffect(() => subscribeClaimDraftResult(applyTaskResult), [applyTaskResult]);

  // 任务在跑时声明"界面正开着"：完成提醒不再弹居中弹窗（结果已经画在眼前）。
  useEffect(() => {
    if (!taskKey) return undefined;
    return attachAiTaskUi(taskKey);
  }, [taskKey]);

  // 输入草稿：切页回来能接上刚才粘贴的原文与分类。
  //
  // 恢复是"与外部存储同步"，只在打开那一刻补一次空字段，不是从 props/state 派生的值；
  // 规则在这里会误报成级联渲染。落盘那条 effect 靠"三字段全空就不写"避开首帧空值
  // 覆盖草稿的坑（先恢复、后落盘，同一次提交里落盘看到的是空值 → 直接跳过）。
  /* eslint-disable react-hooks/set-state-in-effect -- 打开时与 sessionStorage 同步（只补空字段） */
  useEffect(() => {
    if (!open) return;
    const saved = readClaimDraftInput();
    if (!saved) return;
    setRawText((current) => current || saved.rawText);
    setSubject((current) => current || saved.subject);
    setCategory((current) => current || (saved.category as ClaimDraftPayload["category"]));
  }, [open]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!open) return;
    // 三个字段都空时不写：避免把"刚清空的表单"当成草稿存下来。
    if (!rawText && !subject) return;
    writeClaimDraftInput({ rawText, subject, category });
  }, [open, rawText, subject, category]);

  /** 把选中的资料写进表单（原文按板块字段拼好，主体 / 分类预填，用户仍可改）。 */
  const applyEntry = (pickedId: string) => {
    const found = findClaimEntry(workspace.data, pickedId);
    if (!found) return;
    const nextRawText = entryToClaimText(found.section, found.entry) || rawText;
    const nextSubject = claimSubjectForEntry(found.section, found.entry) || subject;
    const nextCategory = claimCategoryForSection(found.section.key);
    setRawText(nextRawText);
    setSubject(nextSubject);
    setCategory(nextCategory);
    setEntryId(pickedId);
    lastApplied.current = {
      rawText: nextRawText,
      subject: nextSubject,
      category: nextCategory,
    };
  };

  /** 用户是否在选资料之后又手动改过（没选过资料时，只要填过东西就算改过）。 */
  const hasManualEdits = () => {
    const applied = lastApplied.current;
    if (!applied) return Boolean(rawText.trim() || subject.trim());
    return (
      rawText !== applied.rawText || subject !== applied.subject || category !== applied.category
    );
  };

  const pickEntry = (pickedId: string | undefined) => {
    if (!pickedId) {
      setEntryId(undefined);
      return;
    }
    if (hasManualEdits()) {
      setPendingEntryId(pickedId);
      return;
    }
    applyEntry(pickedId);
  };

  const confirmReplace = () => {
    const pickedId = pendingEntryId;
    setPendingEntryId(undefined);
    if (pickedId) applyEntry(pickedId);
  };

  const generate = async () => {
    if (!rawText.trim()) {
      message.warning(t("claimDraftModal.toast.pasteFirst"));
      return;
    }
    setBusy(true);
    try {
      // 起的是**服务端任务**：离开这页也继续跑，回来时结果经 `claimDraftStore` 回填。
      const started = await startAiTask({
        kind: CLAIM_DRAFT_TASK_KIND,
        payload: { category, subject, raw_text: rawText },
        label: t("claimDraftModal.task.label"),
        // 失败 / 取消没有结果要交回，这里只收按钮的忙碌态。
        onFinished: (task) => {
          if (task.status !== "completed") setBusy(false);
        },
      });
      setTaskKey(started.key);
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : t("claimDraftModal.error.generateFailed"),
      );
      setBusy(false);
    }
  };

  /** 改可提交的内容。 */
  const update = (key: number, patch: Partial<ClaimPayload>) => {
    setRows((current) =>
      current.map((row) =>
        row.key === key ? { ...row, payload: { ...row.payload, ...patch } } : row,
      ),
    );
  };

  /** 改这一行的勾选状态（属于界面状态，不进 payload）。 */
  const toggle = (key: number, checked: boolean) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, checked } : row)));
  };

  const save = async () => {
    const picked = rows.filter((row) => row.checked);
    if (picked.length === 0) {
      message.warning(t("claimDraftModal.toast.pickAtLeastOne"));
      return;
    }
    setBusy(true);
    try {
      const saved: Claim[] = [];
      for (const row of picked) {
        saved.push(await createClaim(row.payload));
      }
      message.success(t("claimDraftModal.toast.saved", { count: saved.length }));
      onSaved(saved);
      reset();
      onClose();
    } catch (error) {
      // 中途失败时已保存的条目仍然有效，如实说清数量，不要假装整批成功或整批失败。
      message.error(error instanceof Error ? error.message : t("claimDraftModal.error.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t("claimDraftModal.title")}
      width={760}
      onCancel={() => {
        reset();
        onClose();
      }}
      // 草稿一多（每条三行输入框）就超出视口：限高让弹窗在内部滚动，底部按钮始终可见。
      styles={{
        body: { maxHeight: "var(--rf-modal-body-max-h)", overflowY: "auto", overflowX: "hidden" },
      }}
      footer={
        <Space>
          <Button
            onClick={() => {
              reset();
              onClose();
            }}
          >
            {t("common.action.cancel")}
          </Button>
          {/* 主操作随阶段切换：没草稿时是「生成草稿」，有草稿时才是「保存选中」。
              两者都放 footer，用户不用回正文里找下一步。 */}
          {rows.length > 0 ? (
            <Button type="primary" loading={busy} onClick={() => void save()}>
              {t("claimDraftModal.action.saveSelected", {
                count: rows.filter((row) => row.checked).length,
              })}
            </Button>
          ) : (
            <Button type="primary" loading={busy} onClick={() => void generate()}>
              {t("claimDraftModal.action.generate")}
            </Button>
          )}
        </Space>
      }
    >
      <Space orientation="vertical" size={12} style={{ width: "100%" }}>
        <Typography.Text type="secondary">{t("claimDraftModal.intro")}</Typography.Text>
        {/* P3：真的从资料库选一条，而不是让用户自己复制粘贴。选中的内容进 raw_text 后
            仍可编辑；再选另一条会覆盖原文/主体/类别，所以必须先确认。 */}
        <div className="claim-draft-field">
          <label className="claim-draft-label" htmlFor="claim-draft-entry">
            <Typography.Text type="secondary">
              {t("claimDraftModal.label.fromProfile")}
            </Typography.Text>
          </label>
          <Popconfirm
            open={pendingEntryId !== undefined}
            title={t("claimDraftModal.replaceEntry.confirm")}
            description={t("claimDraftModal.replaceEntry.note")}
            okText={t("claimDraftModal.replaceEntry.action")}
            cancelText={t("common.action.cancel")}
            onConfirm={confirmReplace}
            onCancel={() => setPendingEntryId(undefined)}
          >
            <Select
              id="claim-draft-entry"
              allowClear
              showSearch
              optionFilterProp="label"
              value={entryId}
              onChange={(value) => pickEntry(value as string | undefined)}
              options={entryGroups}
              placeholder={t("claimDraftModal.placeholder.fromProfile")}
              loading={workspace.loading}
              disabled={Boolean(workspace.error) || undefined}
              style={{ width: "100%" }}
              notFoundContent={
                !workspace.loading && entryGroups.length === 0
                  ? t("claimDraftModal.fromProfile.empty")
                  : undefined
              }
            />
          </Popconfirm>
          {workspace.error && (
            <Typography.Text type="danger">
              {t("claimDraftModal.fromProfile.loadFailed")}
            </Typography.Text>
          )}
        </div>
        {/* 标签各占一行：只有 placeholder 的话，一旦输入就再也看不出这一栏是什么。 */}
        <div className="claim-draft-input-row">
          <div className="claim-draft-field claim-draft-field--fixed">
            <label className="claim-draft-label" htmlFor="claim-draft-category">
              <Typography.Text type="secondary">
                {t("claimDraftModal.label.category")}
              </Typography.Text>
            </label>
            <Select
              id="claim-draft-category"
              value={category}
              onChange={setCategory}
              style={{ width: "100%" }}
              options={CLAIM_CATEGORIES.map((value) => ({
                value,
                label: t(CLAIM_CATEGORY_LABEL_KEYS[value]),
              }))}
            />
          </div>
          <div className="claim-draft-field claim-draft-field--grow">
            <label className="claim-draft-label" htmlFor="claim-draft-subject">
              <Typography.Text type="secondary">
                {t("claimDraftModal.label.subject")}
              </Typography.Text>
            </label>
            <Input
              id="claim-draft-subject"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              placeholder={t("claimDraftModal.placeholder.subjectExample")}
            />
          </div>
        </div>
        <Input.TextArea
          rows={6}
          value={rawText}
          onChange={(event) => setRawText(event.target.value)}
          placeholder={t("claimDraftModal.placeholder.rawText")}
        />
        {/* 重新生成会整体覆盖草稿（含用户已改的内容），所以降为次要文字按钮并先确认。 */}
        {rows.length > 0 && (
          <div className="claim-draft-regenerate">
            <Popconfirm
              title={t("claimDraftModal.regenerate.confirm")}
              onConfirm={() => void generate()}
            >
              <Button type="text" size="small" loading={busy}>
                {t("claimDraftModal.action.regenerate")}
              </Button>
            </Popconfirm>
          </div>
        )}

        {notes.map((note) => (
          <Typography.Text key={note} type="secondary">
            · {note}
          </Typography.Text>
        ))}

        {generated && rows.length === 0 && (
          <EmptyState inline description={t("claimDraftModal.empty.nothingExtracted")} />
        )}

        {/* P3：结果回来时列表里已有草稿 —— 在列表正上方就地选，不另开一层居中弹窗。
            「保留当前」只关掉这条提示，下面的草稿一个字都不动。 */}
        {pendingResult && (
          <InlineConfirmBar
            className="claim-draft-incoming"
            title={t("claimDraftModal.replace.title")}
            description={t("claimDraftModal.replace.body", { count: pendingResult.rows.length })}
            confirmLabel={t("claimDraftModal.replace.confirm")}
            keepLabel={t("common.action.keepCurrent")}
            onConfirm={acceptPendingResult}
            onKeep={keepCurrentDrafts}
          />
        )}

        {rows.length > 0 && (
          <ClaimDraftRows rows={rows} onToggle={toggle} onChange={update} />
        )}
      </Space>
    </Modal>
  );
}
