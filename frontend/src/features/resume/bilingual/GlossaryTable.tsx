// SPDX-License-Identifier: Apache-2.0
/**
 * 固定译法（W16）：用户指定「原词 → 译法」，可为每条上锁。
 *
 * ## 删除语义
 *
 * 术语进回收站（Wave3 §2.2），删除是软删 + 可恢复：组件只发 `onDeleteTerm`，
 * 由宿主执行软删并给 5 秒撤销（AGENTS 删除口径：能恢复的直接执行，不前置确认弹窗）。
 *
 * ## 表单
 *
 * 新增 / 编辑共用一个底部表单（单列、100% 宽，不用 Row/Col 视口断点）；语言对由面板
 * props 传入，不再硬编码 zh-CN→en-US。类别默认 `term`、说明默认空串，协议字段不改。
 */
import { DeleteOutlined, LockOutlined, PlusOutlined, UnlockOutlined } from "@ant-design/icons";
import { Button, Form, Input, Space, Switch, Tag, Typography } from "antd";
import { useState } from "react";
import { t } from "../../../i18n";
import { bt } from "./i18n";
import { useLocale } from "../../../i18n/i18nContext";
import type { GlossaryTerm } from "./types";

interface Props {
  terms: GlossaryTerm[];
  /** 源语言（当前文档语言）：新建术语时补语言对。 */
  sourceLanguage: "zh-CN" | "en-US";
  /** 目标语言（对侧）。 */
  targetLanguage: "zh-CN" | "en-US";
  /** 新增或更新（锁开关也走这里）；不传 = 只读。 */
  onSaveTerm?: (term: GlossaryTerm) => void;
  /** 软删（宿主负责 Toaster 撤销与恢复）。 */
  onDeleteTerm?: (term: GlossaryTerm) => void;
  saving?: boolean;
}

interface FormValues {
  source_term: string;
  target_term: string;
  note: string;
  locked: boolean;
}

export default function GlossaryTable({
  terms,
  sourceLanguage,
  targetLanguage,
  onSaveTerm,
  onDeleteTerm,
  saving = false,
}: Props) {
  useLocale();
  const readOnly = !onSaveTerm;
  const [form] = Form.useForm<FormValues>();
  const [editingId, setEditingId] = useState<number | null>(null);

  const startEdit = (term: GlossaryTerm) => {
    setEditingId(term.id);
    form.setFieldsValue({
      source_term: term.source_term,
      target_term: term.target_term,
      note: term.note,
      locked: term.locked,
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    form.resetFields();
  };

  const handleSubmit = async () => {
    if (!onSaveTerm) return;
    const values = await form.validateFields();
    const edited = editingId !== null ? terms.find((term) => term.id === editingId) : undefined;
    onSaveTerm({
      id: edited?.id ?? 0,
      source_term: values.source_term.trim(),
      target_term: values.target_term.trim(),
      language_from: sourceLanguage,
      language_to: targetLanguage,
      category: edited?.category ?? "term",
      locked: values.locked ?? true,
      note: values.note?.trim() ?? "",
    });
    cancelEdit();
  };

  return (
    <div className="glossary-table" data-glossary-table="1">
      <div className="glossary-table__rows">
        {terms.map((term) => (
          <div className="glossary-table__row" key={term.id}>
            <Space size={8} align="center" wrap>
              <Typography.Text>{term.source_term}</Typography.Text>
              <Typography.Text type="secondary">→</Typography.Text>
              <Typography.Text>{term.target_term}</Typography.Text>
              <Tag>{term.category}</Tag>
            </Space>
            <Space size={4} align="center">
              <Switch
                size="small"
                checked={term.locked}
                disabled={readOnly || saving || undefined}
                checkedChildren={<LockOutlined />}
                unCheckedChildren={<UnlockOutlined />}
                aria-label={bt("bilingual.glossary.locked")}
                onChange={(checked) => onSaveTerm?.({ ...term, locked: checked })}
              />
              {!readOnly ? (
                <Button
                  size="small"
                  type="text"
                  aria-label={bt("bilingual.glossary.edit")}
                  onClick={() => startEdit(term)}
                >
                  {bt("bilingual.glossary.edit")}
                </Button>
              ) : null}
              {onDeleteTerm ? (
                <Button
                  size="small"
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  aria-label={bt("bilingual.glossary.delete")}
                  onClick={() => onDeleteTerm(term)}
                />
              ) : null}
            </Space>
          </div>
        ))}
      </div>
      {readOnly ? null : (
        <Form form={form} layout="vertical" style={{ marginTop: 8 }}>
          <Form.Item
            name="source_term"
            label={bt("bilingual.glossary.source")}
            rules={[{ required: true, message: bt("bilingual.glossary.required") }]}
          >
            <Input aria-label={bt("bilingual.glossary.source")} />
          </Form.Item>
          <Form.Item
            name="target_term"
            label={bt("bilingual.glossary.target")}
            rules={[{ required: true, message: bt("bilingual.glossary.required") }]}
          >
            <Input aria-label={bt("bilingual.glossary.target")} />
          </Form.Item>
          <Form.Item name="note" label={bt("bilingual.glossary.note")}>
            <Input aria-label={bt("bilingual.glossary.note")} />
          </Form.Item>
          <Form.Item
            name="locked"
            label={bt("bilingual.glossary.locked")}
            valuePropName="checked"
            initialValue
          >
            <Switch />
          </Form.Item>
          <Space size={8}>
            <Button
              type="dashed"
              icon={editingId === null ? <PlusOutlined /> : undefined}
              loading={saving}
              aria-label={
                editingId === null
                  ? bt("bilingual.glossary.addAria")
                  : bt("bilingual.glossary.saveEditAria")
              }
              onClick={() => void handleSubmit()}
            >
              {editingId === null
                ? bt("bilingual.glossary.add")
                : bt("bilingual.glossary.saveEdit")}
            </Button>
            {editingId !== null ? (
              <Button type="text" onClick={cancelEdit}>
                {t("common.action.cancel")}
              </Button>
            ) : null}
          </Space>
        </Form>
      )}
    </div>
  );
}
