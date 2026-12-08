// SPDX-License-Identifier: Apache-2.0
/**
 * 一个大字段的条目渲染（F6）：单例分区只有一块值，多条分区有稳定条目列表。
 *
 * - 单例（basic_info / summary）：绝不渲染「添加一条」，服务端也只会有一条；
 * - 多条：条目以 entry_key（entry_id 或新建临时键）做 React key，顺序来自表单数组，
 *   拖拽/上移下移都走 Form.List 的 move；删除是软删（可撤销），由页面发请求；
 * - 空态：查看态且本分区没有有效值时显示，主按钮直接进入编辑（禁方位词指路）；
 * - 字段输入与隐藏/恢复逻辑在 ProfileFieldInputs。
 */
import { Button, Form, Input, Tooltip } from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  HolderOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import { useMemo } from "react";
import { EmptyWatermark } from "../../../components/common/EmptyState";
import { RowContextMenu } from "../../../components/common/RowActions";
import type { RowMenuItem } from "../../../components/common/rowActionMenu";
import { useProfileItemListDrag } from "../fields/useProfileItemListDrag";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import ProfileFieldInputs from "./ProfileFieldInputs";
import { makeTempEntryKey } from "./tempEntryKey";
import type { FieldOut, ProfileEntryDraft, SectionOut } from "./types";

interface Props {
  section: SectionOut;
  editing: boolean;
  saving: boolean;
  entryLimit: number;
  singleLineMax: number;
  multiLineMax: number;
  onRequestEdit: () => void;
  onAddEntry: (sectionKey: string) => void;
  onRemoveEntry: (sectionKey: string, entryKey: string, title: string) => void;
  onSetPreference: (field: FieldOut, patch: { hidden?: boolean }) => void;
  onOpenGuide: () => void;
}

/**
 * 条目标题：**只作为"第几条"的识别锚点**（2026-10-28 用户反馈 #6）。
 *
 * - **自建板块**：按条目在当前板块里的顺序显示纯序号 1/2/3，**不跟随字段内容**。
 *   此前这里取"第一个有值的单行字段"，于是用户输入的单行文本（如「法国色色」）被当成
 *   条目名显示，看起来像数据串到了标题上；卡片内部字段标签已经足够说明内容是什么。
 * - **系统板块**：仍取第一个有值的单行字段（公司 / 学校 / 项目名）——那是用户真正的
 *   识别锚点，改成序号反而更难分辨两条经历。
 *
 * 序号按 **当前顺序** 现算（不落库）：上移/下移/拖拽之后序号自动跟着位置走。
 */
function entryTitle(
  section: SectionOut,
  entry: ProfileEntryDraft | undefined,
  index: number,
): string {
  if (!section.is_builtin) return String(index + 1);
  if (!entry) return t("profileLibrary.entry.untitled", { index: index + 1 });
  const text = (fieldId: string) => String(entry.values?.[fieldId] ?? "").trim();
  const first = section.fields.find((field) => field.field_type === "single_line");
  const value = first ? text(first.field_id) : "";
  if (value) return value;
  const any = section.fields.find(
    (field) => field.field_type === "single_line" && text(field.field_id) !== "",
  );
  if (any) return text(any.field_id);
  return t("profileLibrary.entry.untitled", { index: index + 1 });
}

function hasAnyValue(section: SectionOut, entries: ProfileEntryDraft[] | undefined): boolean {
  if (!entries || entries.length === 0) return false;
  return entries.some((entry) =>
    section.fields.some(
      (field) =>
        field.field_type !== "photo" && String(entry.values?.[field.field_id] ?? "").trim() !== "",
    ),
  );
}

export default function ProfileEntrySection(props: Props) {
  useLocale();
  const {
    section,
    editing,
    saving,
    entryLimit,
    singleLineMax,
    multiLineMax,
    onRequestEdit,
    onAddEntry,
    onRemoveEntry,
    onSetPreference,
    onOpenGuide,
  } = props;
  const disabled = !editing || saving;
  const form = Form.useFormInstance();
  const watched = Form.useWatch(["sections", section.key], form) as ProfileEntryDraft[] | undefined;
  const entries = watched ?? [];

  /**
   * 分区空态是**横向单行**（条目 29）：`[24px 水印] 一句文案 …… [添加一条] [查看填写规则]`。
   *
   * 此前用 `EmptyState inline`（48px 插图 + 两行文案 + 一行按钮的纵向三层），每块空态
   * 160–200px，四个空分区叠起来就是一大片空白。水印不能整个去掉——"这里确实是空的"的
   * 信号会一起消失，所以缩到 24px 保留。
   *
   * 不用 `description` + `actionLabel`：文案合并成一个 i18n 键（英文语序不同，前端拼接
   * 拼不出通顺句子），按钮组留在同一行且右对齐（居中会和左对齐文案形成两个视觉重心）。
   */
  const emptyState = (multi: boolean) => (
    <div className="profile-entry-empty">
      <span className="profile-entry-empty-watermark">
        <EmptyWatermark size={24} />
      </span>
      <p className="profile-entry-empty-text">{t("profileLibrary.section.emptyOneLine")}</p>
      <div className="profile-entry-empty-actions">
        <Button
          type="primary"
          size="small"
          onClick={() => (multi && editing ? onAddEntry(section.key) : onRequestEdit())}
        >
          {multi ? t("profileLibrary.section.addEntry") : t("profileLibrary.section.startFill")}
        </Button>
        <Button type="link" size="small" onClick={onOpenGuide}>
          {t("profileLibrary.section.guideLink")}
        </Button>
      </div>
    </div>
  );

  if (section.form === "singleton") {
    const showEmpty = !editing && !hasAnyValue(section, entries);
    return (
      <div
        className="profile-entry-section"
        // 深链锚点：单例板块的条目同样可被搜索命中（`/profile?…&entry=`）。
        data-profile-entry-key={entries[0]?.entry_key || undefined}
        // 可编程聚焦的落点（不进 tab 序），与分区外壳同一手法。
        tabIndex={-1}
      >
        <Form.Item name={["sections", section.key, 0, "entry_key"]} hidden>
          <Input />
        </Form.Item>
        {showEmpty ? (
          emptyState(false)
        ) : (
          <ProfileFieldInputs
            section={section}
            namePrefix={["sections", section.key, 0, "values"]}
            disabled={disabled}
            singleLineMax={singleLineMax}
            multiLineMax={multiLineMax}
            onSetPreference={onSetPreference}
          />
        )}
      </div>
    );
  }

  return (
    <Form.List name={["sections", section.key]}>
      {(listFields, operations) => {
        const listDrag = {
          enabled: editing && !saving,
          itemCount: listFields.length,
          onMove: operations.move,
        };
        return (
          <MultiEntryList
            section={section}
            editing={editing}
            saving={saving}
            entryLimit={entryLimit}
            singleLineMax={singleLineMax}
            multiLineMax={multiLineMax}
            listFields={listFields}
            operations={operations}
            listDrag={listDrag}
            entries={entries}
            emptyState={emptyState(true)}
            onRemoveEntry={onRemoveEntry}
            onSetPreference={onSetPreference}
          />
        );
      }}
    </Form.List>
  );
}

import type { FormListFieldData, FormListOperation } from "antd";

interface MultiEntryListProps {
  section: SectionOut;
  editing: boolean;
  saving: boolean;
  entryLimit: number;
  singleLineMax: number;
  multiLineMax: number;
  listFields: FormListFieldData[];
  operations: FormListOperation;
  listDrag: { enabled: boolean; itemCount: number; onMove: (from: number, to: number) => void };
  entries: ProfileEntryDraft[];
  emptyState: React.ReactNode;
  onRemoveEntry: (sectionKey: string, entryKey: string, title: string) => void;
  onSetPreference: (field: FieldOut, patch: { hidden?: boolean }) => void;
}

function MultiEntryList({
  section,
  editing,
  saving,
  entryLimit,
  singleLineMax,
  multiLineMax,
  listFields,
  operations,
  listDrag,
  entries,
  emptyState,
  onRemoveEntry,
  onSetPreference,
}: MultiEntryListProps) {
  useLocale();
  const drag = useProfileItemListDrag({
    enabled: listDrag.enabled,
    itemCount: listDrag.itemCount,
    onMove: listDrag.onMove,
  });
  const keys = useMemo(() => listFields.map((item) => item.key), [listFields]);

  return (
    <div className="profile-entry-section">
      {listFields.length === 0 ? emptyState : null}
      <div className="profile-list-items">
        {listFields.map((item, index) => {
          const entry = entries[index];
          const dragging = drag.dragging?.key === item.key;
          const itemClass = ["profile-list-item", dragging ? "is-dragging" : ""]
            .filter(Boolean)
            .join(" ");
          /**
           * 上移/下移的可用性只有一份（问题 26b）：图标按钮与右键菜单都读它，
           * 两处各判一次迟早出现"按钮灰着、菜单还能点"。
           */
          const canMoveUp = editing && !saving && index > 0;
          const canMoveDown = editing && !saving && index < listFields.length - 1;
          const removeEntry = () => {
            const entryKey = entry?.entry_key ?? "";
            const title = entryTitle(section, entry, index);
            operations.remove(item.name);
            onRemoveEntry(section.key, entryKey, title);
          };
          /** 行内三个图标按钮的右键加速通道：同一批 handler，不改按钮形态。 */
          const menuItems: RowMenuItem[] = [
            {
              key: "moveUp",
              label: t("profileLibrary.entry.moveUp"),
              icon: <ArrowUpOutlined />,
              disabled: !canMoveUp,
              onClick: () => operations.move(index, index - 1),
            },
            {
              key: "moveDown",
              label: t("profileLibrary.entry.moveDown"),
              icon: <ArrowDownOutlined />,
              disabled: !canMoveDown,
              onClick: () => operations.move(index, index + 1),
            },
            {
              key: "remove",
              label: t("profileLibrary.entry.remove"),
              icon: <DeleteOutlined />,
              danger: true,
              onClick: removeEntry,
            },
          ];
          return (
            <RowContextMenu
              key={item.key}
              items={menuItems}
              // 查看态/保存中不接管右键：这三项此刻都不可执行，弹出来只会是空壳。
              disabled={!editing || saving}
            >
              <div
                data-profile-list-item-index={item.name}
                // 深链锚点：全局搜索命中条目时按 entry_key 精确定位到这里。
                data-profile-entry-key={entry?.entry_key || undefined}
                // 可编程聚焦的落点（不进 tab 序）。
                tabIndex={-1}
                className={itemClass}
              >
                {/* 标题一行、右侧一个紧凑的动作簇（↑ ↓ 🗑 + 拖拽把手同处一行、右对齐）。
                  此前把手是绝对定位（right 40px）、删除按钮 absolute 在最右，卡片还要
                  为此留 76px 右内边距——把手落在标题与内容之间，读起来像"标题下面的
                  一排小图标"。流式布局后卡片内边距回到统一的 14px 16px。 */}
                <div className="profile-list-item-header">
                  <span className="profile-list-item-title">
                    {entryTitle(section, entry, index)}
                  </span>
                  <div className="profile-list-item-actions">
                    <Tooltip title={t("profileLibrary.entry.moveUp")}>
                      <Button
                        size="small"
                        type="text"
                        icon={<ArrowUpOutlined />}
                        disabled={!canMoveUp}
                        aria-label={t("profileLibrary.entry.moveUp")}
                        onClick={() => operations.move(index, index - 1)}
                      />
                    </Tooltip>
                    <Tooltip title={t("profileLibrary.entry.moveDown")}>
                      <Button
                        size="small"
                        type="text"
                        icon={<ArrowDownOutlined />}
                        disabled={!canMoveDown}
                        aria-label={t("profileLibrary.entry.moveDown")}
                        onClick={() => operations.move(index, index + 1)}
                      />
                    </Tooltip>
                    {editing ? (
                      <Tooltip title={t("profileLibrary.entry.remove")}>
                        <Button
                          size="small"
                          type="text"
                          danger
                          icon={<DeleteOutlined />}
                          className="profile-list-item-delete"
                          aria-label={t("profileLibrary.entry.remove")}
                          onClick={removeEntry}
                        />
                      </Tooltip>
                    ) : null}
                    {editing ? (
                      <Tooltip title={t("profileLibrary.entry.drag")}>
                        <button
                          type="button"
                          className="profile-list-item-drag-handle"
                          aria-label={t("profileLibrary.entry.drag")}
                          onPointerDown={(event) =>
                            drag.handleItemPointerDown(event, item.name, item.key)
                          }
                        >
                          <HolderOutlined />
                        </button>
                      </Tooltip>
                    ) : null}
                  </div>
                </div>
                <Form.Item name={[item.name, "entry_key"]} hidden>
                  <Input />
                </Form.Item>
                <ProfileFieldInputs
                  section={section}
                  namePrefix={[item.name, "values"]}
                  disabled={!editing || saving}
                  singleLineMax={singleLineMax}
                  multiLineMax={multiLineMax}
                  onSetPreference={onSetPreference}
                />
              </div>
            </RowContextMenu>
          );
        })}
      </div>
      {listFields.length > 0 && editing ? (
        <Button
          icon={<PlusOutlined />}
          disabled={saving || listFields.length >= entryLimit}
          onClick={() => operations.add({ entry_key: makeTempEntryKey(), values: {} })}
        >
          {t("profileLibrary.section.addEntry")}
        </Button>
      ) : null}
      <span hidden>{keys.length}</span>
    </div>
  );
}
