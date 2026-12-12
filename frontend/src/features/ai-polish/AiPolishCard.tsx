// SPDX-License-Identifier: Apache-2.0
/**
 * AI 润色的浮层卡片：显示选中的文字 → 拿要求 → 显示改写结果 → 由用户决定是否替换。
 *
 * 刻意不用 antd 的 Modal：它会把焦点搬进弹窗、把页面变暗，而这里要的是"贴着选区
 * 的一张小卡片"，且用户随时可能还要看一眼原文。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { Input, Typography } from "antd";
import { getLLMConfig } from "../../api/settings";
import { attachAiTaskUi, cancelAiTaskEntry, startAiTask } from "../../utils/aiTaskEntry";
import AiPolishActions from "./AiPolishActions";
import AiPolishAlerts from "./AiPolishAlerts";
import { replaceSelection } from "./replaceSelection";
import type { SelectionTarget } from "./selectionTarget";
import {
  AI_POLISH_TASK_KIND,
  beginAiPolishRequest,
  clearAiPolishDraft,
  clearAiPolishResult,
  getAiPolishResult,
  readAiPolishDraft,
  subscribeAiPolishResult,
  writeAiPolishDraft,
} from "./aiPolishStore";
import type { AiPolishMode, AiPolishRequest, AiPolishTaskResult } from "./aiPolishStore";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

/** 与后端 `MAX_SELECTION_TEXT_CHARS` 同一口径：超过就不发请求，先说清楚为什么。 */
export const MAX_SELECTION_CHARS = 4000;
/** 与后端 `MAX_SELECTION_INSTRUCTION_CHARS` 同一口径。 */
export const MAX_INSTRUCTION_CHARS = 500;
/**
 * 「待改写内容超过上限」那条提示的 id。
 *
 * 超长时「继续改写」不可用、输入框也会被禁用——读屏用户听到的只有"不可用"，听不到
 * 原因。所以提示挂 `role="status"`（出现即播报），输入框用 `aria-describedby` 指向它；
 * 提示不渲染时输入框不挂这个属性（指向不存在的 id 比不挂更糟）。
 */
const FOLLOWUP_TOO_LONG_ID = "rf-ai-polish-followup-too-long";

export interface AiPolishCardProps {
  target: SelectionTarget;
  /** 卡片左上角（相对视口），由浮层按选区算出并已夹进可视区。 */
  left: number;
  top: number;
  onClose: () => void;
  /** 替换成功后由浮层收尾（关卡片、清选区）。 */
  onReplaced: () => void;
}

export default function AiPolishCard({
  target,
  left,
  top,
  onClose,
  onReplaced,
}: AiPolishCardProps) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后这张卡片不重渲染。
  useLocale();
  const [instruction, setInstruction] = useState("");
  const [phase, setPhase] = useState<"compose" | "result">("compose");
  const [rewritten, setRewritten] = useState("");
  /**
   * 在飞的那一次改写：`null` = 空闲。
   *
   * 记下"是哪个动作发的"，是为了让 spinner 只出现在用户点的那颗按钮上——结果态里
   * 「继续改写」与「重新改写」共用同一个在飞槽位（同一时刻只允许一条），两颗按钮
   * 一起转圈会让人以为点了两次。
   */
  const [pending, setPending] = useState<"compose" | "followUp" | null>(null);
  const busy = pending !== null;
  /** 结果态里的「继续改写要求」：只对上一步的结果生效，成功即清空。 */
  const [followUp, setFollowUp] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [modelMissing, setModelMissing] = useState(false);
  /** 在跑的服务端任务登记键：页头任务条与"停止"都用它。 */
  const [taskKey, setTaskKey] = useState<string | null>(null);
  /**
   * 这次在飞的是什么输入（源文本 + 是"原文"还是"上一版结果"）。
   *
   * 结果只带 `{result}`，没有"属于哪条选区"的字段。别的卡片（同一页的另一处选区）
   * 发起的改写不该被填进这一条，所以按**发起时同步记下的输入**认领——不能按任务 id：
   * `startAiTask` 要 await，等它返回才登记 id 时，一次极快的结果可能已经派发过了。
   */
  const pendingSourceRef = useRef<AiPolishRequest | null>(null);
  /** 取消时（换选区 / 点停止）要在事件回调里读最新的登记键，读 state 会拿到闭包旧值。 */
  const taskKeyRef = useRef<string | null>(null);
  useEffect(() => {
    taskKeyRef.current = taskKey;
  }, [taskKey]);
  /**
   * 拖动产生的卡片位置，连同"产生它时的锚点"一起存。
   *
   * 位置只在同一个锚点下有效：锚点变了（用户在别处又发起一次润色）就回到新位置。
   * 把锚点和位置放进同一条 state，"锚点变了即失效"就是**读出来的**，不需要一条
   * effect 再去 setState 同步——那正是 `set-state-in-effect` 要拦的级联渲染。
   */
  const [dragged, setDragged] = useState<{
    anchor: { left: number; top: number };
    pos: { left: number; top: number };
  } | null>(null);
  const pos =
    dragged && dragged.anchor.left === left && dragged.anchor.top === top
      ? dragged.pos
      : { left, top };
  const cardRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const tooLong = target.text.length > MAX_SELECTION_CHARS;
  /**
   * 待改写的这一段（结果态里就是 `rewritten`）是否已经超出单次上限。
   *
   * 用户可以在结果框里手动加字，加上「继续改写」可能一轮比一轮长；超了就不发请求——
   * 后端会整段拒掉，白等一次往返。
   */
  const followUpTooLong = rewritten.length > MAX_SELECTION_CHARS;

  // 卡片在跑任务时声明"界面正开着"：完成提醒不再弹居中弹窗（结果已经画在眼前）。
  // **刻意不在卸载时取消任务**：Q-10 要的就是"切页继续"——任务活在服务端，关掉卡片
  // 也照样跑完，回来时结果从 `aiPolishStore` 取。
  useEffect(() => {
    if (!taskKey) return undefined;
    return attachAiTaskUi(taskKey);
  }, [taskKey]);

  /**
   * 上一次看到的选区。判断"换了一段文字"不能只看对象引用（父组件可能为同一段选区
   * 重建对象），也不能只看偏移（不同输入框里的 0~6 是同一对偏移、却不是同一段文字），
   * 所以按"元素 + 偏移 + 文本"一起认。
   */
  const seenTargetRef = useRef<SelectionTarget | null>(null);

  /**
   * 选区换了：把上一段的状态**全部**清掉（2026-10-21，QA 复核 D2）。
   *
   * 浮层里换一次选区就会换一个 `AiPolishCard` 实例（`AiPolishLayer` 给了 key），但那
   * 只是第一道防线。这里兜住"同一个实例被复用"的情形：残留的 `rewritten` 会让「替换
   * 选中」把**上一段**的改写结果写进新选区——那是直接改坏用户数据的错，不是视觉问题。
   * 同时在飞的旧请求必须 abort：它回来的结果属于上一段文字。
   *
   * 依赖只放 `target`：父组件为同一段选区重渲时不能把用户正在编辑的结果清掉。
   */
  useEffect(() => {
    const previous = seenTargetRef.current;
    seenTargetRef.current = target;
    // 首帧没有"上一段"，状态本来就是空的。
    if (!previous) return;
    if (
      previous.element === target.element &&
      previous.start === target.start &&
      previous.end === target.end &&
      previous.text === target.text
    ) {
      return;
    }
    // 在跑的那条属于上一段文字：服务端也停掉（只改前端状态的话 token 还在烧）。
    const runningKey = taskKeyRef.current;
    if (runningKey) {
      taskKeyRef.current = null;
      void cancelAiTaskEntry(runningKey).catch(() => undefined);
    }
    pendingSourceRef.current = null;
    setTaskKey(null);
    setPhase("compose");
    setRewritten("");
    setInstruction("");
    setFollowUp("");
    setError(null);
    setModelMissing(false);
    setPending(null);
  }, [target]);

  /**
   * 发起一次改写（`compose` = 从原文重来，`followUp` = 以上一版结果为输入）。
   *
   * 起的是**服务端任务**：离开这页也继续跑，回来时结果经 `aiPolishStore` 回填。两条
   * 路径共用同一个在飞槽位——同一时刻只允许一条（两颗按钮一起转圈等于让人以为点了两次）。
   *
   * 「继续改写」的输入必须**是当前结果框里的文字**：用户看过一版之后，下一句往往只是
   * "再精简一点"；从原文重来会把上一版白丢。
   */
  const rewrite = useCallback(
    async (mode: AiPolishMode) => {
      if (busy) return;
      if (mode === "compose" ? tooLong : followUpTooLong || !rewritten.trim()) return;
      const source = mode === "compose" ? target.text : rewritten;
      const asked = (mode === "compose" ? instruction : followUp).trim();
      setError(null);
      setModelMissing(false);
      setPending(mode);
      // 在第一次 await 之前就同步记下这次要改的是什么：结果随时可能回来。
      pendingSourceRef.current = { text: source, instruction: asked, mode };
      try {
        // 原始改写先确认模型配置：没配就没有可发的请求，直接告诉用户去哪儿配。
        // 继续改写不重复预检：能走到结果态，说明上一次请求已经成功过。
        if (mode === "compose") {
          const config = await getLLMConfig();
          if (!config.base_url || !config.model) {
            setModelMissing(true);
            setPending(null);
            return;
          }
        }
        const started = await startAiTask({
          kind: AI_POLISH_TASK_KIND,
          payload: { text: source, instruction: asked },
          label: t("aiPolish.task.label"),
          // 失败 / 取消没有结果要交回，这里只收按钮的忙碌态。
          onFinished: (task) => {
            if (task.status === "completed") return;
            pendingSourceRef.current = null;
            setPending(null);
            taskKeyRef.current = null;
            setTaskKey(null);
          },
        });
        // 先登记输入再挂登记键：结果落地的顺序总在这一次提交之后。
        beginAiPolishRequest(
          started.id,
          pendingSourceRef.current ?? { text: source, instruction: asked, mode },
        );
        taskKeyRef.current = started.key;
        setTaskKey(started.key);
      } catch (err) {
        pendingSourceRef.current = null;
        setError(err instanceof Error && err.message ? err.message : t("aiPolish.error.failed"));
        setPending(null);
      }
    },
    [busy, followUp, followUpTooLong, instruction, rewritten, target.text, tooLong],
  );

  /** 结果回到卡片：填进结果框并停在结果态（用户可以继续改或替换）。 */
  const applyTaskResult = useCallback((result: AiPolishTaskResult) => {
    setRewritten(result.result);
    setPhase("result");
    // 这条要求已经兑现，清空——否则下次很容易把同一句再发一遍。
    if (result.mode === "followUp") setFollowUp("");
    setPending(null);
    pendingSourceRef.current = null;
    taskKeyRef.current = null;
    setTaskKey(null);
    clearAiPolishResult(result.taskId);
  }, []);

  // 订阅任务结果：任务在服务端跑，卡片关掉也能跑完；重开时这里把结果接回来。
  useEffect(
    () =>
      subscribeAiPolishResult(() => {
        const result = getAiPolishResult();
        const pending = pendingSourceRef.current;
        if (!result || !pending) return;
        // 只认领"这次在飞的那一份输入"：别处（另一条选区）的结果不该填进来。
        if (result.mode !== pending.mode || result.text !== pending.text) return;
        applyTaskResult(result);
      }),
    [applyTaskResult],
  );

  // 输入草稿：切页回来重新选中**同一段文字**时，要求与上一版结果都还在。
  //
  // 恢复是"与外部存储同步"，只在挂载/换选区时补一次，不是从 props/state 派生的值；
  // 规则在这里会误报成级联渲染。落盘那条 effect 靠"两字段全空就不写"避开首帧空值
  // 覆盖草稿的坑（先恢复、后落盘，同一次提交里落盘看到的是空值 → 直接跳过）。
  /* eslint-disable react-hooks/set-state-in-effect -- 与 sessionStorage 同步（仅在选区文字一致时补一次） */
  useEffect(() => {
    const saved = readAiPolishDraft();
    if (!saved || saved.text !== target.text) return;
    setInstruction((current) => current || saved.instruction);
    if (saved.result) {
      setRewritten(saved.result);
      setPhase("result");
    }
  }, [target.text]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!target.text) return;
    // 两个字段全空时不写：避免把"刚清空的卡片"当成草稿存下来。
    if (!instruction && !rewritten) return;
    writeAiPolishDraft({ text: target.text, instruction, result: rewritten });
  }, [target.text, instruction, rewritten]);

  /**
   * 停止：让**服务端**停下执行体，不只是收起转圈。
   *
   * 结果不再回来（后端取消后不写 `result_ref`），所以卡片当场回到"可以再点"——
   * 用户想接着改就再点一次即可。
   */
  const stop = useCallback(async () => {
    const runningKey = taskKeyRef.current;
    if (!runningKey) return;
    try {
      await cancelAiTaskEntry(runningKey);
    } catch (err) {
      setError(
        err instanceof Error && err.message ? err.message : t("aiPolish.error.cancelFailed"),
      );
    } finally {
      pendingSourceRef.current = null;
      taskKeyRef.current = null;
      setTaskKey(null);
      setPending(null);
    }
  }, []);

  const apply = useCallback(() => {
    const outcome = replaceSelection(target, rewritten);
    if (outcome.ok) {
      // 已经写进正文：草稿留着只会在下次选中这段文字时"凭空"回填一版旧结果。
      clearAiPolishDraft();
      onReplaced();
      return;
    }
    setError(
      outcome.reason === "maxLength"
        ? t("aiPolish.error.maxLength")
        : t("aiPolish.error.targetGone"),
    );
  }, [onReplaced, rewritten, target]);

  // 卡片内除输入框与链接之外都拦掉 mousedown 的默认行为：点按钮不该把原文的选区清掉。
  const keepSelection = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    const targetNode = event.target as HTMLElement | null;
    if (targetNode?.closest("textarea, input, a")) return;
    event.preventDefault();
  }, []);

  /**
   * 拖动：按住标题栏（不是整张卡片）移动。
   *
   * 只认标题栏是有意的——卡片主体里有选中的原文、输入框和按钮，整卡可拖会让
   * "想选一段文字"变成"把卡片拖走"。位置只在本次打开期间有效，关掉即回到默认锚点。
   */
  const onDragStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // 以 pos 为基准而不是 `getBoundingClientRect()`：卡片挂在 `position: fixed` 的
    // 宿主里（宿主铺满视口），所以 pos 就是视口坐标；从 rect 取在 jsdom 里恒为 0，
    // 测试与真机会算出不同的偏移。
    dragRef.current = { dx: event.clientX - pos.left, dy: event.clientY - pos.top };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onDragMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const rect = cardRef.current?.getBoundingClientRect();
    const width = rect?.width ?? 344;
    const height = rect?.height ?? 0;
    const margin = 8;
    setDragged({
      // 记下拖动开始时的锚点：props 的锚点一变，这次拖动的位置自动作废。
      anchor: { left, top },
      pos: {
        left: Math.min(
          Math.max(margin, event.clientX - drag.dx),
          window.innerWidth - width - margin,
        ),
        top: Math.min(
          Math.max(margin, event.clientY - drag.dy),
          window.innerHeight - height - margin,
        ),
      },
    });
  };

  const onDragEnd = () => {
    dragRef.current = null;
  };

  return (
    <div
      ref={cardRef}
      className="rf-ai-polish-card"
      role="dialog"
      aria-label={t("aiPolish.title")}
      style={{ left: pos.left, top: pos.top }}
      onMouseDown={keepSelection}
    >
      <div
        className="rf-ai-polish-card-head"
        title={t("aiPolish.dragHint")}
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
      >
        <Typography.Text strong>{t("aiPolish.title")}</Typography.Text>
        <Typography.Text className="rf-ai-polish-privacy">{t("aiPolish.privacy")}</Typography.Text>
      </div>

      <Typography.Text className="rf-ai-polish-label">
        {phase === "result" ? t("aiPolish.label.source") : t("aiPolish.label.selection")}
      </Typography.Text>
      <div
        className={phase === "result" ? "rf-ai-polish-preview is-muted" : "rf-ai-polish-preview"}
      >
        {target.text}
      </div>

      {phase === "result" ? (
        <>
          <Typography.Text className="rf-ai-polish-label">
            {t("aiPolish.label.result")}
          </Typography.Text>
          <Input.TextArea
            className="rf-ai-polish-result"
            aria-label={t("aiPolish.aria.result")}
            value={rewritten}
            autoSize={{ minRows: 3, maxRows: 8 }}
            onChange={(event) => setRewritten(event.target.value)}
          />
          {/* 继续改写（以这一版结果为输入，可反复迭代）：要求只作用于"下一步"，
              所以放在结果框下面，紧挨着它要处理的那段文字。 */}
          <Typography.Text className="rf-ai-polish-label">
            {t("aiPolish.label.followUp")}
          </Typography.Text>
          {followUpTooLong && (
            <Typography.Text
              id={FOLLOWUP_TOO_LONG_ID}
              // 超长是"你点了没反应"的原因，出现时就要被读屏播报出来。
              role="status"
              type="warning"
              className="rf-ai-polish-followup-warning"
            >
              {t("aiPolish.followUp.tooLong", { limit: MAX_SELECTION_CHARS })}
            </Typography.Text>
          )}
          <Input.TextArea
            className="rf-ai-polish-followup"
            aria-label={t("aiPolish.aria.followUp")}
            // 提示只在超长时存在，所以 id 也跟着条件挂——否则会指向一个不存在的节点。
            aria-describedby={followUpTooLong ? FOLLOWUP_TOO_LONG_ID : undefined}
            value={followUp}
            maxLength={MAX_INSTRUCTION_CHARS}
            autoSize={{ minRows: 1, maxRows: 3 }}
            placeholder={t("aiPolish.placeholder.followUp")}
            disabled={followUpTooLong}
            onChange={(event) => setFollowUp(event.target.value)}
          />
        </>
      ) : (
        <>
          <Typography.Text className="rf-ai-polish-label">
            {t("aiPolish.label.instruction")}
          </Typography.Text>
          <Input.TextArea
            className="rf-ai-polish-instruction"
            aria-label={t("aiPolish.aria.instruction")}
            value={instruction}
            maxLength={MAX_INSTRUCTION_CHARS}
            autoSize={{ minRows: 2, maxRows: 4 }}
            placeholder={t("aiPolish.placeholder.instruction")}
            onChange={(event) => setInstruction(event.target.value)}
          />
        </>
      )}

      <AiPolishAlerts
        tooLong={tooLong}
        modelMissing={modelMissing}
        error={error}
        limit={MAX_SELECTION_CHARS}
      />

      <AiPolishActions
        phase={phase}
        pending={pending}
        busy={busy}
        tooLong={tooLong}
        followUpTooLong={followUpTooLong}
        canContinue={Boolean(rewritten.trim())}
        onRewrite={(mode) => void rewrite(mode)}
        onApply={apply}
        onStop={() => void stop()}
        onClose={onClose}
      />
    </div>
  );
}
