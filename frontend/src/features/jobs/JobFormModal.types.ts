// SPDX-License-Identifier: Apache-2.0
/** JobFormModal 的对外契约类型。抽出来只为把组件文件压回 500 行预算。 */
import type { Job, JobPayload, JobRecognitionSource } from "../../types";

export type RecognitionInputKind = "text" | "image" | "document";

export interface JobFormModalProps {
  open: boolean;
  /** 传入岗位表示编辑，null 表示新增 */
  initial: Job | null;
  /** 从备选岗位导入时预填的招聘原文（只用于新增）。 */
  presetRawText?: string;
  /**
   * 从备选岗位导入时预填的**结构化字段**（只用于新增）。
   *
   * 与 ``presetRawText`` 并存而不是取而代之：手工粘贴的候选只有原文，**采集来的候选恰恰相反**
   * ——它的内容在 ``description`` / ``requirements`` / ``location`` 这些列里，``raw_text`` 是空的。
   * 只填原文那一条路的话，从备选岗位导入一条采集来的岗位会打开一个**全空的表单**，
   * 用户看到的就是"导入进来什么都没有"。
   */
  presetJob?: Partial<JobPayload>;
  /** 从备选岗位导入时的来源标注；不填则按识别输入自动判定。 */
  presetSource?: JobRecognitionSource;
  onClose: () => void;
  /** 保存成功回调；新建时带上新岗位 id（备选岗位导入用它标记） 。 */
  onSaved: (jobId?: number) => void;
}
