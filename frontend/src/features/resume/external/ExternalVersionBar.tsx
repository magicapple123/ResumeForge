// SPDX-License-Identifier: Apache-2.0
/**
 * 「原件」页的版本条（#15）：先回答"这一页是哪一版"，再说"最初那份去哪看"。
 *
 * ## 为什么不是把页签改名
 *
 * 「原件」这个名字要跟「导出原件」对得上，改名会牵动一批既有文案。歧义的真因不是名字，
 * 而是**默认态没有任何版本标识**：改字会把新字写进新版本，所以这一页显示的一直是
 * "改过的当前版本"，页头那句"原件始终保留"又紧挨着页签名，读起来像"这页是最初的"。
 * 补一条版本条比改名便宜得多，也不影响"查看修改后的原件"这个入口的语义。
 *
 * ## 为什么懒加载
 *
 * 历史版本列表要么走一次网络请求，要么在首屏就多付一次。这里只在用户**真的点**
 * 「查看最初上传的版本」时才去取——不点的人不付这个成本，而点的人本来就在等一个跳转。
 *
 * ## #13 的联动位
 *
 * 体检异常的「可能已损坏」标记由调用方以 `health` 传进来（L1 在历史版本列表、
 * L2 在编辑页的块清单，两处都不属于这条纯展示的条）。正常时不传，**不预留宽度**，
 * 否则每条简历都会有一块莫名其妙的空白。
 */
import { Button, Space, Tag, Typography } from "antd";
import { useCallback, useState } from "react";
import type { ReactNode } from "react";
import { listExternalResumeRevisions } from "../../../api/externalResumes";
import type { ExternalResumeDetail } from "../../../api/externalResumes";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { formatDateTime } from "../../../utils/format";
import { revisionSourceKey } from "./blockGeometry";
import { pickFirstUploaded, versionLabelKey } from "./revisionLabels";
import type { VersionPick } from "./revisionLabels";

export interface ExternalVersionBarProps {
  record: ExternalResumeDetail;
  /** 选中一版后由弹层接管（与历史版本行的「预览」走同一条路：原件、文本、提示条一起切）。 */
  onViewRevision: (revision: VersionPick) => void;
  /** #13 体检判定异常时的「可能已损坏」标记；正常时传 `null` / 不传。 */
  health?: ReactNode;
  /**
   * 历史版本实验开关是否开启（Q4-C）。关闭时隐藏「查看最初上传的版本」入口，
   * 不删除任何历史版本数据；版本条本身（当前版本标识）照常显示。
   */
  showRevisionEntry?: boolean;
}

/**
 * 哪些来源才挂 chip：`upload` 不挂——标签本身已经说的是「最初上传的版本」，再挂一个
 * 「上传」是同一句话说两遍；未知来源挂一个「其它来源」也只是噪音。
 */
const CHIP_SOURCES: ReadonlySet<string> = new Set(["edit", "restore", "recognize"]);

/**
 * 口径函数在 `./revisionLabels`（纯模块，可脱离 React 断言）：组件文件只导出组件，
 * 免得触发 `react-refresh/only-export-components`。
 */

export function ExternalVersionBar({
  record,
  onViewRevision,
  health = null,
  showRevisionEntry = true,
}: ExternalVersionBarProps) {
  useLocale();
  const source = record.current_source ?? "";
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  /**
   * 是否已回退到"最早可用版本"（决定按钮文案）。带上记录 id：换一份简历天然失效，
   * 不需要在 effect 里清状态（那会多一轮渲染）。
   */
  const [fallback, setFallback] = useState<{ id: number; earliest: boolean } | null>(null);
  const fellBack = fallback !== null && fallback.id === record.id && fallback.earliest;

  const viewUploaded = useCallback(() => {
    setLoading(true);
    setFailed(false);
    void listExternalResumeRevisions(record.id)
      .then((result) => {
        const picked = pickFirstUploaded(result.items ?? []);
        if (picked.revision === null) {
          // 连一条历史版本都没有：不跳到空白页，就说清楚没能读到。
          setFailed(true);
          return;
        }
        setFallback({ id: record.id, earliest: picked.fellBack });
        // 只交出 `VersionPick` 的三个字段：弹层的 `setViewState` 不需要历史行的其余结构。
        onViewRevision({
          id: picked.revision.id,
          created_at: picked.revision.created_at,
          source: picked.revision.source,
        });
      })
      .catch(() => {
        setFailed(true);
      })
      .finally(() => {
        setLoading(false);
      });
  }, [record.id, onViewRevision]);

  const buttonLabel = fellBack
    ? t("externalEdit.versionBar.viewEarliest")
    : t("externalEdit.versionBar.viewUploaded");

  return (
    <div className="rf-ext-version-bar" data-testid="external-version-bar">
      <Space size={8} wrap>
        <Typography.Text strong data-testid="external-version-label">
          {t(versionLabelKey(source))}
        </Typography.Text>
        {CHIP_SOURCES.has(source) ? (
          <Tag className="rf-ext-version-chip" data-testid="external-version-source">
            {t(revisionSourceKey(source))}
          </Tag>
        ) : null}
        <Typography.Text type="secondary" data-testid="external-version-saved-at">
          {t("externalEdit.versionBar.savedAt", { time: formatDateTime(record.updated_at) })}
        </Typography.Text>
        {health === null ? null : (
          <span className="rf-ext-version-health" data-testid="external-version-health">
            {health}
          </span>
        )}
      </Space>
      <Space size={8} wrap>
        {failed ? (
          <Typography.Text type="danger" data-testid="external-version-failed">
            {t("externalEdit.versionBar.viewFailed")}
          </Typography.Text>
        ) : null}
        {showRevisionEntry && source !== "upload" ? (
          <Button
            size="small"
            type="link"
            loading={loading}
            data-testid="external-version-view-uploaded"
            onClick={viewUploaded}
          >
            {buttonLabel}
          </Button>
        ) : null}
      </Space>
    </div>
  );
}

export default ExternalVersionBar;
