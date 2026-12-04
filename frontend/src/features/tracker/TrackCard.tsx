// SPDX-License-Identifier: Apache-2.0
/**
 * 一条进度记录的只读展示（13.2-D/E/F：列表去卡片化；2026-11-10 第二轮：行内重排）。
 *
 * 排序上把「下一步」放在状态旁边：秋招真正会被漏掉的是"9 月 20 日前确认面试时间"
 * 这种带截止时间的事，而不是"我投过这家"。
 *
 * 一行记录不再是一张卡——外层 `.tracker-list` 负责容器边框，本组件只画一条带分隔线的行；
 * 状态信号从「彩底胶囊 Tag」改成「6px 圆点 + 文字」，一行里彩色块从 2–3 个降到 1 个点。
 * 来源（手动添加 / 识别导入）是系统字段，**不进菜单**（2026-12-04 用户决定）：
 * 菜单里只放用户能做的动作，来源既不展示也不可点，不再与业务日期同级展示。
 *
 * 2026-11-10 第二轮（清单 §4.3）：
 * - 头部拆「ident（公司 + 岗位 + 阶段备注）/ aside（状态 + ⋮）」两组，状态在右侧**定宽列**，
 *   跨行扫视时圆点落在同一条竖线上（此前夹在标题里，位置随公司名长度漂移）；
 * - 「依据」并入元信息行尾部（低频信息不占第四行），超长时省略号 + `title` 全文；
 * - 逾期从句尾「· 已过期」改成红色短标记「逾期 N 天」，日期单独成 chip；
 * - 左侧竖条给**所有**行：进行中用阶段色、已结束/待确认用中性描边色。
 */
import { CheckOutlined, LinkOutlined, MoreOutlined } from "@ant-design/icons";
import { Button, Dropdown, Typography } from "antd";
import type { MenuProps } from "antd";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CtrlClickJobLink } from "../../components/common/CtrlClickJobLink";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { TRACK_STATUS_LABEL_KEYS } from "../../i18n/enum/tracker";
import type { Track, TrackStatus } from "../../types";
import { FUNNEL_STATUSES, isActiveStatus } from "../../types";
import { useRowActionMenu } from "../../components/common/rowActionMenu";
import {
  RowContextMenu,
  type RowActionItem,
  type RowMenuItem,
} from "../../components/common/RowActions";
import { safeExternalUrl } from "../../utils/externalUrl";
import { formatServerTime } from "../../utils/serverTime";
import { useNativeContextMenuGuard } from "./contextMenuGuard";
import { daysOverdue } from "./trackDates";
import type { QuickEditBinding, QuickFocusField } from "./TrackQuickEditCard";
import { TrackQuickEditTrigger } from "./TrackQuickEditCard";

interface Props {
  track: Track;
  onEdit: () => void;
  onDelete: () => void;
  /**
   * 就地改状态（整改 #15）：`next` 是要改成的那一格。不传则状态胶囊不可点
   * （只读场景，例如别的页面复用这一行做预览）。
   */
  onStatusChange?: (track: Track, next: TrackStatus) => void;
  /** 这一行正在提交状态：胶囊半透明且不响应点击（防连点写两条事件）。 */
  statusPending?: boolean;
  /**
   * `?track=N` 深链刚定位到这一行（整改 #18）：临时底色 2 秒后自动摘掉。
   * 只是"就是这一条"的提示，不是常驻标记（不要做成左色条）。
   */
  highlighted?: boolean;
  /** 长列表每 10 行的分组起点：加一条 2px 细分隔，不重新加回卡片。 */
  groupStart?: boolean;
  /**
   * 快速编辑（#13）：就地改「阶段说明 / 下一步 / 截止日期」。不传则这一行退化成纯文本
   * （只读复用场景），⋮ 菜单里也不出现「快速编辑」。
   */
  onQuickFields?: QuickEditBinding["save"];
  /** 这一行正在保存快速编辑：浮层里的按钮进 loading，且不响应第二次提交。 */
  quickSaving?: boolean;
}

/** 元信息只留「月-日」：`2026-10-15` → `10-15`，完整日期在 tooltip/表单里仍可查。 */
function shortDate(dateText: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(dateText) ? dateText.slice(5) : dateText;
}

/**
 * 简历名（RF-17 / T6）：`resume_title` 优先，只剩快照/没有标题时退回 `#id`。
 *
 * 三个标注的判据必须分清（判错就是把外部关联说成历史关联）：
 *
 * - **外部**：`external_resume_id != null` → 追加「（外部）」，这版是在别处做的原件；
 * - **历史关联**：`!(resume_id || external_resume_id)` 且标题快照还在 → 关联已经没了
 *   （简历被删、外键 SET NULL），只剩快照，如实标注、不臆造还关联着；
 * - 两者都不成立 = 活关联，什么都不加。
 *
 * **这里不做任何截断**：可见文本与 `title` 用同一份完整字符串，放不下由 CSS 让位
 * （`.track-card-resume` 的 flex 与 `:last-child` 规则）。在 JS 里 `slice` 掉的字符
 * 用户永远看不到，也没法在 tooltip 里找回来。
 */
function resumeLabel(track: Track): string {
  const title = track.resume_title || `#${track.resume_id ?? track.external_resume_id ?? ""}`;
  const kind = track.external_resume_id != null ? t("trackerUi.card.resumeExternal") : "";
  // 判据是"两个关联都为空"：只看 `resume_id` 会把外部关联误标成「历史关联」。
  const linked = Boolean(track.resume_id || track.external_resume_id);
  const historical = linked ? "" : t("trackerUi.card.resumeHistorical");
  return `${title}${kind}${historical}`;
}

export default function TrackCard({
  track,
  onEdit,
  onDelete,
  onStatusChange,
  statusPending = false,
  highlighted = false,
  groupStart = false,
  onQuickFields,
  quickSaving = false,
}: Props) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后行内容停在旧文案。
  useLocale();
  const navigate = useNavigate();
  const buildMenu = useRowActionMenu();
  // 卡片根节点：右键菜单挂在它上面，而"命中链接/输入框时让位给浏览器"的守卫也挂在它上面。
  const cardRef = useRef<HTMLElement | null>(null);
  useNativeContextMenuGuard(cardRef);
  // 逾期天数按本地日期算（见 trackDates）：当天 0、未来为负，都不显示标记。
  const overdueDays = daysOverdue(track.next_action_date);
  const overdue = overdueDays > 0;
  const evidence = track.evidence ? t("trackerUi.card.evidence", { evidence: track.evidence }) : "";
  // 关联链接（取代已删除的「状态回读」）：只有真填了、且能安全解析成 http/https 才画图标。
  // 安全判定与助手的 Markdown 外链同一份（`utils/externalUrl`），不为了一个图标再写一套。
  const link = track.link ? safeExternalUrl(track.link) : null;
  const displayName = track.company || track.title || t("trackerUi.card.fallbackName");
  // 岗位深链（整改 #7 + #39 + #6）：只用后端派生的 job_link_id。它一个字段同时覆盖
  // "已关联且岗位还在"与"识别导入的唯一命中"；裸 job_id 在岗位被软删后仍留在库里
  // （外键 SET NULL 只在硬删时生效），直接用它就会渲染一条点进去是空详情的死链。
  // 只把**岗位名**做成入口——公司名是这一行的身份，不承担跳转（用户原话只要岗位名）。
  // 2026-12-04（#6）：入口从"点一下就离开列表"的链接换成 Ctrl＋单击（见下方渲染处）。
  const jobIdValue = track.job_link_id ?? null;
  const jobTitle = track.title || t("trackerUi.card.emptyTitle");
  // 显示条件把外部关联也算进来：只看 resume_id 会让"外部简历"的行整段消失。
  const hasResume = Boolean(track.resume_id || track.external_resume_id || track.resume_title);
  const resume = hasResume ? resumeLabel(track) : "";
  // CR-19：最近一次「已联系」的月-日（设备时区）。取不到/旧接口没这个字段时不显示。
  const followUpDate = track.latest_followup
    ? shortDate(formatServerTime(track.latest_followup, { dateOnly: true }))
    : "";
  const className = [
    "track-card",
    isActiveStatus(track.status) ? "is-active" : "",
    highlighted ? "is-highlighted" : "",
    groupStart ? "is-group-start" : "",
  ]
    .filter(Boolean)
    .join(" ");

  /**
   * 状态胶囊的下拉菜单（整改 #15，用户拍板 A+B）。
   *
   * 结构顺序即语义：
   * 1. 置顶「推进到「下一格」」——**只**在当前处于主线且不是 `offer` 时出现。
   *    不选纯 B（只给一个前进按钮）的理由：回退与「已结束/待确认」没有入口，
   *    而且按钮会把右侧定宽列撑宽，破坏跨行扫视时圆点落在同一竖线上。
   * 2. 主线 5 格（已投递 → Offer）。
   * 3. 「已结束 / 待确认」两个非主线态。
   *
   * 当前那一项 `disabled` + 右侧 ✓：既说明"现在在哪"，也从源头去掉一次同状态写入
   * （后端虽然幂等，但一条明知无效的请求不该发）。
   */
  const currentIndex = FUNNEL_STATUSES.indexOf(track.status);
  const nextStatus: TrackStatus | null =
    currentIndex >= 0 ? (FUNNEL_STATUSES[currentIndex + 1] ?? null) : null;
  const statusOption = (value: TrackStatus) => ({
    key: value,
    disabled: value === track.status,
    label: (
      <span className="track-status-option">
        <span>{t(TRACK_STATUS_LABEL_KEYS[value])}</span>
        {value === track.status && (
          <CheckOutlined className="track-status-option-check" aria-hidden="true" />
        )}
      </span>
    ),
    onClick: () => onStatusChange?.(track, value),
  });
  const statusMenu: MenuProps["items"] = [
    ...(nextStatus
      ? [
          {
            key: "advance",
            label: t("trackerUi.card.advanceTo", {
              stage: t(TRACK_STATUS_LABEL_KEYS[nextStatus]),
            }),
            onClick: () => onStatusChange?.(track, nextStatus),
          },
          { key: "advance-divider", type: "divider" as const },
        ]
      : []),
    ...FUNNEL_STATUSES.map(statusOption),
    { key: "terminal-divider", type: "divider" as const },
    statusOption("rejected"),
    statusOption("unknown"),
  ];
  // 展开态自己持有：`aria-expanded` 必须跟着真实展开状态走（读屏要能报"已展开"）。
  const [statusOpen, setStatusOpen] = useState(false);
  const statusInteractive = Boolean(onStatusChange) && !statusPending;
  // 快速编辑只维护"哪一栏开着"：三处入口（说明 / 下一步文本 / 日期 chip）共用这一张卡，
  // 同时只可能开一张（各自 `open={focus === 自己的栏}`）。
  const [quickFocus, setQuickFocus] = useState<QuickFocusField | null>(null);
  const quick: QuickEditBinding = {
    enabled: Boolean(onQuickFields),
    focus: quickFocus,
    setFocus: setQuickFocus,
    saving: quickSaving,
    save: onQuickFields,
  };

  /**
   * 菜单动作（#08）：⋮ 与整卡右键**共用同一份**，两处只是入口不同。
   *
   * 菜单里只有"用户能做的事"——来源（手动添加 / 识别导入）是系统字段，2026-12-04
   * 按用户决定从两处菜单里都删掉了（原来它占一条 disabled 项 + 紧随的分隔线，
   * 读起来像"这个菜单坏了"）。删掉时**必须连同后面那条 divider 一起删**，
   * 否则菜单会以一条空分隔线开头。「删除」沿用父级的可撤销软删（`undo: true`），
   * 这里**不再问**一次确认——撤销入口在 Toast 上。
   */
  const quickItem: RowActionItem | null = onQuickFields
    ? { key: "quick", label: t("trackerUi.quick.action"), onClick: () => setQuickFocus("stage") }
    : null;
  const sharedItems: RowMenuItem[] = [
    // 触屏没有 hover，空态虚线胶囊永远不显形：这是唯一一条不必悬停也能进的入口。
    ...(quickItem ? [quickItem] : []),
    { key: "edit", label: t("trackerUi.card.action.edit"), onClick: onEdit },
  ];
  const deleteItem: RowActionItem = {
    key: "delete",
    label: t("trackerUi.card.action.delete"),
    danger: true,
    undo: true,
    onClick: onDelete,
  };
  /**
   * 右键里的「更改状态」：与状态胶囊**同一组动作**——同一个推进目标、同一份状态清单、
   * 同一个 `onStatusChange` 回调，只是换了个入口（鼠标用户不必先找到右侧那一格）。
   *
   * 提交中整组置灰，与胶囊的 `disabled` 是同一条防重逻辑：一次提交还没回来时再点一次，
   * 后端虽然幂等，但前端不该发这条明知无效的请求。
   */
  const statusTargets: TrackStatus[] = [...FUNNEL_STATUSES, "rejected", "unknown"];
  const advanceItem: RowActionItem | null = nextStatus
    ? {
        key: "advance",
        label: t("trackerUi.card.advanceTo", { stage: t(TRACK_STATUS_LABEL_KEYS[nextStatus]) }),
        disabled: statusPending,
        onClick: () => onStatusChange?.(track, nextStatus),
      }
    : null;
  const statusSubmenu: RowActionItem = {
    key: "status",
    label: t("trackerUi.card.action.status"),
    disabled: statusPending,
    // 当前那一格 disabled（胶囊里用 ✓，这里用同样的图标说明"现在在这"）。
    // 子菜单不支持再嵌分隔线，所以主线与非主线之间不再拉一条线——顺序与胶囊一致。
    children: [
      ...(advanceItem ? [advanceItem] : []),
      ...statusTargets.map((value): RowActionItem => ({
        key: `status:${value}`,
        label: t(TRACK_STATUS_LABEL_KEYS[value]),
        disabled: value === track.status || statusPending,
        icon: value === track.status ? <CheckOutlined aria-hidden="true" /> : undefined,
        onClick: () => {
          if (statusPending) return;
          onStatusChange?.(track, value);
        },
      })),
    ],
  };
  const moreMenuItems: RowMenuItem[] = [...sharedItems, deleteItem];
  const contextMenuItems: RowMenuItem[] = [
    ...sharedItems,
    ...(onStatusChange ? [statusSubmenu] : []),
    deleteItem,
  ];

  // 拆成变量只是为了让右键菜单能包在外面而不重排一百多行的缩进。
  const card = (
    // data-stage-index 注入阶段色（--rf-stage-color/--rf-stage-bar，见 tracker-board.css）：
    // 左侧 3px 竖条与状态圆点用与构成条同一套颜色；「已结束 / 待确认」不在主线，index 为 -1。
    // data-track-id：`?track=N` 深链按它找人滚动（整改 #18），所以只能是 id 本身。
    <article
      ref={cardRef}
      className={className}
      data-stage-index={FUNNEL_STATUSES.indexOf(track.status)}
      data-track-id={track.id}
    >
      <header className="track-card-head">
        <div className="track-card-ident">
          <Typography.Text strong>
            {track.company || t("trackerUi.card.emptyCompany")}
          </Typography.Text>
          {/* 岗位名（#6）：**Ctrl／Cmd＋单击**才进岗位广场并打开该岗位详情，普通点击留页。
              与简历中心（内部／外部）共用 `CtrlClickJobLink`——组合键判定与 `preventDefault`/
              `stopPropagation` 只有那一份实现，这里只给样式类。2026-12-04 #4 起不再挂悬停
              提示气泡，悬停只剩手型光标。
              深链仍统一 `/jobs?job_id=N`；拿不到派生 id 时保持纯文本，不给死链。 */}
          {jobIdValue !== null ? (
            <CtrlClickJobLink
              jobId={jobIdValue}
              className="track-card-job-link"
              onOpen={(id) => navigate(`/jobs?job_id=${id}`)}
            >
              {jobTitle}
            </CtrlClickJobLink>
          ) : (
            <Typography.Text type="secondary">{jobTitle}</Typography.Text>
          )}
          {track.stage_note ? (
            <TrackQuickEditTrigger quick={quick} track={track} variant="stage" name={displayName}>
              {track.stage_note}
            </TrackQuickEditTrigger>
          ) : (
            // 空态入口：虚线胶囊，悬停这一行才出现（触屏没有 hover，走 ⋮ 菜单的「快速编辑」）。
            <TrackQuickEditTrigger
              quick={quick}
              track={track}
              variant="stageEmpty"
              name={displayName}
            >
              {t("trackerUi.quick.addStageNote")}
            </TrackQuickEditTrigger>
          )}
          {/* 关联链接：`target="_blank"` 必须配 `rel="noopener noreferrer"`，
              否则新页面能通过 `window.opener` 反向操纵本页。 */}
          {link && (
            <a
              className="track-card-link"
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              title={link}
              aria-label={t("trackerUi.card.aria.link", { name: displayName })}
            >
              <LinkOutlined aria-hidden="true" />
            </a>
          )}
        </div>
        <div className="track-card-aside">
          {/* 状态胶囊可点（整改 #15）：点开是状态菜单，不用再进编辑弹窗找「状态」字段。
              容器是原生 button（回车/空格天然可用），`aria-haspopup`/`aria-expanded`
              由我们自己维护——antd 的 Dropdown 不会替你声明这两条。 */}
          <Dropdown
            trigger={["click"]}
            disabled={!statusInteractive}
            open={statusOpen}
            onOpenChange={setStatusOpen}
            menu={{ items: statusMenu }}
          >
            <button
              type="button"
              className={`track-status-button${statusPending ? " is-pending" : ""}`}
              aria-haspopup="menu"
              aria-expanded={statusOpen}
              aria-label={t("trackerUi.card.aria.statusMenu", {
                name: displayName,
                // axe 的 label-content-name-mismatch：无障碍名必须**含可见文字**。
                // 只写「更改 X 的进度状态」时，按钮上明明写着「面试中」，读屏名却对不上。
                status: t(TRACK_STATUS_LABEL_KEYS[track.status]),
              })}
              disabled={!statusInteractive}
            >
              <span className={`track-status${track.status === "unknown" ? " is-unknown" : ""}`}>
                <span className="track-status-dot" aria-hidden="true" />
                {t(TRACK_STATUS_LABEL_KEYS[track.status])}
              </span>
            </button>
          </Dropdown>
          <Dropdown trigger={["click"]} menu={{ items: buildMenu(moreMenuItems) }}>
            <Button
              size="small"
              type="text"
              className="track-card-more"
              icon={<MoreOutlined />}
              aria-label={t("trackerUi.card.aria.more", {
                name: displayName,
              })}
            />
          </Dropdown>
        </div>
      </header>

      <div className="track-card-meta">
        {track.applied_at && (
          <span>{t("trackerUi.card.appliedAt", { date: shortDate(track.applied_at) })}</span>
        )}
        {track.status_date && (
          <span>{t("trackerUi.card.statusDate", { date: shortDate(track.status_date) })}</span>
        )}
        {/* 使用的简历版本（RF-17 / T6）：有活关联（内部或外部）时显示名字；
            只剩标题快照（简历被删、外键 SET NULL）时如实标注"历史关联"，
            外部简历再标明"外部"。可见文本与 `title` 同一份字符串——长标题不在这里截断。 */}
        {resume && (
          <span className="track-card-resume" title={resume}>
            {t("trackerUi.card.resume", { title: resume })}
          </span>
        )}
        {/* CR-19：最近一次「已联系」跟进——从首页任务卡跳到 /tracker?job_id= 后，
            用户要能一眼看到跟进痕迹。日期按设备时区显示（后端是 naive UTC）。 */}
        {followUpDate && (
          <span className="track-card-followup">
            {t("trackerUi.card.followup", { date: followUpDate })}
          </span>
        )}
        {/* 依据：低频信息，并入元信息行尾部；`title` 保住被省略的全文。 */}
        {evidence && (
          <span className="track-card-evidence" title={evidence}>
            {evidence}
          </span>
        )}
        {/* 没有下一步时也留一个入口，但不占一行：虚线胶囊并进元信息行，悬停才显形。 */}
        {!track.next_action && !track.next_action_date && (
          <TrackQuickEditTrigger quick={quick} track={track} variant="nextEmpty" name={displayName}>
            {t("trackerUi.quick.addNextAction")}
          </TrackQuickEditTrigger>
        )}
      </div>

      {(track.next_action || track.next_action_date) && (
        <div className={`track-card-next${overdue ? " is-overdue" : ""}`}>
          <span className="track-card-next-label">{t("trackerUi.card.nextStep")}</span>
          <span className="track-card-next-body">
            {track.next_action ? (
              <TrackQuickEditTrigger quick={quick} track={track} variant="next" name={displayName}>
                {track.next_action}
              </TrackQuickEditTrigger>
            ) : (
              <span>{t("trackerUi.card.emptyNextAction")}</span>
            )}
            {track.next_action_date && (
              <TrackQuickEditTrigger quick={quick} track={track} variant="chip" name={displayName}>
                {shortDate(track.next_action_date)}
              </TrackQuickEditTrigger>
            )}
            {overdue && (
              <span className="track-card-overdue">
                {t("trackerUi.card.overdueDays", { days: overdueDays })}
              </span>
            )}
          </span>
        </div>
      )}

      {track.note && (
        <Typography.Paragraph className="track-card-note">{track.note}</Typography.Paragraph>
      )}
    </article>
  );

  return (
    // 右键菜单（#08）：整卡可见内容上右键 = 与 ⋮ 同一份动作，另加一项「更改状态」。
    // 只包住 `<article>`：行与行之间的空白属于 `.tracker-list`，在那里右键不弹菜单；
    // 链接与输入框由 `useNativeContextMenuGuard` 让位给浏览器（原生右键照常可用）。
    // `adaptive` 与岗位广场 / 简历中心同一口径（#07）：矮窗口先压行高，不出现内部滚动。
    <RowContextMenu items={contextMenuItems} adaptive>
      {card}
    </RowContextMenu>
  );
}
