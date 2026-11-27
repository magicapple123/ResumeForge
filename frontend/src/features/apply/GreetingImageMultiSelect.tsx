// SPDX-License-Identifier: Apache-2.0
/**
 * 「本条要发」的配图（R21）：横向缩略图槽 + 共用图片库。
 *
 * ## 三处语义在这里被分开
 *
 * | 区域        | 含义                       | 能做的动作                     |
 * | --------- | ------------------------ | -------------------------- |
 * | 缩略图槽      | **这一条投递要发的图**（最多 4 张）    | 点开灯箱预览、`×` 从这一条移除         |
 * | 空槽        | 没选 = 跟随投递设置里的默认图         | 无（纯说明）                     |
 * | 图片库（折叠）   | 库里的全部候选（`GreetingImageLibrary`） | 勾选 / 取消勾选、上传           |
 *
 * **`×` 不删库**：它只把 id 从这一条的值里摘掉，不调任何删除接口。删库是图片库管理动作，
 * 入口只留在「投递设置 → 附带图片」——在"编辑这一条投递"的语境里放删库按钮，语义是错的
 * （这也是 R21 那条"点不掉、又不敢点"的根源）。库那边按 `mode="multiple"` 渲染，天然没有
 * 删除入口（`GreetingImageLibrary` 里 `allowDelete` 只由 mode 推导）。
 *
 * ## 第 5 张为什么不静默忽略
 *
 * 上限是硬限制（`maxCount` 来自后端）。到顶时「选择图片」按钮直接置灰，并且下方常驻一句
 * 「已达 N 张上限，先移除一张再加」；库里未选中的图也一并置灰。按钮不解释原因等于让用户
 * 反复试，而"点了没反应"会被读成"坏了"。
 */
import { useId, useState } from "react";
import { App } from "antd";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { ApplyGreetingImageOption } from "../../types";
import GreetingImageLibrary, { useGreetingImageItems } from "./GreetingImageLibrary";
import GreetingImageMultiSelectSlots from "./GreetingImageMultiSelectSlots";
import {
  greetingImageLimit,
  removeGreetingImage,
  resolveGreetingImages,
  toggleGreetingImage,
} from "./greetingImageSelection";

export interface GreetingImageMultiSelectProps {
  /** 由 `Form.Item` 注入；也允许直接当受控组件用。 */
  value?: number[] | null;
  onChange?: (next: number[]) => void;
  options: ApplyGreetingImageOption[];
  /** 后端下发的张数上限（`attachments.max_count`）。 */
  maxCount?: number;
  /** 后端下发的单张体积上限（`max_image_bytes`）；缺省时用同源镜像常量。 */
  maxImageBytes?: number;
  disabled?: boolean;
  /** 空槽上那句说明；来自调用方的 placeholder，缺省用通用文案。 */
  placeholder?: string;
  ariaLabel: string;
}

export default function GreetingImageMultiSelect({
  value,
  onChange,
  options,
  maxCount,
  maxImageBytes,
  disabled,
  placeholder,
  ariaLabel,
}: GreetingImageMultiSelectProps) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后这一块停在旧文案。
  useLocale();
  const { message } = App.useApp();
  const noteId = useId();
  const [libraryOpen, setLibraryOpen] = useState(false);
  const { items, add } = useGreetingImageItems(options);

  const selectedIds: number[] = Array.isArray(value) ? value : [];
  const limit = greetingImageLimit(maxCount);
  const resolved = resolveGreetingImages(selectedIds, items);
  const atMax = selectedIds.length >= limit;

  const commit = (next: number[]) => onChange?.(next);

  /**
   * 把这一批**上传成功**的图追加进已选。
   *
   * 一批只提交一次：逐张回调里各自 `commit` 的话，第二次读到的 `value` 还是上传前的旧值
   * （父组件的重渲染赶不上同一 tick），会把前一张覆盖掉。满额时多出来的那几张仍在库里，
   * 只是不进这一条——并明确提示原因，而不是静默少选。
   */
  const handleUploaded = (uploaded: ApplyGreetingImageOption[]): void => {
    add(uploaded);
    let next = selectedIds;
    let blocked = 0;
    for (const option of uploaded) {
      const result = toggleGreetingImage(next, option.id, limit);
      if (result.blocked) blocked += 1;
      else next = result.next;
    }
    if (next !== selectedIds) commit(next);
    if (blocked > 0) message.warning(t("applyQueue.image.maxReached", { count: limit }));
  };

  const handleToggle = (id: number) => {
    const result = toggleGreetingImage(selectedIds, id, limit);
    if (result.blocked) {
      message.warning(t("applyQueue.image.maxReached", { count: limit }));
      return;
    }
    commit(result.next);
  };

  const handleRemove = (id: number) => {
    // 只改这一条的值：**不调用** deleteGreetingImage，图库里那张图仍然在。
    commit(removeGreetingImage(selectedIds, id));
    message.info(t("applyQueue.image.removeOnly"));
  };

  return (
    <GreetingImageLibrary
      mode="multiple"
      items={items}
      selectedIds={selectedIds}
      maxCount={maxCount}
      maxImageBytes={maxImageBytes}
      disabled={disabled}
      open={libraryOpen}
      onOpenChange={setLibraryOpen}
      onToggle={handleToggle}
      onUploaded={handleUploaded}
      emptyText={t("applyQueue.image.libraryEmpty")}
      footerText={t("applyQueue.image.manageInSettings")}
      renderSlots={(openPreview) => (
        <GreetingImageMultiSelectSlots
          ariaLabel={ariaLabel}
          resolved={resolved}
          selectedCount={selectedIds.length}
          limit={limit}
          atMax={atMax}
          disabled={disabled}
          placeholder={placeholder}
          libraryOpen={libraryOpen}
          noteId={noteId}
          openPreview={openPreview}
          onRemove={handleRemove}
          onToggleLibrary={() => setLibraryOpen((previous) => !previous)}
        />
      )}
    />
  );
}
