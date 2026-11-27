// SPDX-License-Identifier: Apache-2.0
/** 简历记录预览弹窗（历史记录用）：加载详情、调整版式、渲染 HTML 后展示。
 *
 * 预览主体已抽到 ``features/resume/preview/ResumeDetailPreview``（B3）：本弹窗只负责
 * 加载 detail/html、错误与骨架屏，以及把「换版式 / 自动一页 / 保存编辑」这些会改
 * 数据与重渲染的动作准备好，交给共享组件渲染。
 */
import { CloseOutlined } from "@ant-design/icons";
import { Alert, App, Button, Modal, Popconfirm, Space, Typography } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  fetchResumePreviewHtml,
  fetchResumeTemplates,
  getResume,
  renderResume,
} from "../../../api/resumes";
import type { ResumeDetail, ResumeLayout } from "../../../types";
import type { ResumeDocument } from "../../../types/resumeDocument";
import type { LayoutMeasure } from "../../../utils/resumeLayoutMeasure";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import {
  createResumeDocumentHost,
  DEFAULT_RESUME_LAYOUT,
  layoutFromDetail,
} from "../document/resumeDocumentHost";
import { revisionOf } from "../document/saveOutcome";
import type { ResumeDocumentPipeline } from "../document/types";
import { setActiveWritingResume } from "../writing/activeResume";
import { useResumeRelayout } from "../useResumeRelayout";
import ResumeDeliveryInfo from "../delivery/ResumeDeliveryInfo";
import ResumeDetailPreview from "../preview/ResumeDetailPreview";
import ResumeProfileUsage from "../document/ResumeProfileUsage";
import PageSkeleton from "../../../components/common/PageSkeleton";
import type { ResumePreviewHandle } from "../preview/ResumePreview";

interface Props {
  recordId: number | null;
  onClose: () => void;
  /** 打开就进制作台（「新建简历 → 前往简历制作台」）。见 `ResumeDetailPreview`。 */
  autoOpenWorkbench?: boolean;
}

export default function ResumeDetailModal({ recordId, onClose, autoOpenWorkbench = false }: Props) {
  useLocale();
  const { message } = App.useApp();
  const [detail, setDetail] = useState<ResumeDetail | null>(null);
  /**
   * 同一份文档的 ref 副本，**与 `setDetail` 同刻写入**。
   *
   * 版式重排的 `render` 是经 `useResumeRelayout` 的 `latestRef` 转发的，而 `latestRef`
   * 在 effect 里才更新。点击恰好落在"文档刚到、effect 还没跑"的那一帧时（React 把被动
   * effect 推迟到提交之后，测试里 `fireEvent` 又是同步的），闭包里的 `detail` 仍是上一帧的
   * `null`：重排直接 return，hook 却把它当成"渲染成功"，草稿页数前进了、纸面还是旧版式。
   * 读 ref 而不是读闭包，这条路就没有时序窗口——ref 在数据到达的同一个微任务里写好。
   */
  const detailRef = useRef<ResumeDetail | null>(null);
  const commitDetail = useCallback((next: ResumeDetail | null) => {
    detailRef.current = next;
    setDetail(next);
  }, []);
  // 兜底：宿主（`resumeDocumentHost`）会用 updater 形式改写 detail，那里拿不到算好的值，
  // 提交后补一次。同步路径（加载 / 服务端同步 / AI 修订）在上面直接写，不等这一拍。
  useEffect(() => {
    detailRef.current = detail;
  }, [detail]);
  const [html, setHtml] = useState("");
  const [error, setError] = useState("");
  const [htmlError, setHtmlError] = useState("");
  const [layout, setLayout] = useState<ResumeLayout>(DEFAULT_RESUME_LAYOUT);
  const [savedLayout, setSavedLayout] = useState<ResumeLayout>(DEFAULT_RESUME_LAYOUT);
  const [layoutStatus, setLayoutStatus] = useState<{
    pages: number;
    overflow: boolean;
  } | null>(null);
  const [pdfDirectAvailable, setPdfDirectAvailable] = useState(true);
  const [layoutSaving, setLayoutSaving] = useState(false);
  // 预览量到的实测高度：只有浏览器能量准，所以由预览上报、这里转交给诊断面板。
  const [measure, setMeasure] = useState<LayoutMeasure | null>(null);
  const previewRef = useRef<ResumePreviewHandle>(null);

  /**
   * 把"正在看哪份简历"登记给全局右键菜单（写作增强的四个动作都要 `resume_id`）。
   *
   * 登记在**详情弹窗**这一层而不是编辑器面板：制作台、手动调整、只看预览三种形态下
   * 用户都可能选中文字右键，而它们是同一个弹窗的三个子视图。关掉弹窗即注销，
   * 免得在岗位页右键时冒出一个属于上一份简历的写作增强。
   */

  /** 服务端已有新版本（表达资产插入等）：刷新 detail 并重渲染预览（不写库）。 */
  const handleDocumentSynced = useCallback(
    (synced: ResumeDetail) => {
      commitDetail({ ...synced, draft: false });
      void renderResume(synced.content, layout).then((rendered) => setHtml(rendered));
    },
    [commitDetail, layout],
  );

  /**
   * 服务端已落库的文档替换（表达资产插入 / 双语采纳 / 来源采纳）：
   * 只更新 detail.content + revision 并重渲染，不重复写库；转换提示已消费完，一并清掉。
   */
  const handleReplaceDocument = useCallback(
    (document: ResumeDocument, revision: number) => {
      setDetail((previous) =>
        previous
          ? { ...previous, content: document, revision, document_conversion: null, draft: false }
          : previous,
      );
      void renderResume(document, layout).then((rendered) => setHtml(rendered));
    },
    [layout],
  );

  const activeResumeId = detail?.id ?? null;
  useEffect(() => {
    setActiveWritingResume(activeResumeId);
    return () => setActiveWritingResume(null);
  }, [activeResumeId]);
  /**
   * 版式重排：尾随合并（`useResumeRelayout`，项 6 / D11）。
   *
   * 本地草稿只在**渲染成功之后**推进（`onRendered`），所以"读数已经前进、画面还是旧版式"
   * 这种不一致不可能出现——这正是本项要修掉的既有缺陷（C5 的第一种形态）。
   * 失败时**不重试**、只提示并清掉探针（D13：探针是"我看到的"，渲染失败就不能继续呈现它）。
   */
  const { relayouting, request: requestLayout } = useResumeRelayout({
    render: async (next) => {
      // 读 ref 而不是闭包里的 `detail`：见 `detailRef` 的说明。
      const current = detailRef.current;
      // 还没有文档：这一版**没有渲染**（不是"渲染成功"）。见下面 `onRendered` 的同一条守卫。
      if (!current) return;
      // 重排用的是**补过条目 id** 的那份正文（见文件头 W01 说明）：`format_config` 里的
      // `field_layout.entries.<id>` / `objects.<id>` 全靠条目 id 定位，后端读旧记录时不物化
      // id，直接送 `detail.content` 会让条目级排版在这一份 html 里退回分区默认——制作台右栏
      // 在版式提交后回落的正是这一份。已有合法 id 的条目原样保留，保存过的记录零变化。
      setHtml(await renderResume(current.content, next));
    },
    onRendered: (next) => {
      // 上面那次 `render` 在没有文档时直接返回，hook 无法区分"真的渲染了"和"什么都没做"，
      // 于是照样回调 `onRendered`。不挡这一下，草稿就会在没有任何重排的情况下前进：
      // 用户看到的是页数读数变了、纸面还是旧版式。
      //
      // 这不是纯理论窗口：`requestLayout` 经 hook 的 `latestRef` 转发，而 ref 在 effect
      // 里更新。点击恰好落在"文档刚提交、effect 还没跑"的那一帧时，闭包里的 `detail`
      // 仍是上一帧的 null（2026-11-16 CI 上 1/10 复现）。两处守卫读的是同一个闭包变量，
      // 所以判断必然一致。
      if (!detailRef.current) return;
      setLayout(next);
    },
    onError: (err) => {
      message.error(err instanceof Error ? err.message : t("resume.detail.relayoutFailed"));
      previewRef.current?.setLiveProbe("");
    },
  });
  const [suggestionsGenerated, setSuggestionsGenerated] = useState(false);
  const [suggestionsResetKey, setSuggestionsResetKey] = useState(0);
  const loadedRecordId = useRef<number | null>(null);
  const requestVersion = useRef(0);
  const saveRequestVersion = useRef(0);
  const layoutDirty = JSON.stringify(layout) !== JSON.stringify(savedLayout);
  /**
   * 关闭前的确认卡片（2026-10-24）：排版设置改了没保存时，关窗会把它一起丢掉。
   *
   * 内容那一半不在这里管——「手动调整」子弹窗有自己的守卫（`useResumeEditorPanel` 的
   * 脏值确认），两层各问一句会让用户连点两次才关得掉。
   *
   * 判断写在 `Popconfirm` 的 `onOpenChange` 里而不是按钮的 `onClick` 上：antd 会把
   * `Popconfirm` 自己的 onClick 与子元素的合并，两处各写一份就会"问完又立刻关掉"。
   */
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const handleCloseRequest = (next: boolean) => {
    if (!next) return setCloseConfirmOpen(false);
    if (layoutDirty) setCloseConfirmOpen(true);
    else onClose();
  };
  // 确认后先收起卡片再关：这张卡片住在弹窗里，留着 `open` 的话换一份简历再打开会直接
  // 亮着一张"要不要丢弃"的卡片。
  const confirmClose = () => {
    setCloseConfirmOpen(false);
    onClose();
  };

  // Compiler 规范：随 recordId 变化的重置用渲染期守卫式调整（含首次挂载）；
  // ref 失效递增与异步取数留在 effect。
  const [prevRecordId, setPrevRecordId] = useState<number | null | undefined>(recordId);
  if (prevRecordId !== recordId) {
    setPrevRecordId(recordId);
    setDetail(null);
    setHtml("");
    setError("");
    setHtmlError("");
    setLayoutStatus(null);
    // 换一份简历：上一份留下的"要不要丢弃排版"卡片不能跟过来。
    setCloseConfirmOpen(false);
  }

  const loadPreviewHtml = useCallback(async (id: number, version: number) => {
    setHtmlError("");
    try {
      const rendered = await fetchResumePreviewHtml(id, { includeOverflowPages: true });
      if (version === requestVersion.current) setHtml(rendered);
    } catch (cause) {
      if (version === requestVersion.current) {
        setHtmlError(cause instanceof Error ? cause.message : t("resume.detail.loadFailed"));
      }
    }
  }, []);

  useEffect(() => {
    const currentRequest = ++requestVersion.current;
    if (!recordId) return;
    // "上次加载的记录 id"跨渲染比较属于 ref 读写：按规则必须留在 effect 内。
    const isNewRecord = loadedRecordId.current !== recordId;
    loadedRecordId.current = recordId;
    if (isNewRecord) {
      setSuggestionsGenerated(false);
      setSuggestionsResetKey((value) => value + 1);
    }
    // includeOverflowPages：草稿预览要把**超出篇幅上限的页**也画出来（红框 + 不计入
    // 导出），所以这里要完整正文。两条请求独立，HTML 失败仍保留编辑入口。
    void loadPreviewHtml(recordId, currentRequest);
    void getResume(recordId)
      .then((data) => {
        if (currentRequest !== requestVersion.current) return;
        commitDetail(data);
        // 版式跟着记录走：上次用的是哪套，这次打开还是哪套（字段兜底只在 layoutFromDetail 一处）。
        const nextLayout = layoutFromDetail(data);
        setLayout(nextLayout);
        setSavedLayout(nextLayout);
      })
      .catch((err) => {
        if (currentRequest === requestVersion.current) {
          setError(err instanceof Error ? err.message : t("resume.detail.loadFailed"));
        }
      });
    return () => {
      if (currentRequest === requestVersion.current) requestVersion.current += 1;
    };
  }, [commitDetail, recordId, loadPreviewHtml]);

  // 只有第一次打开时才去问后端的模板目录（能不能直接生成 PDF）。
  useEffect(() => {
    void fetchResumeTemplates()
      .then((catalog) => setPdfDirectAvailable(catalog.pdf_direct_available))
      .catch(() => {
        // 取不到目录时仍允许导出，失败会由导出接口给出提示。
      });
  }, []);

  /** 旧建议 / 风险扫描结论在正文变化后过期：保存成功与"用最新的"都要重置。 */
  const resetSuggestionState = () => {
    setSuggestionsGenerated(false);
    setSuggestionsResetKey((value) => value + 1);
  };

  // 请求序号读写的**稳定闭包**：ref 本身不进渲染期执行的对象，规则要求只能经由
  // useCallback 暴露（真正的读写都发生在保存回调里）。
  const readRequestVersion = useCallback(() => requestVersion.current, []);
  const readSaveRequestVersion = useCallback(() => saveRequestVersion.current, []);
  const nextSaveRequestVersion = useCallback(() => {
    saveRequestVersion.current += 1;
    return saveRequestVersion.current;
  }, []);

  /**
   * 文档写入层（W02）：条件写、冲突终态、草稿发布、"用最新的 / 另存副本"全在那一份实现里
   * （`features/resume/document/resumeDocumentHost.ts`），本组件只负责接 UI。
   */
  // eslint-disable-next-line react-hooks/refs -- 交给宿主的是"读请求序号"的稳定闭包，只在保存回调里调用
  const hostDocument = createResumeDocumentHost({
    detail,
    layout,
    layoutDirty,
    layoutSaving,
    message,
    readRequestVersion,
    readSaveRequestVersion,
    nextSaveRequestVersion,
    setDetail,
    setHtml,
    setLayout,
    setSavedLayout,
    setLayoutSaving,
    resetSuggestions: resetSuggestionState,
    render: renderResume,
  });
  // 老入口别名：主预览底部「保存」与「手动调整」弹窗继续走无版本条件的写（行为逐字不变）。
  const saveEditedResume = hostDocument.saveEditedResume;
  const saveLayout = hostDocument.saveLayout;
  const publishDraft = hostDocument.publishDraft;
  /**
   * W02 条件写通道：制作台整体保存消费它。`revision` 取**当前 detail** 的版本——保存成功后
   * 宿主 `setDetail` 会带来新值，下一轮保存自然用新版本。
   */
  const documentPipeline: ResumeDocumentPipeline | undefined = detail
    ? {
        revision: revisionOf(detail),
        saveLayout: hostDocument.commitLayout,
        saveContent: hostDocument.saveEditedResumeConditional,
        publishDraft: hostDocument.publishDraftConditional,
        fetchLatest: () => getResume(detail.id),
        adoptLatest: hostDocument.adoptLatest,
        saveAsCopy: hostDocument.saveAsCopy,
      }
    : undefined;

  /**
   * AI 修订（AI 修改 / 采纳建议）成功后的刷新：修订接口已在服务端落库，这里只需
   * 按新内容重渲染预览。旧建议基于修订前的正文，一并重置。
   *
   * 两步分开 catch（#21）：先把已落库的结果提交到本地状态，预览刷新是独立第二步；
   * 刷新失败只提示"预览没更新"，不能把已经保存成功的修订说成整体失败。
   */
  const applyRevisedDetail = async (updated: ResumeDetail) => {
    const requestAtStart = requestVersion.current;
    commitDetail(updated);
    setSuggestionsGenerated(false);
    setSuggestionsResetKey((value) => value + 1);
    try {
      const rendered = await renderResume(updated.content, layout);
      if (requestAtStart !== requestVersion.current) return;
      setHtml(rendered);
    } catch {
      if (requestAtStart !== requestVersion.current) return;
      message.warning(t("resume.detail.revisionPreviewRefreshFailed"));
    }
  };

  const cancelLayout = () => {
    if (!detail || !layoutDirty || relayouting || layoutSaving) return;
    // 走同一条重排通道：草稿在渲染成功后才回到 `savedLayout`（一个宿主只有一套口径）。
    requestLayout(savedLayout);
  };

  return (
    <Modal
      title={
        // 标题行右侧自绘 ×（`closable={false}`）：卡片长在用户刚点的地方，不用把视线
        // 拉到底部去找确认。
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span>{detail?.title ?? t("resume.detail.titleFallback")}</span>
          <Popconfirm
            open={closeConfirmOpen}
            onOpenChange={handleCloseRequest}
            title={t("workbench.close.title")}
            description={t("resume.preview.close.body")}
            okText={t("workbench.close.confirm")}
            cancelText={t("common.action.keep-editing")}
            okButtonProps={{ danger: true }}
            onConfirm={confirmClose}
            placement="bottomRight"
          >
            <Button
              type="text"
              size="small"
              icon={<CloseOutlined />}
              aria-label={t("common.action.close")}
              style={{ marginLeft: "auto" }}
            />
          </Popconfirm>
        </div>
      }
      open={!!recordId}
      onCancel={() => handleCloseRequest(true)}
      // × 由标题行自绘（见上），弹窗自带的那个会和它并排出现两颗。
      closable={false}
      width="min(960px, 96vw)"
      footer={null}
      // 弹窗自身滚动：预览区高度已经与上方内容解耦（见 ResumePreview 的固定预算），
      // 内容再长也只是让这里滚动，不去压缩预览。
      // 正文右缘原本紧贴滚动条（body 自己就是滚动容器，左右内边距为 0）：滚动条一出现
      // 内容就被顶到它边上。右侧留 12px 让两者分开；再用等量的负外边距把这 12px
      // 从弹窗内边距里"借"回来，内容宽度因此一点不变——滚动条整条往弹窗边缘挪
      // 12px，左右看起来也仍然平衡。
      styles={{
        body: {
          maxHeight: "var(--rf-modal-body-max-h)",
          overflowY: "auto",
          overflowX: "hidden",
          paddingRight: 12,
          marginRight: -12,
        },
      }}
      destroyOnHidden
    >
      {error ? (
        <Alert type="error" showIcon title={error} />
      ) : !detail ? (
        <PageSkeleton rows={8} card={false} />
      ) : (
        <>
          {htmlError ? (
            <Alert
              type="error"
              showIcon
              title={htmlError}
              action={
                <Button onClick={() => void loadPreviewHtml(detail.id, requestVersion.current)}>
                  {t("common.retry")}
                </Button>
              }
            />
          ) : null}
          <ResumeDetailPreview
            detail={detail}
            html={html}
            layout={layout}
            autoOpenWorkbench={autoOpenWorkbench}
            layoutStatus={layoutStatus}
            measure={measure}
            pdfDirectAvailable={pdfDirectAvailable}
            relayouting={relayouting}
            previewRef={previewRef}
            // 关联上下文（RF-11）+ 本次使用（R-33）+ 版本血缘 / 投递记录（RF-17）全部并进
            // 顶部**同一行元信息**（2026-11 问题 8）：原来这三块各占一段，把纸面推到首屏之外。
            // 只换形态，三块内容与它们各自的取数逻辑都没动。
            metaExtra={
              <div className="resume-detail-meta-extra">
                {detail.job_id ? (
                  <Space size={8}>
                    <Link to={`/jobs?job_id=${detail.job_id}`}>{t("resume.detail.link.job")}</Link>
                    <Typography.Text type="secondary">·</Typography.Text>
                    <Link to={`/tracker?job_id=${detail.job_id}`}>
                      {t("resume.detail.link.progress")}
                    </Link>
                    <Typography.Text type="secondary">·</Typography.Text>
                    <Link to={`/interview?job_id=${detail.job_id}`}>
                      {t("resume.detail.link.interview")}
                    </Link>
                  </Space>
                ) : null}
                {/* 本次使用（R-33）：保存/生成时的组与参与大字段；资料/定义变了提示需重新生成。
                  纯只读，读取失败时整块隐藏（不阻断下面的正文预览）。 */}
                <ResumeProfileUsage recordId={detail.id} />
                {/* 版本信息位（RF-17）：血缘 + 投递记录，弹窗打开时按需拉取一次。 */}
                <ResumeDeliveryInfo
                  recordId={detail.id}
                  parentRevisionId={detail.parent_revision_id ?? null}
                />
              </div>
            }
            onLayoutStatus={setLayoutStatus}
            onMeasure={setMeasure}
            onApplyLayout={(next) => requestLayout(next)}
            // 制作台顶部「保存修改」要落库版式：把这条已有的 PATCH 链路直接交给它。
            // 底部那颗「保存」按钮仍在（定位不同：它只存版式，不动内容），两者共用本函数
            // 内部的 `layoutDirty / layoutSaving` 守卫，谁先点都不会发两次请求。
            onCommitLayout={saveLayout}
            // W02 条件写 + 409 冲突三选一：见 `documentPipeline`。
            documentPipeline={documentPipeline}
            onDocumentSynced={handleDocumentSynced}
            onReplaceDocument={handleReplaceDocument}
            // 草稿且什么都没脏时点「保存到简历中心」：见 `publishDraft`。
            onPublishDraft={publishDraft}
            // 版式 PATCH 在飞时制作台顶部的「保存修改」必须禁用：这条链路此刻返回 `false`
            // （同一时刻不许发两次 PATCH），若按钮还能点，用户会看到"点了、按钮还在、没有提示"，
            // 而内容其实一次都没存。
            layoutSaving={layoutSaving}
            onApplyFittedFormat={(formatConfig) =>
              // 「自动一页」也只写入当前草稿：同一条重排通道，不另开一份"正在重排"口径。
              requestLayout({ ...layout, format_config: formatConfig })
            }
            extraActions={
              layoutDirty ? (
                <Space size={8}>
                  <Button onClick={cancelLayout} disabled={relayouting || layoutSaving}>
                    {t("common.action.cancel")}
                  </Button>
                  <Button
                    type="primary"
                    loading={layoutSaving}
                    disabled={relayouting}
                    onClick={() => void saveLayout()}
                  >
                    {t("common.action.save")}
                  </Button>
                </Space>
              ) : null
            }
            onSaveEditedResume={saveEditedResume}
            onResumeRevised={(updated) => applyRevisedDetail(updated)}
            suggestionsGenerated={suggestionsGenerated}
            suggestionsResetKey={suggestionsResetKey}
            onSuggestionsGenerated={() => setSuggestionsGenerated(true)}
          />
        </>
      )}
    </Modal>
  );
}
