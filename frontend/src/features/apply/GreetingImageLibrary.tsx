// SPDX-License-Identifier: Apache-2.0
/**
 * 图片库：网格 / 上传 / 粘贴 / 失败托盘 / 灯箱 / 折叠壳，两处配图**共用这一份实现**。
 *
 * ## 为什么要合并（R21 之后剩下的裂缝）
 *
 * 合并前两处各写了一份"库"：设置页是「下拉 + 可删清单」，队列编辑是「缩略图 + 折叠网格」。
 * 于是同一张图在两个地方长得不一样、选中态不一样、上传失败的处理也不一样——用户在设置页
 * 学会的"点一下就是选中"，到队列编辑里要重新学一遍。
 *
 * ## `allowDelete` 只由 `mode` 推导，不给开关
 *
 * 删库是图片库**管理**动作，只在「投递设置」成立。队列编辑里出现垃圾桶正是 R21 的病根
 * （"这张图点了会不会把库删了"）。所以这里直接写死 `mode === "single"`，调用方没有第二个
 * 参数可以传——比在每个调用点各写一遍 `canDelete={false}` 更难写错。
 *
 * ## 槽区为什么由调用方渲染
 *
 * 单选是 1 个槽（默认图），多选是 1..4 个槽（这一条要发的图），两者的空槽语义也不同
 * （"跟随默认" vs "还没选默认图"）。把这部分留在调用方，库只负责"图库里有什么、怎么管"；
 * 灯箱仍收在库里，调用方通过 `renderSlots` 拿到 `openPreview`，两处共用同一盏灯。
 */
import { DeleteOutlined, UploadOutlined } from "@ant-design/icons";
import { App, Button, Collapse, Typography, Upload } from "antd";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { deleteGreetingImage } from "../../api/applyExtras";
import { userFileRawUrl } from "../../api/userFiles";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { ApplyGreetingImageOption } from "../../types";
import { formatBytes } from "../../utils/format";
import GreetingImageLightbox, { type GreetingImagePreviewTarget } from "./GreetingImageLightbox";
import { greetingImageLimit, greetingImageSignature } from "./greetingImageSelection";
import { useGreetingImagePaste, useGreetingImageUpload } from "./useGreetingImageUpload";
import "./greetingImages.css";

const LIBRARY_KEY = "library";

/** 托盘里一条失败记录：文件本体留着才能重试，`reason` 是已本地化的整句。 */
interface GreetingImageFailure {
  id: number;
  file: File;
  reason: string;
}

/**
 * 选项的本地镜像：父组件每次渲染都可能新建数组，而上传 / 删除要留住"刚变的那一份"。
 *
 * 按签名判断"真的变了"再灌一次，避免 `setState` → 重渲染的死循环；`add` / `drop` 只动
 * 本地副本，父组件的接口数据仍然只以服务端回包为准。
 */
export function useGreetingImageItems(options: readonly ApplyGreetingImageOption[]) {
  const signature = greetingImageSignature(options);
  const [items, setItems] = useState<ApplyGreetingImageOption[]>([...options]);
  const [sourceSignature, setSourceSignature] = useState(signature);
  if (signature !== sourceSignature) {
    setSourceSignature(signature);
    setItems([...options]);
  }

  const add = useCallback((added: readonly ApplyGreetingImageOption[]) => {
    setItems((previous) => {
      const known = new Set(previous.map((item) => item.id));
      const fresh = added.filter((item) => !known.has(item.id));
      return fresh.length === 0 ? previous : [...previous, ...fresh];
    });
  }, []);

  const drop = useCallback((id: number) => {
    setItems((previous) => previous.filter((item) => item.id !== id));
  }, []);

  return { items, add, drop };
}

export interface GreetingImageLibraryProps {
  /** 只决定"能不能删库"与"有没有张数上限"，不给第二个开关。 */
  mode: "single" | "multiple";
  /** 库里全部候选（含本次会话刚上传的）。 */
  items: readonly ApplyGreetingImageOption[];
  /** 当前已选中的 id：两处都按数组传，单选最多一个。 */
  selectedIds: readonly number[];
  /** 张数上限（只对多选有意义，单选忽略）。 */
  maxCount?: number;
  maxImageBytes?: number;
  disabled?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 点库里的一张：勾选 / 取消勾选（上限与语义由调用方决定）。 */
  onToggle: (id: number) => void;
  /** 一批上传成功的图；调用方决定"追加到这一条"还是"直接选它并落本地镜像"。 */
  onUploaded: (uploaded: ApplyGreetingImageOption[]) => void;
  /** 删库成功后回传 id（`mode="single"` 之外不会发生）。 */
  onDeleted?: (id: number) => void;
  /** 库为空时的说明。 */
  emptyText: string;
  /** 折叠区底部的边界说明：「这里能删 / 这里不能删」。 */
  footerText: string;
  /** 槽区：调用方渲染，`openPreview` 用来开库里那盏灯箱。 */
  renderSlots?: (openPreview: (target: GreetingImagePreviewTarget) => void) => ReactNode;
}

export default function GreetingImageLibrary({
  mode,
  items,
  selectedIds,
  maxCount,
  maxImageBytes,
  disabled,
  open,
  onOpenChange,
  onToggle,
  onUploaded,
  onDeleted,
  emptyText,
  footerText,
  renderSlots,
}: GreetingImageLibraryProps) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后这一块停在旧文案。
  useLocale();
  const { message } = App.useApp();
  const [preview, setPreview] = useState<GreetingImagePreviewTarget | null>(null);
  // 失败的那张留在托盘里可重试：`File` 对象还能再读一次，没必要让用户重选。
  const [failures, setFailures] = useState<GreetingImageFailure[]>([]);
  const failureSeq = useRef(0);
  // antd 的 `multiple` 会对每个文件各调一次 `beforeUpload`；串成一条链，保证提示顺序与
  // 用户选择顺序一致，同时避免同一批文件并发挤爆后端。
  const uploadChain = useRef<Promise<void>>(Promise.resolve());

  // 硬约束：能不能删库只由 mode 推导，调用方没有第二个开关可以传。
  const allowDelete = mode === "single";
  const limit = greetingImageLimit(maxCount);
  const atMax = mode === "multiple" && selectedIds.length >= limit;

  const { uploading, uploadMany } = useGreetingImageUpload(() => undefined, maxImageBytes);

  /** 一次上传的收尾：成功的交给调用方，失败的进托盘等重试。 */
  const runUpload = async (files: File[]): Promise<void> => {
    const outcomes = await uploadMany(files);
    const uploaded = outcomes.flatMap((item) => (item.option ? [item.option] : []));
    if (uploaded.length > 0) onUploaded(uploaded);
    const failed = outcomes.filter((item) => item.option === null);
    if (failed.length === 0) return;
    setFailures((previous) => [
      ...previous,
      ...failed.map((item) => {
        failureSeq.current += 1;
        return { id: failureSeq.current, file: item.file, reason: item.reason ?? "" };
      }),
    ]);
  };

  const enqueue = (files: File[]): void => {
    uploadChain.current = uploadChain.current.then(() => runUpload(files)).then(() => undefined);
  };

  // 粘贴与「选择文件」走同一个 `runUpload`：校验、体积上限、逐张回报都只有一份实现。
  useGreetingImagePaste((files) => enqueue(files), !disabled);

  const retryFailure = async (failure: GreetingImageFailure): Promise<void> => {
    // 重试不走 `runUpload`：失败时要把原因**换掉**，而不是在托盘里再叠一条同样的记录。
    const [outcome] = await uploadMany([failure.file]);
    if (!outcome) return;
    if (outcome.option) {
      onUploaded([outcome.option]);
      setFailures((previous) => previous.filter((item) => item.id !== failure.id));
      return;
    }
    setFailures((previous) =>
      previous.map((item) =>
        item.id === failure.id ? { ...item, reason: outcome.reason ?? item.reason } : item,
      ),
    );
  };

  const dismissFailure = (id: number): void => {
    setFailures((previous) => previous.filter((item) => item.id !== id));
  };

  const handleDelete = async (item: ApplyGreetingImageOption): Promise<void> => {
    if (!allowDelete) return;
    try {
      await deleteGreetingImage(item.id);
      onDeleted?.(item.id);
      message.success(t("applyQueue.image.deleted"));
    } catch (error) {
      // 409 的文案由后端给（说清是哪一处还在引用），原样展示比"删除失败"更有用。
      message.error(error instanceof Error ? error.message : t("applyQueue.image.deleteFailed"));
    }
  };

  const libraryLabel = (
    <span className="rf-greeting-library-label">
      <span className="rf-greeting-library-title">{t("applyQueue.image.library")}</span>
      <span className="rf-greeting-library-count">
        {t("applyQueue.image.librarySummary", {
          total: items.length,
          count: selectedIds.length,
        })}
      </span>
    </span>
  );

  return (
    <div className="rf-greeting-picker">
      {renderSlots?.(setPreview)}

      {/* 失败托盘放在折叠区**外面**：粘贴时图片库可能是收起的，失败原因必须一眼看得见，
          且每张都带重试——重选一次文件比"再粘一遍"更麻烦。 */}
      {failures.length > 0 && (
        <div className="rf-greeting-failures" role="status" aria-live="polite">
          <p className="rf-greeting-image-note rf-greeting-image-note-warn">
            {t("applyQueue.image.failedTray")}
          </p>
          {failures.map((failure) => (
            <div className="rf-greeting-failure" key={failure.id}>
              <span className="rf-greeting-failure-name" title={failure.file.name}>
                {failure.file.name}
              </span>
              <span className="rf-greeting-failure-reason">{failure.reason}</span>
              <Button size="small" onClick={() => void retryFailure(failure)} disabled={disabled}>
                {t("applyQueue.image.retry")}
              </Button>
              <Button
                size="small"
                type="text"
                onClick={() => dismissFailure(failure.id)}
                aria-label={t("applyQueue.image.dismissFailureAria", { name: failure.file.name })}
              >
                {t("applyQueue.image.dismissFailure")}
              </Button>
            </div>
          ))}
        </div>
      )}

      <Collapse
        className="rf-greeting-library"
        activeKey={open ? [LIBRARY_KEY] : []}
        onChange={(keys) => {
          const next = Array.isArray(keys) ? keys : [keys];
          onOpenChange(next.includes(LIBRARY_KEY));
        }}
        items={[
          {
            key: LIBRARY_KEY,
            label: libraryLabel,
            children: (
              <div className="rf-greeting-library-body">
                <div className="rf-greeting-library-actions">
                  {/* `accept` 只是让对话框默认筛图片；真正的判定在 `runUpload` 里按
                      MIME + 扩展名 + 体积逐张做，粘贴走的是同一条路。 */}
                  <Upload
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    multiple
                    showUploadList={false}
                    disabled={disabled || uploading}
                    beforeUpload={(file) => {
                      enqueue([file as File]);
                      return Upload.LIST_IGNORE;
                    }}
                  >
                    <Button
                      size="small"
                      icon={<UploadOutlined />}
                      loading={uploading}
                      disabled={disabled}
                    >
                      {t("applyQueue.image.upload")}
                    </Button>
                  </Upload>
                  <span className="rf-greeting-library-paste-hint">
                    {t("applyQueue.image.pasteHint")}
                  </span>
                </div>
                {items.length === 0 ? (
                  <p className="rf-greeting-image-note">{emptyText}</p>
                ) : (
                  <div className="rf-greeting-library-grid">
                    {items.map((item) => {
                      const selected = selectedIds.includes(item.id);
                      const blocked = atMax && !selected;
                      const label = t("applyQueue.image.toggleAria", {
                        name: item.name,
                        size: formatBytes(item.size_bytes),
                      });
                      return (
                        <div className="rf-greeting-thumb-item" key={item.id}>
                          <button
                            type="button"
                            className={`rf-greeting-thumb${selected ? " is-selected" : ""}`}
                            aria-pressed={selected}
                            disabled={disabled || blocked}
                            title={
                              blocked ? t("applyQueue.image.maxReached", { count: limit }) : label
                            }
                            aria-label={label}
                            onClick={() => onToggle(item.id)}
                          >
                            <img src={userFileRawUrl(item.id)} alt="" loading="lazy" />
                            {selected && (
                              <span className="rf-greeting-thumb-check" aria-hidden="true">
                                ✓
                              </span>
                            )}
                            {/* 多选里"使用中"标在图上是提示；单选里改在缩略图旁边写一句，
                                因为那里同时要放删除按钮，两者叠在 64px 里会互相压住。 */}
                            {!allowDelete && !item.deletable && (
                              <span className="rf-greeting-thumb-used">
                                {t("applyQueue.image.inUse")}
                              </span>
                            )}
                            <span className="rf-greeting-thumb-name">{item.name}</span>
                          </button>
                          {allowDelete &&
                            (item.deletable ? (
                              <Button
                                size="small"
                                type="text"
                                danger
                                disabled={disabled}
                                icon={<DeleteOutlined />}
                                aria-label={t("applyQueue.image.deleteAria", { name: item.name })}
                                onClick={() => void handleDelete(item)}
                              />
                            ) : (
                              <Typography.Text type="secondary" className="rf-greeting-thumb-inuse">
                                {t("applyQueue.image.inUse")}
                              </Typography.Text>
                            ))}
                        </div>
                      );
                    })}
                  </div>
                )}
                {/* 边界写在界面上：这里能不能删，取决于 mode，不取决于用户猜。 */}
                <p className="rf-greeting-image-note">{footerText}</p>
              </div>
            ),
          },
        ]}
      />

      <GreetingImageLightbox image={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
