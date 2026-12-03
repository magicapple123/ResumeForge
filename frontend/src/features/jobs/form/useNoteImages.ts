// SPDX-License-Identifier: Apache-2.0
/**
 * 备注图片的读写账（#16）。从 `JobFormModal` 抽出来只为守住 500 行预算，
 * 行为与搬出前逐字一致：
 *
 * - `images` 是渲染用的一份；`ref` 是保存时要读到的最新一份（同一 tick 里 state 还没刷新）；
 * - `pending` 是"已占名额、还在读盘"的张数——读盘是异步的，等读完再计数会让连续两次
 *   粘贴各自看到"还没满"，最后落成 3 张；
 * - `session` 是这次弹窗会话的代号：新建/编辑切换后，上一次会话晚到的读盘结果必须丢弃，
 *   否则新建窗口里会冒出一张属于上一条岗位的截图。
 */
import { useCallback, useRef, useState } from "react";

import { readAsDataUrl } from "../../../utils/attachments";
import { MAX_NOTE_IMAGE_BYTES, MAX_NOTE_IMAGES, NOTE_IMAGE_MIME_TYPES } from "./noteImageLimits";

export interface NoteImagesController {
  images: string[];
  /** 已占名额但还在读盘的张数（用于"处理中"提示与剩余额度）。 */
  pendingCount: number;
  /** 保存前等所有读盘落地（含失败），避免"刚贴完就保存"漏图。 */
  waitForReads: () => Promise<void>;
  /** 换一次弹窗会话：作废上一会话没读完的图，并把 `initial` 铺进来。 */
  beginSession: (initial: string[]) => void;
  addImages: (incoming: File[]) => void;
  removeImage: (index: number) => void;
  /** 当前值（保存用）：state 可能还没刷新，必须读 ref。 */
  current: () => string[];
}

export function useNoteImages(
  onReject: (key: "type" | "tooLarge" | "limit" | "readFailed", count?: number) => void,
): NoteImagesController {
  const [images, setImages] = useState<string[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const imagesRef = useRef<string[]>([]);
  const pending = useRef(0);
  const session = useRef(0);
  const reads = useRef<Set<Promise<void>>>(new Set());

  const apply = useCallback((updater: (current: string[]) => string[]) => {
    const next = updater(imagesRef.current);
    imagesRef.current = next;
    setImages(next);
  }, []);

  const beginSession = useCallback(
    (initial: string[]) => {
      session.current += 1;
      pending.current = 0;
      reads.current.clear();
      setPendingCount(0);
      apply(() => initial);
    },
    [apply],
  );

  const addImages = useCallback(
    (incoming: File[]) => {
      if (incoming.length === 0) return;
      const currentSession = session.current;
      for (const file of incoming) {
        if (!NOTE_IMAGE_MIME_TYPES.includes(file.type as (typeof NOTE_IMAGE_MIME_TYPES)[number])) {
          onReject("type");
          continue;
        }
        if (file.size > MAX_NOTE_IMAGE_BYTES) {
          onReject("tooLarge");
          continue;
        }
        if (imagesRef.current.length + pending.current >= MAX_NOTE_IMAGES) {
          // 后面的文件同样会超限：只提示一次，不逐张刷屏。
          onReject("limit", MAX_NOTE_IMAGES);
          break;
        }
        pending.current += 1;
        setPendingCount(pending.current);
        const task: Promise<void> = readAsDataUrl(file)
          .then((dataUrl) => {
            if (session.current !== currentSession) return;
            // 双保险：占位已被别处消耗（例如用户先删了图再发生竞态）时不再越界追加。
            if (imagesRef.current.length >= MAX_NOTE_IMAGES) return;
            apply((current) => [...current, dataUrl]);
          })
          .catch(() => {
            if (session.current === currentSession) onReject("readFailed");
          })
          .finally(() => {
            reads.current.delete(task);
            if (session.current !== currentSession) return;
            pending.current = Math.max(0, pending.current - 1);
            setPendingCount(pending.current);
          });
        reads.current.add(task);
      }
    },
    [apply, onReject],
  );

  const removeImage = useCallback(
    (index: number) => {
      apply((current) => current.filter((_, position) => position !== index));
    },
    [apply],
  );

  const waitForReads = useCallback(async () => {
    if (reads.current.size === 0) return;
    await Promise.allSettled([...reads.current]);
  }, []);

  return {
    images,
    pendingCount,
    waitForReads,
    beginSession,
    addImages,
    removeImage,
    current: () => imagesRef.current,
  };
}
