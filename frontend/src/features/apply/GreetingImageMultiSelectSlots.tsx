// SPDX-License-Identifier: Apache-2.0
/**
 * 多选配图的槽区（「本条要发」）：跟随默认空槽 / 已选缩略图槽 / 「选择图片」入口 + 到顶说明。
 *
 * 从 `GreetingImageMultiSelect` 抽出：库本身（上传 / 勾选 / 失败托盘 / 灯箱）在
 * `GreetingImageLibrary`，这里只画"这一条投递要发的那几张"。
 *
 * 槽里的 `×` 只从这一条移除，**不删库**；本组件不渲染任何删除文件的入口。
 */
import { userFileRawUrl } from "../../api/userFiles";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { ApplyGreetingImageOption } from "../../types";
import type { GreetingImagePreviewTarget } from "./GreetingImageLightbox";

export interface GreetingImageMultiSelectSlotsProps {
  ariaLabel: string;
  /** 已选 id 还原出的选项（保持挑选顺序）。 */
  resolved: ApplyGreetingImageOption[];
  /** 已选张数（含库里已不存在、被跳过的 id）。 */
  selectedCount: number;
  limit: number;
  atMax: boolean;
  disabled?: boolean;
  placeholder?: string;
  libraryOpen: boolean;
  /** 到顶说明的 `aria-describedby` 锚点。 */
  noteId: string;
  openPreview: (target: GreetingImagePreviewTarget) => void;
  /** 只从这一条移除（不调删除接口）。 */
  onRemove: (id: number) => void;
  onToggleLibrary: () => void;
}

export default function GreetingImageMultiSelectSlots({
  ariaLabel,
  resolved,
  selectedCount,
  limit,
  atMax,
  disabled,
  placeholder,
  libraryOpen,
  noteId,
  openPreview,
  onRemove,
  onToggleLibrary,
}: GreetingImageMultiSelectSlotsProps) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后这一块停在旧文案。
  useLocale();

  return (
    <div role="group" aria-label={ariaLabel}>
      <div className="rf-greeting-slots">
        {selectedCount === 0 && (
          // 没选任何图 ≠ 不发图：这时这条投递用的是投递设置里的默认图。
          <div className="rf-greeting-slot rf-greeting-slot-follow">
            <span className="rf-greeting-slot-follow-title">
              {t("applyQueue.image.followDefault")}
            </span>
            <span className="rf-greeting-slot-follow-hint">
              {placeholder ?? t("applyQueue.image.editorPlaceholder")}
            </span>
          </div>
        )}
        {resolved.map((item) => (
          <div className="rf-greeting-slot" key={item.id}>
            <button
              type="button"
              className="rf-greeting-slot-preview"
              onClick={() => openPreview(item)}
              // 文件名只做 tooltip / 读屏名：缩略图槽里再排一行文件名只会把"垃圾键"搬个位置。
              title={item.name}
              aria-label={t("applyQueue.image.previewAria", { name: item.name })}
            >
              <img src={userFileRawUrl(item.id)} alt="" loading="lazy" />
            </button>
            <button
              type="button"
              className="rf-greeting-slot-remove"
              onClick={() => onRemove(item.id)}
              disabled={disabled}
              aria-label={t("applyQueue.image.removeAria", { name: item.name })}
            >
              ×
            </button>
          </div>
        ))}
        <button
          type="button"
          className="rf-greeting-slot rf-greeting-slot-add"
          onClick={onToggleLibrary}
          disabled={disabled || atMax}
          aria-expanded={libraryOpen}
          aria-describedby={atMax ? noteId : undefined}
          aria-label={t("applyQueue.image.addTileAria", {
            count: selectedCount,
            max: limit,
          })}
        >
          <span className="rf-greeting-slot-add-icon" aria-hidden="true">
            +
          </span>
          <span className="rf-greeting-slot-add-text">{t("applyQueue.image.addTile")}</span>
          <span className="rf-greeting-slot-add-count">{`${selectedCount} / ${limit}`}</span>
        </button>
      </div>

      {atMax && (
        // `role="status"`：到顶这件事要能被读屏念出来，而不是只有颜色变灰。
        <p className="rf-greeting-image-note rf-greeting-image-note-warn" id={noteId} role="status">
          {t("applyQueue.image.maxReached", { count: limit })}
        </p>
      )}
      <p className="rf-greeting-image-note">{t("applyQueue.image.removeOnlyHint")}</p>
    </div>
  );
}
