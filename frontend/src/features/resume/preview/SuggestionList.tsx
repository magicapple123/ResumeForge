// SPDX-License-Identifier: Apache-2.0
/**
 * 建议列表：当前生成态可逐条采纳、可重新生成；历史记录态（`readOnly`）只展示内容。
 *
 * 拆出独立文件的原因：弹窗主文件要在 500 行预算内再加历史视图（见 4.9 行数实况）。
 * 列表本身两种形态共用同一套条目渲染，差别只在顶部动作行与行内采纳按钮是否出现。
 */
import { CheckOutlined, HistoryOutlined, ReloadOutlined } from "@ant-design/icons";
import { Alert, Button, Listy, Popconfirm, Space, Tag, Tooltip, Typography, theme } from "antd";
import EmptyState from "../../../components/common/EmptyState";
import { ListyItem } from "../../../components/common/ListyItem";
import type { ResumeSuggestion, ResumeSuggestions } from "../../../types";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { priorityMeta } from "../../../utils/priorityMeta";
import { RESUME_SECTION_LABELS } from "../../../utils/resumeSectionOrder";

/**
 * 三档优先级的显示名与颜色，走共享映射 `utils/priorityMeta`（少一个 key 就是编译错误）。
 *
 * `labelKey` 而不是 `label`：模块作用域里调 `t()` 会把语言固定在模块求值那一刻
 * （交接单 §8.1），所以常量里只存 key，`t()` 留在渲染处。
 */
const PRIORITY_META = priorityMeta({
  high: "resumeSuggestions.priority.high",
  medium: "resumeSuggestions.priority.medium",
  low: "resumeSuggestions.priority.low",
});

export interface SuggestionListProps {
  data: ResumeSuggestions;
  /** 采纳失败的错误（仅当前生成态；历史只读态不传）。 */
  adoptError?: string;
  /** 正在采纳的建议下标（仅当前生成态）。 */
  adoptingIndex?: number | null;
  token: ReturnType<typeof theme.useToken>["token"];
  onAdopt?: (item: ResumeSuggestion, index: number) => void;
  onRestart?: () => void;
  /** 打开历史记录视图（仅当前生成态的结果行提供）。 */
  onOpenHistory?: () => void;
  /** 只读态：隐藏采纳、重新生成、超限提示等只属于当前生成态的块。 */
  readOnly?: boolean;
}

/** 结果列表：目标岗位 + 重新生成（需确认）+ 逐条采纳；历史态只展示条目内容。 */
export default function SuggestionList({
  data,
  adoptError = "",
  adoptingIndex = null,
  token,
  onAdopt,
  onRestart,
  onOpenHistory,
  readOnly = false,
}: SuggestionListProps) {
  useLocale();
  // #20：can_adopt 缺省按可采纳（旧任务结果没有这几项）；显式 false 才禁用采纳。
  const blocked = data.can_adopt === false;
  const topSectionKey = data.top_section ?? "";
  const topSectionLabel = topSectionKey
    ? RESUME_SECTION_LABELS[topSectionKey]
      ? t(RESUME_SECTION_LABELS[topSectionKey])
      : topSectionKey
    : "";

  return (
    <div>
      <Space style={{ marginBottom: 12 }} wrap>
        <Typography.Text type="secondary">
          {/* 没有关联公司时换一句话说，不留下悬空的「·」分隔符。 */}
          {data.company
            ? t("resumeSuggestions.target.company", {
                company: data.company,
                job: data.job_title,
              })
            : t("resumeSuggestions.target.job", { job: data.job_title })}
        </Typography.Text>
        {!readOnly && onRestart && (
          /* 覆盖类动作：就地 Popconfirm（Popover 形态，不占弹层容器层级）。 */
          <Popconfirm
            title={t("resumeSuggestions.regenerate.confirm")}
            okText={t("resumeSuggestions.regenerate.ok")}
            cancelText={t("common.action.cancel")}
            onConfirm={onRestart}
          >
            <Button type="link" size="small" icon={<ReloadOutlined />}>
              {t("resumeSuggestions.action.regenerate")}
            </Button>
          </Popconfirm>
        )}
        {!readOnly && onOpenHistory && (
          <Button type="link" size="small" icon={<HistoryOutlined />} onClick={onOpenHistory}>
            {t("resumeSuggestions.history.open")}
          </Button>
        )}
      </Space>
      {!readOnly && adoptError && (
        <Alert type="error" showIcon title={adoptError} style={{ marginBottom: 12 }} />
      )}
      {!readOnly && blocked && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          title={t("resumeSuggestions.budget.overLimitTitle")}
          description={t("resumeSuggestions.budget.overLimitBody", {
            chars: data.chars ?? 0,
            limit: data.limit ?? 0,
            section: topSectionLabel,
          })}
        />
      )}
      {data.suggestions.length > 0 ? (
        <Listy
          items={data.suggestions}
          rowKey={(item) => `${item.issue}|${item.suggestion}`}
          /* List 的 bordered（1px 边框 + 大圆角）以语义样式还原。 */
          styles={{
            root: {
              border: `${token.lineWidth}px ${token.lineType} ${token.colorBorder}`,
              borderRadius: token.borderRadiusLG,
            },
          }}
          itemRender={(item) => {
            // Listy 的 itemRender 不提供下标，按对象引用从原数组取回（建议对象引用唯一）。
            const index = data.suggestions.indexOf(item);
            const priority = PRIORITY_META[item.priority];
            const adopting = adoptingIndex === index;
            return (
              <ListyItem
                actions={
                  readOnly
                    ? []
                    : [
                        <Tooltip
                          key="adopt"
                          title={
                            blocked ? t("resumeSuggestions.budget.adoptDisabledTooltip") : undefined
                          }
                        >
                          <Button
                            size="small"
                            icon={<CheckOutlined />}
                            loading={adopting}
                            disabled={blocked || (adoptingIndex !== null && !adopting)}
                            onClick={() => onAdopt?.(item, index)}
                          >
                            {t("resumeSuggestions.action.adopt")}
                          </Button>
                        </Tooltip>,
                      ]
                }
              >
                <Space orientation="vertical" size={6} style={{ width: "100%" }}>
                  <Space wrap>
                    <Tag color={priority.color}>{t(priority.labelKey)}</Tag>
                    {item.section && <Tag>{item.section}</Tag>}
                  </Space>
                  <Typography.Text strong>{item.issue}</Typography.Text>
                  <Typography.Paragraph style={{ marginBottom: 0 }}>
                    {item.suggestion}
                  </Typography.Paragraph>
                  {item.evidence.length > 0 && (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {t("resumeSuggestions.evidence", {
                        evidence: item.evidence.join(t("resumeSuggestions.separator.evidence")),
                      })}
                    </Typography.Text>
                  )}
                </Space>
              </ListyItem>
            );
          }}
        />
      ) : (
        <EmptyState description={t("resumeSuggestions.empty")} />
      )}
    </div>
  );
}
