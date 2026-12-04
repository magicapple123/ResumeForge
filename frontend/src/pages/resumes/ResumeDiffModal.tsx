// SPDX-License-Identifier: Apache-2.0
/** 版本对比弹窗（受控）：基准版本展示 + 对比版本选择 + 字段级差异视图。
 *
 * 纯展示——diff 状态（diffAgainstId/diffResult/diffLoading）与三并发请求 handler
 * （selectDiffAgainst）保留在 ResumesPage，保证「版本对比」入口的重置语义逐字不变。
 *
 * 版号（#1，2026-12-04）：三处（基准、选中值、展开后的选项）都写「第 N 版 · 标题」。
 * 版号由 `ResumeDiffModal` 从页面拿到的 `versionNumbers` 查出来，规则是简历中心折叠
 * 视图的组内位置（最新一版编号最大，见 `resumeVersionNumbers.ts`）；查不到（单份简历、
 * 列表里本来就不显示版号）就按原标题呈现，不人工制造「第 1 版」。
 * 「第 N 版」这段文案与 `ResumeVersionList` 共用同一个 key，切语言时两处一起变。
 */
import { Modal, Select, Space, Typography } from "antd";
import LoadingBlock from "../../components/common/LoadingBlock";
import ResumeFieldDiffView from "../../features/resume/versions/ResumeFieldDiffView";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { DiffViewData } from "../../types/resumeFieldDiff";
import type { ResumeBrief } from "../../types";

export interface Props {
  /** 对比基准（null 表示弹窗关闭）。 */
  diffBase: ResumeBrief | null;
  diffAgainstId: number | null;
  diffResult: DiffViewData | null;
  diffLoading: boolean;
  /** 可选的对比版本清单（当前列表数据，排除基准后作为下拉项）。 */
  items: ResumeBrief[];
  /** 简历 id → 组内版号（#1）。查不到即"列表里不展示版号"，按原标题呈现。 */
  versionNumbers?: ReadonlyMap<number, number>;
  onSelect: (againstId: number) => void;
  onClose: () => void;
}

export default function ResumeDiffModal({
  diffBase,
  diffAgainstId,
  diffResult,
  diffLoading,
  items,
  versionNumbers,
  onSelect,
  onClose,
}: Props) {
  useLocale();

  /** 「第 N 版 · 标题」；没有版号时就是原标题（不补「第 1 版」）。 */
  const labelOf = (item: ResumeBrief): string => {
    const index = versionNumbers?.get(item.id);
    if (!index) return item.title;
    return `${t("resumes.list.versionLabel", { index })} · ${item.title}`;
  };

  return (
    <Modal
      title={t("resumesPage.diff.title")}
      open={diffBase !== null}
      width="min(880px, calc(100vw - 24px))"
      footer={null}
      // 版本对比内容随简历长度伸缩：限高让超长内容只滚弹窗内部。
      styles={{
        body: { maxHeight: "var(--rf-modal-body-max-h)", overflowY: "auto", overflowX: "hidden" },
      }}
      onCancel={onClose}
    >
      {diffBase && (
        <Space orientation="vertical" style={{ width: "100%" }} size="middle">
          <Space wrap>
            <Typography.Text>{t("resumesPage.diff.baseLabel")}</Typography.Text>
            {/* 长标题缩略时**版号在最前**：先读到"第几版"，再读标题的开头。 */}
            <Typography.Text
              strong
              style={{ maxWidth: 320, display: "inline-block" }}
              ellipsis={{ tooltip: labelOf(diffBase) }}
            >
              {labelOf(diffBase)}
            </Typography.Text>
            <Typography.Text type="secondary">{t("resumesPage.diff.againstLabel")}</Typography.Text>
            <Select
              style={{ minWidth: 240, maxWidth: 360 }}
              placeholder={t("resumesPage.diff.againstPlaceholder")}
              value={diffAgainstId ?? undefined}
              onChange={(value) => onSelect(value)}
              options={items
                .filter((item) => item.id !== diffBase.id)
                .map((item) => ({ value: item.id, label: labelOf(item) }))}
            />
          </Space>
          {diffLoading && <LoadingBlock />}
          {!diffLoading && diffResult && <ResumeFieldDiffView data={diffResult} />}
          {!diffLoading && !diffResult && (
            <Typography.Text type="secondary">{t("resumesPage.diff.emptyHint")}</Typography.Text>
          )}
        </Space>
      )}
    </Modal>
  );
}
