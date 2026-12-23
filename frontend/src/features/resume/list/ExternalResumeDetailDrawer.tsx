// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历详情弹层（R9-4 / R9-6 / R9-7 / R11 / R12 / R22）：原件、提取文本、文本检查、
 * 编辑、历史版本。
 *
 * ## 为什么是居中 Modal 而不是全宽 Drawer
 *
 * Drawer 从右侧拉满，宽 1080 的页面挤在左边、右边留一大片空白，看起来像"没画完"。
 * 改成 1080 × 86vh 的居中卡片后，页面在灰画布居中，标题下面一行说明取代了原来悬在
 * 右侧的提示（R9-4）。
 *
 * ## 「原件」页签为什么不再是 iframe
 *
 * iframe 里跑的是浏览器自带的 PDF 阅读器，画布与工具栏跟随浏览器/系统主题，CSS 进不去
 * ——暗色下它就是界面里的一块亮岛（R12）。现在换成 `pdf.js` 画到 canvas 上，配色、工具栏、
 * 打印都在自己手里（`ExternalOriginalPreview`），DOCX / TXT / MD 走 `ExternalDocumentPreview`。
 *
 * ## 契约（与 CONTRACT.md 第 1 节一致）
 *
 * `resumeId` / `open` / `onClose` / `onChanged` / `refreshKey`。`onChanged` 在**编辑 /
 * 恢复**成功后调用（无参数、幂等，列表侧只做 `reload()`），本组件不负责接线。
 *
 * 检查结果**没有总分**：只按条目渲染每类结论（占位符 / 量化 / 联系方式 / 长度 /
 * 弱表述 / 关键词），每条带行号与原文片段；未提取到文字时只给一条说明，绝不显示
 * "检查通过"。
 */
import { Alert, Modal, Space, Tabs, Tag, Typography } from "antd";
import { useCallback, useEffect, useState } from "react";
import { getExternalResume } from "../../../api/externalResumes";
import type { ExternalResumeDetail } from "../../../api/externalResumes";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { ExternalResumeDetailActions } from "../../external-resume/ExternalResumeDetailActions";
import { fileKindBadge, fileKindOf } from "../../../utils/fileKind";
import ExternalResumeQualityPanel from "../external/ExternalResumeQualityPanel";
import { ExternalResumeEditTab } from "../external/ExternalResumeEditTab";
import { ExternalResumeRecognizeEmptyState } from "../external/ExternalResumeRecognizeEmptyState";
import { ExternalResumeTextView } from "../external/ExternalResumeTextView";
import { ExternalResumeRevisionTextView } from "../external/ExternalResumeRevisionTextView";
import { ExternalResumeSuggestionsTab } from "../external/ExternalResumeSuggestionsTab";
import { ExternalOriginalPreview } from "../external/ExternalOriginalPreview";
import { ExternalResumeRevisions } from "../external/ExternalResumeRevisions";
import { ExternalRevisionNotice } from "../external/ExternalRevisionNotice";
import { ExternalVersionBar } from "../external/ExternalVersionBar";
import type { VersionPick } from "../external/revisionLabels";
import { useExternalResumeExperimentalFlags } from "../../experimental/experimentalFeatures";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import ExternalBetaTabLabel from "./ExternalBetaTabLabel";
import "../external/externalPreview.css";

export type ExternalResumeDetailTab =
  "original" | "text" | "check" | "suggestions" | "edit" | "revisions";

/*
 * 「文本检查」的呈现（六类结论、标签、占比文案）已搬到
 * `features/resume/external/ExternalResumeCheckList.tsx`：这里只留弹层骨架（Modal、
 * 五个页签、记录缓存、历史版本视图），再往下塞一百多行"占比怎么算"就过 500 行预算了。
 */

export interface ExternalResumeDetailDrawerProps {
  resumeId: number | null;
  /**
   * 是否显示。**不传时按 `resumeId !== null` 推断**——两个既有调用点
   * （简历中心列表、岗位图谱预览）都只传 `resumeId`，这样它们不用改也不会失效。
   */
  open?: boolean;
  onClose: () => void;
  /** 编辑 / 恢复 成功后调用；无参数、可重复调用（列表侧只做 `reload()`）。 */
  onChanged?: () => void;
  /** 外部变更信号（如 `record.file_id`）：进历史版本列表的依赖，用于编辑后立刻刷新。 */
  refreshKey?: string | number;
  /** 打开就落在哪个页签（列表「点文件名进文本页」这类深链用）。 */
  initialTab?: ExternalResumeDetailTab;
  /**
   * 打开就**看某一版历史版本**（T12）。
   *
   * 给了它，「原件」页签画的是那一版的文件、「文本」页签读的是那一版的正文，并在弹层
   * 顶部出一条"正在看历史版本"的提示——三条一起切，用户才不会把旧内容当成现在的。
   * 不给就是当前版本（既有调用点一个也不用改）。
   */
  revisionId?: number;
  /** #21：动作条的目标岗位弹层自动展开一次（行菜单「设置目标岗位」深链）。 */
  focusJob?: boolean;
  /** Q9：动作条的备注弹窗自动打开一次（行菜单「修改备注」深链）。 */
  focusNote?: boolean;
  /** 目标岗位弹层自动展开完成后的一次性回调。 */
  onAutoOpened?: () => void;
}

export function ExternalResumeDetailDrawer({
  resumeId,
  open: openProp,
  initialTab = "original",
  onClose,
  onChanged,
  refreshKey,
  revisionId,
  focusJob = false,
  focusNote = false,
  onAutoOpened,
}: ExternalResumeDetailDrawerProps) {
  useLocale();
  /**
   * 详情与检查结果都按**记录 id 缓存**（`{id, ...}`），渲染时只认"和当前 resumeId 匹配"
   * 的那份。这样切换/关闭时不需要在 effect 里同步清状态（那会触发 cascading render 的
   * lint 警告，也会让下一次打开先闪一眼上一份简历）。
   */
  const [detail, setDetail] = useState<{
    id: number;
    record: ExternalResumeDetail | null;
    error: string;
  } | null>(null);
  const [tabState, setTabState] = useState<{
    id: number;
    tab: ExternalResumeDetailTab;
  } | null>(null);
  /**
   * 建议页签点「去修改」带来的原文片段（#22）：随记录 id 缓存，换简历天然失效。
   * 切到编辑页签后由 `ExternalResumeEditTab` 匹配定位；匹配不到不瞎选中。
   */
  const [locateState, setLocateState] = useState<{ id: number; fragment: string } | null>(null);
  /**
   * #9：建议页空态点「选择目标岗位」= 请求动作条打开**同一个** Popover。存的是一次
   * **请求**而非持久开关：`onAutoOpened` 回传后立刻落回 false，"关掉再点"才是新的上升沿。
   */
  const [requestedJobFocus, setRequestedJobFocus] = useState(false);
  const jobFocus = focusJob || requestedJobFocus;
  const handleAutoOpened = useCallback(() => {
    setRequestedJobFocus(false);
    onAutoOpened?.();
  }, [onAutoOpened]);
  /** 弹层开在动作条上、按钮在页签内容里：先把动作条滚进视野，否则弹出来在屏幕外。 */
  const requestJobFocus = useCallback(() => {
    setRequestedJobFocus(true);
    requestAnimationFrame(() =>
      document
        .querySelector(".rf-ext-actions")
        ?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }),
    );
  }, []);
  /**
   * 当前是否在"看某一版历史版本"（T12）。
   *
   * 与 `detail` / `tabState` 同一套缓存口径：带上 `resumeId`，换一份简历时天然失效，
   * 不需要在 effect 里清状态（那会多一轮渲染，也会先闪一眼上一份的版本）。
   * `at` 是那一版的时刻，用于提示条；深链只给了 id 时为空串，提示条就不写时间。
   */
  const [viewState, setViewState] = useState<{
    id: number;
    revisionId: number;
    at: string;
    /** 那一版的来源协议值（#15：提示条与版本条共用一套标签）；深链取不到时为 ""。 */
    source: string;
    /** Q5：那一版文件的上传原件名（导出弹窗预览「原件名」）；深链取不到时为空串。 */
    originalName: string;
  } | null>(
    revisionId === undefined || resumeId === null
      ? null
      : { id: resumeId, revisionId, at: "", source: "", originalName: "" },
  );
  const open = openProp ?? resumeId !== null;
  const record = detail !== null && detail.id === resumeId ? detail.record : null;
  const detailError = detail !== null && detail.id === resumeId ? detail.error : "";
  const tab = tabState !== null && tabState.id === resumeId ? tabState.tab : initialTab;
  const viewing = viewState !== null && viewState.id === resumeId ? viewState : null;
  const locateFragment =
    locateState !== null && locateState.id === resumeId ? locateState.fragment : null;

  /**
   * Q4-C：实验开关（默认关）。关闭只隐藏入口与跳转按钮，不删除任何历史版本数据；
   * 重新开启后版本列表仍完整。
   */
  const { editEnabled, revisionsEnabled } = useExternalResumeExperimentalFlags();

  /** 当前页签被开关关掉时回退「原件」，避免 Tabs 渲染一个已被过滤掉的页签。 */
  const effectiveTab: ExternalResumeDetailTab =
    (tab === "edit" && !editEnabled) || (tab === "revisions" && !revisionsEnabled)
      ? "original"
      : tab;

  /**
   * 编辑 / 恢复之后换掉本弹层里的记录，并把文本检查的缓存作废。
   *
   * 换 `record` 的目的是让「原件」页签的地址跟着 `file_id` 变（否则改完还在看旧 PDF），
   * 也让成功条上的两个入口点进去就是新内容。作废检查结果是因为正文已经变了：不清的话
   * 切回「文本检查」会读到上一次的结论，而"检查通过了"这件事在新正文上可能并不成立。
   */
  const applyRecord = useCallback(
    (next: ExternalResumeDetail, keepView = false) => {
      setDetail((previous) =>
        previous !== null && previous.id === next.id ? { ...previous, record: next } : previous,
      );
      // 恢复 / 编辑都会产生**新版本**：提示条上那句"当前版本没有改变"已经不成立，收起来。
      // 收藏 / 备注 / 重命名（T28）不改版本，所以保持"正在看的那一版"不被踢掉。
      if (!keepView) setViewState(null);
      onChanged?.();
    },
    [onChanged],
  );

  /**
   * 历史版本行点「预览」与版本条点「查看最初上传的版本」共用这一条（#15）。
   *
   * 参数只要 `VersionPick`（id / 时刻 / 来源），历史版本那边照旧传完整行——它是
   * `ExternalResumeRevision` 的子集，两处不必各写一份 setViewState。
   */
  const showRevision = useCallback(
    (revision: VersionPick) => {
      if (resumeId === null) return;
      setViewState({
        id: resumeId,
        revisionId: revision.id,
        at: revision.created_at,
        source: revision.source,
        originalName: revision.original_name ?? "",
      });
    },
    [resumeId],
  );

  /**
   * 质量检测（文本检查 / 风险扫描 / ATS）整体搬进 `ExternalResumeQualityPanel`（Q3）：
   * 它自持「按 file_id 缓存的文本检查 + 风险 store + ATS 按需检测」三套状态。本弹层只负责
   * 把当前记录与"是否在看历史版本"传下去——正文一变，面板按 `file_id` 自己重取。
   */

  // 打开/切换记录：取详情（旧记录的数据靠渲染层的 id 匹配自然失效，不用先清空）。
  useEffect(() => {
    if (resumeId === null) return;
    let cancelled = false;
    void getExternalResume(resumeId)
      .then((next) => {
        if (cancelled) return;
        setDetail({ id: resumeId, record: next, error: "" });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setDetail({
          id: resumeId,
          record: null,
          error: error instanceof Error ? error.message : t("resumesPage.external.loadFailed"),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [resumeId]);

  /** 成功条 / 深链用的页签切换；被实验开关关掉的页签直接忽略（入口已隐藏，兜底防深链）。 */
  const goto = useCallback(
    (next: ExternalResumeDetailTab) => {
      if (resumeId === null) return;
      if (next === "edit" && !editEnabled) return;
      if (next === "revisions" && !revisionsEnabled) return;
      setTabState({ id: resumeId, tab: next });
    },
    [resumeId, editEnabled, revisionsEnabled],
  );

  /** 建议页签「去修改」：记下待定位片段并切到编辑页签；编辑开关关闭时不跳转。 */
  const gotoEditWithFragment = useCallback(
    (fragment: string) => {
      if (resumeId === null || !editEnabled) return;
      setLocateState({ id: resumeId, fragment });
      setTabState({ id: resumeId, tab: "edit" });
    },
    [resumeId, editEnabled],
  );

  const textView = () => {
    if (!record) return null;
    // 在看历史版本时，正文来自那一版自己的文件（历史表不存正文，按需提取）。
    if (viewing !== null) {
      return (
        <ExternalResumeTextView
          record={record}
          revisionId={viewing.revisionId}
          fallback={
            <ExternalResumeRevisionTextView resumeId={record.id} revisionId={viewing.revisionId} />
          }
        />
      );
    }
    if (!record.has_text) {
      return <ExternalResumeRecognizeEmptyState record={record} onRecordChange={applyRecord} />;
    }
    return (
      <Space orientation="vertical" size={12} style={{ width: "100%" }}>
        {record.current_source === "recognize" ? (
          <Alert
            type="warning"
            showIcon
            title={t("externalEdit.recognize.caution")}
            data-testid="external-recognize-caution"
          />
        ) : null}
        <ExternalResumeTextView record={record} />
      </Space>
    );
  };

  const badge = record === null ? null : fileKindBadge(fileKindOf(record.mime, record.name));

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      centered
      // 关闭后把"页签 / 正在看哪一版"清掉：这两个状态属于**这一次打开**，不属于这份简历。
      // 不清的话，下次从「查看文本」重开同一份会落在上次停的历史版本页，提示条也还挂着。
      // `detail` 缓存**保留**（重开先见旧内容比先闪 loading 好，id / file_id 会立即校正）。
      afterOpenChange={(visible) => {
        if (visible) return;
        setTabState(null);
        setViewState(null);
        setLocateState(null);
        setRequestedJobFocus(false);
      }}
      // 1080 × 86vh：页面居中、右侧不再留空白列（R9-4）。
      width={1080}
      className="rf-ext-detail-modal"
      style={{ maxWidth: "96vw", maxHeight: "94vh" }}
      styles={{
        body: {
          height: "86vh",
          minHeight: 0,
          padding: 0,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        },
      }}
      title={
        <div className="rf-ext-modal-head">
          <Space size={8} wrap>
            <Typography.Text strong>{t("resumesPage.external.detailTitle")}</Typography.Text>
            {record ? <Typography.Text>{record.name}</Typography.Text> : null}
            {badge ? <Tag>{badge}</Tag> : null}
          </Space>
          {/* 原来悬在右侧的提示改成标题下一行（R9-4）。 */}
          <Typography.Text type="secondary" className="rf-ext-modal-hint">
            {t("externalEdit.detail.hint")}
          </Typography.Text>
        </div>
      }
    >
      {detailError ? (
        <ErrorState description={detailError} />
      ) : record === null ? (
        <LoadingBlock />
      ) : (
        <>
          {viewing === null ? null : (
            // 三条一起切（原件 / 文本 / 这条提示）才算"在看那一版"：只切预览不切正文时，
            // 用户会在「文本」页签里读到当前版本的字，以为那一版就是这个内容。
            <ExternalRevisionNotice viewing={viewing} onBack={() => setViewState(null)} />
          )}
          {/* P0 四项（T28）：收藏 / 备注 / 重命名 / 导出原件。挂在页签上方，切页签不丢；
            `revisionId` 传当前在看的那一版，所以"看哪一版就导出哪一版"。 */}
          <ExternalResumeDetailActions
            record={record}
            onRecordChange={(next) => applyRecord(next, true)}
            revisionId={viewing?.revisionId}
            originalName={viewing?.originalName || record.original_name}
            focusJob={jobFocus}
            focusNote={focusNote}
            onAutoOpened={handleAutoOpened}
          />
          <Tabs
            activeKey={effectiveTab}
            // 占满弹层 body 的剩余高度；`minHeight: 0` 是 flex 子项能收缩、内部才能滚动的关键。
            style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}
            styles={{
              body: { height: "100%", minHeight: 0 },
              content: { height: "100%", overflow: "auto" },
            }}
            onChange={(key) => goto(key as ExternalResumeDetailTab)}
            items={[
              {
                key: "original",
                label: t("resumesPage.external.tabOriginal"),
                // 原件页自己铺满（工具栏 + 灰画布），不加内边距。
                // 在看历史版本时画那一版的文件（后端 `GET /file?revision_id=` 早就支持）。
                children: (
                  <div className="rf-ext-original-tab">
                    {/* #15：先回答"这一页是哪一版"。看历史版本时不显示——提示条已经在说
                      这件事了，两条并排会让人以为"当前版本"指的是正在看的那一版。 */}
                    {viewing === null ? (
                      <ExternalVersionBar
                        record={record}
                        onViewRevision={showRevision}
                        showRevisionEntry={revisionsEnabled}
                      />
                    ) : null}
                    <ExternalOriginalPreview record={record} revisionId={viewing?.revisionId} />
                  </div>
                ),
              },
              {
                key: "text",
                label: t("resumesPage.external.tabText"),
                children: <div style={{ padding: "12px 16px" }}>{textView()}</div>,
              },
              {
                key: "check",
                label: t("resumesPage.external.tabCheck"),
                // Q3：质量检测（文本检查 / 风险扫描 / ATS）整体由面板持有自己的状态。
                children: (
                  <div style={{ padding: "12px 16px" }}>
                    <ExternalResumeQualityPanel
                      record={record}
                      revisionId={viewing?.revisionId ?? null}
                    />
                  </div>
                ),
              },
              {
                key: "suggestions",
                label: t("externalEdit.tab.suggestions"),
                // 建议只在有正文、且不在看历史版本时有意义；空态由后端 422 / 空数组兜底，
                // 这里仍按需挂载，切到这一页才付模型调用成本。
                children: (
                  // 建议页签空态/说明卡从顶部 12px 起排，与其它页签一致；包裹类只负责内边距。
                  <div className="rf-ext-suggestions-tab-wrap">
                    <ExternalResumeSuggestionsTab
                      record={record}
                      onLocate={gotoEditWithFragment}
                      active={tab === "suggestions"}
                      editAvailable={editEnabled}
                      onRequestLinkJob={requestJobFocus}
                    />
                  </div>
                ),
              },
              // Q4-C：编辑 / 历史版本是实验性入口，开关关闭时不进页签列表；数据与接口照常保留。
              ...(editEnabled
                ? [
                    {
                      key: "edit",
                      label: <ExternalBetaTabLabel label={t("externalEdit.tab.edit")} />,
                      // 页签内容按需挂载：`blocks` 要读整份文件并解析，切到这一页才值得付这个成本。
                      children: (
                        <Space orientation="vertical" size={12} style={{ width: "100%" }}>
                          <Alert type="warning" showIcon title={t("externalEdit.beta.editAlert")} />
                          <ExternalResumeEditTab
                            resumeId={record.id}
                            record={record}
                            onRecordChange={applyRecord}
                            onGotoTab={goto}
                            locateFragment={locateFragment ?? undefined}
                            viewingRevision={viewing?.revisionId}
                            revisionsEnabled={revisionsEnabled}
                          />
                        </Space>
                      ),
                    },
                  ]
                : []),
              ...(revisionsEnabled
                ? [
                    {
                      key: "revisions",
                      label: <ExternalBetaTabLabel label={t("externalEdit.tab.revisions")} />,
                      children: (
                        <div style={{ padding: "12px 16px" }}>
                          <Space orientation="vertical" size={12} style={{ width: "100%" }}>
                            <Alert
                              type="warning"
                              showIcon
                              title={t("externalEdit.beta.revisionsAlert")}
                            />
                            <ExternalResumeRevisions
                              resumeId={record.id}
                              record={record}
                              refreshKey={refreshKey ?? record.file_id}
                              onRestored={applyRecord}
                              onViewVersion={showRevision}
                            />
                          </Space>
                        </div>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </>
      )}
    </Modal>
  );
}

export default ExternalResumeDetailDrawer;
