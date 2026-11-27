// SPDX-License-Identifier: Apache-2.0
/**
 * 配图单选（「投递设置 → 附带图片」的默认图）：一个缩略图槽 + 同一份图片库。
 *
 * ## 为什么不再是下拉框
 *
 * 下拉框只能看到文件名，而"默认图"是一张**图**：用户要确认的是"发出去的是不是这张脸/这张图"，
 * 不是"名字对不对"。改成缩略图后，这里的选中态与队列编辑里完全一致（同一个库、同一条
 * `is-selected` 样式），两处不用再学两套。
 *
 * ## 删除入口只在 `mode="single"`
 *
 * 设置页就是图片库的管理位置，删库是这里的正当动作——但"能不能删"不在这个文件里判断，
 * 而是 `GreetingImageLibrary` 按 `mode` 推导（`allowDelete = mode === "single"`）。这样
 * 队列编辑那边**不可能**因为漏传一个开关而长出垃圾桶。
 *
 * 可删性仍由后端 `deletable` 决定（全局默认 / 队列行 / 投递审计任一引用即不可删）：
 * 前端重算引用关系必然与后端漂移，而漂移的表现是"界面给了按钮、后端回 409"。
 */
import { useState } from "react";
import { userFileRawUrl } from "../../api/userFiles";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { ApplyGreetingImageOption } from "../../types";
import GreetingImageLibrary, { useGreetingImageItems } from "./GreetingImageLibrary";

export interface GreetingImageSingleSelectProps {
  /** 由 `Form.Item` 注入；也允许直接当受控组件用。 */
  value?: number | null;
  onChange?: (next: number | null) => void;
  options: ApplyGreetingImageOption[];
  /** 后端下发的单张体积上限（`max_image_bytes`）；缺省时用同源镜像常量。 */
  maxImageBytes?: number;
  disabled?: boolean;
  placeholder?: string;
  ariaLabel: string;
}

export default function GreetingImageSingleSelect({
  value,
  onChange,
  options,
  maxImageBytes,
  disabled,
  placeholder,
  ariaLabel,
}: GreetingImageSingleSelectProps) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后这一块停在旧文案。
  useLocale();
  const { items, add, drop } = useGreetingImageItems(options);
  // 设置页默认展开：这里就是图片库的管理位置，收起反而让"删除 / 换一张"多一步。
  const [libraryOpen, setLibraryOpen] = useState(true);

  const selectedId = typeof value === "number" ? value : null;
  const selected = items.find((item) => item.id === selectedId) ?? null;

  const commit = (next: number | null) => onChange?.(next);

  // 单选模式：上传成功直接选它——用户刚放进去的那张就是要用的那张（一次传多张时取最后一张）。
  const handleUploaded = (uploaded: ApplyGreetingImageOption[]): void => {
    add(uploaded);
    const last = uploaded[uploaded.length - 1];
    if (last) commit(last.id);
  };

  const handleToggle = (id: number): void => {
    commit(selectedId === id ? null : id);
  };

  const handleDeleted = (id: number): void => {
    drop(id);
    if (selectedId === id) commit(null);
  };

  return (
    <GreetingImageLibrary
      mode="single"
      items={items}
      selectedIds={selectedId === null ? [] : [selectedId]}
      maxImageBytes={maxImageBytes}
      disabled={disabled}
      open={libraryOpen}
      onOpenChange={setLibraryOpen}
      onToggle={handleToggle}
      onUploaded={handleUploaded}
      onDeleted={handleDeleted}
      emptyText={t("applyQueue.image.libraryEmpty")}
      footerText={t("applySettings.image.libraryHint")}
      renderSlots={(openPreview) => (
        <div className="rf-greeting-slots" role="group" aria-label={ariaLabel}>
          {selected ? (
            <div className="rf-greeting-slot">
              <button
                type="button"
                className="rf-greeting-slot-preview"
                onClick={() => openPreview(selected)}
                title={selected.name}
                aria-label={t("applyQueue.image.previewAria", { name: selected.name })}
              >
                <img src={userFileRawUrl(selected.id)} alt="" loading="lazy" />
              </button>
              <button
                type="button"
                className="rf-greeting-slot-remove"
                onClick={() => commit(null)}
                disabled={disabled}
                // 这里的 × 只是"取消默认图"，文件还在库里——文案必须说清，否则会被当成删库。
                aria-label={t("applySettings.image.clearAria", { name: selected.name })}
              >
                ×
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="rf-greeting-slot rf-greeting-slot-add"
              onClick={() => setLibraryOpen(true)}
              disabled={disabled}
              aria-expanded={libraryOpen}
              aria-label={placeholder ?? t("applySettings.image.pickPlaceholder")}
            >
              <span className="rf-greeting-slot-add-icon" aria-hidden="true">
                +
              </span>
              <span className="rf-greeting-slot-add-text">
                {t("applySettings.image.slotEmpty")}
              </span>
            </button>
          )}
        </div>
      )}
    />
  );
}
