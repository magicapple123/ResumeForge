// SPDX-License-Identifier: Apache-2.0
/** 面经知识库（R-15）：真实面经的增删改查，可绑定岗位、沉淀真实问题清单。 */
import { PlusOutlined } from "@ant-design/icons";
import { App, Button, Card, Form, Input, Listy, Select, Space } from "antd";
import LoadingBlock from "../../components/common/LoadingBlock";
import EmptyState from "../../components/common/EmptyState";
import { useCallback, useEffect, useState } from "react";
import {
  batchDeleteInterviewExperiences,
  createInterviewExperience,
  deleteInterviewExperience,
  listInterviewExperiences,
  updateInterviewExperience,
} from "../../api/interviewExperiences";
import { useJobSearchSelect } from "../../hooks/remoteSearchOptions";
import BatchActionBar from "../../components/common/BatchActionBar";
import BatchDeleteButton from "../../components/common/BatchDeleteButton";
import { useBatchSelection } from "../../hooks/useBatchSelection";
import InterviewExperienceFormModal from "./InterviewExperienceFormModal";
import InterviewExperienceListItem from "./InterviewExperienceListItem";
import InterviewExperienceDetailDrawer from "./InterviewExperienceDetailDrawer";
import { EXPERIENCE_SOURCES } from "../../types";
import type {
  ExperienceSource,
  InterviewExperience,
  InterviewExperiencePayload,
} from "../../types";
import { EXPERIENCE_SOURCE_LABEL_KEYS } from "../../i18n/enum/interview";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

export default function InterviewExperiencePanel() {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后这一块不重渲染。
  useLocale();
  const { message } = App.useApp();
  // 批量选择：勾选若干条后一次删除（软删，全部进回收站）；列表是全量下发，
  // 选区即当前已加载的全部条目。
  const batch = useBatchSelection<number>();
  // 关联岗位下拉改为远程搜索（P0-1）：不再由页面预拉"前 100 条"当全量。
  const jobSelect = useJobSearchSelect();
  const [items, setItems] = useState<InterviewExperience[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState("");
  const [source, setSource] = useState<string | undefined>();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<InterviewExperience | null>(null);
  const [detail, setDetail] = useState<InterviewExperience | null>(null);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm<InterviewExperiencePayload>();
  // 详情抽屉里的「关联岗位」名称：从同一个远程候选池按 id 查（打开详情时会 ensure 补进候选）。
  // 查不到就传 undefined，让抽屉整行不渲染——不摆一个 "-" 让人以为字段没填。
  const detailJobLabel = detail
    ? jobSelect.options.find((option) => option.value === detail.job_id)?.label
    : undefined;

  // 纯取数（不含 setState）：effect 内联调用时 Compiler 才能验证非同步更新；
  // 返回 null 表示失败（错误提示在这里统一给出）。
  const fetchList = useCallback(async () => {
    try {
      return await listInterviewExperiences({
        keyword: keyword.trim(),
        source: source || undefined,
      });
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : t("interviewExperience.error.loadFailed"),
      );
      return null;
    }
  }, [keyword, source, message]);

  // Compiler 规范：deps 变化的 loading 置位用渲染期守卫；应用状态放在 .then 回调。
  const [prevListKey, setPrevListKey] = useState<string | null>(null);
  const listKey = `${keyword}:${source}`;
  if (prevListKey !== listKey) {
    setPrevListKey(listKey);
    setLoading(true);
  }

  useEffect(() => {
    let cancelled = false;
    void fetchList().then((items) => {
      if (cancelled) return;
      if (items !== null) setItems(items);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchList, listKey]);

  // 事件路径（保存/删除后的整表重拉，含 loading 翻动）。
  const loadList = useCallback(async () => {
    setLoading(true);
    const items = await fetchList();
    if (items !== null) setItems(items);
    setLoading(false);
  }, [fetchList]);

  // 详情抽屉要展示关联岗位的名称（P0-1）：打开时按 id 回查补进候选，
  // 否则第 101 条之后的绑定在抽屉里只能显示 "-"。
  useEffect(() => {
    if (!detail) return;
    void jobSelect.ensure(detail.job_id);
    // hook 的回调引用稳定，只跟随详情目标变化。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    // 每次打开都重置一次候选列表（P0-1）：远程搜索结果随上次输入残留。
    void jobSelect.reload();
    setModalOpen(true);
  };

  const openEdit = (experience: InterviewExperience) => {
    setEditing(experience);
    form.setFieldsValue({
      title: experience.title,
      company: experience.company,
      position: experience.position,
      job_id: experience.job_id ?? undefined,
      content: experience.content,
      questions: experience.questions,
      tags: experience.tags,
      source: experience.source as ExperienceSource,
      difficulty: experience.difficulty,
      round_type: experience.round_type,
      interview_date: experience.interview_date,
    });
    // 已绑定岗位的保显示（P0-1）：按 id 回查补进候选，再重置搜索列表。
    void jobSelect.ensure(experience.job_id);
    void jobSelect.reload();
    setModalOpen(true);
  };

  const save = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      if (editing) {
        await updateInterviewExperience(editing.id, values);
      } else {
        await createInterviewExperience(values);
      }
      message.success(
        editing ? t("interviewExperience.toast.updated") : t("interviewExperience.toast.created"),
      );
      setModalOpen(false);
      await loadList();
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : t("interviewExperience.error.saveFailed"),
      );
    } finally {
      setSaving(false);
    }
  };

  const doRemove = async (experience: InterviewExperience) => {
    try {
      await deleteInterviewExperience(experience.id);
      message.success(t("interviewExperience.toast.deleted"));
      await loadList();
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : t("interviewExperience.error.deleteFailed"),
      );
    }
  };

  /** 批量删除：一次请求删完（软删），成功后清空选择并重拉列表。 */
  const removeSelected = async () => {
    const ids = [...batch.selectedIds];
    if (ids.length === 0) return;
    try {
      const { deleted } = await batchDeleteInterviewExperiences(ids);
      message.success(t("interviewExperience.toast.batchDeleted", { count: deleted }));
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : t("interviewExperience.error.batchDeleteFailed"),
      );
    }
    batch.exitSelecting();
    await loadList();
  };

  return (
    <Space orientation="vertical" style={{ width: "100%" }} size="middle">
      <Card size="small" title={t("interviewExperience.title")}>
        <Space wrap>
          <Input.Search
            allowClear
            placeholder={t("interviewExperience.searchPlaceholder")}
            style={{ width: 240 }}
            onSearch={(value) => setKeyword(value)}
          />
          <Select
            allowClear
            placeholder={t("interviewExperience.sourcePlaceholder")}
            style={{ minWidth: 140 }}
            value={source}
            onChange={setSource}
            options={EXPERIENCE_SOURCES.map((value) => ({
              value,
              label: t(EXPERIENCE_SOURCE_LABEL_KEYS[value]),
            }))}
          />
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            {t("interviewExperience.action.create")}
          </Button>
        </Space>
      </Card>

      {batch.selecting && (
        <BatchActionBar
          count={batch.selectedCount}
          onExit={batch.exitSelecting}
          pageSelectAll={{
            allSelected: items.length > 0 && items.every((item) => batch.isSelected(item.id)),
            someSelected: items.some((item) => batch.isSelected(item.id)),
            onToggle: (checked) =>
              batch.selectPage(
                items.map((item) => item.id),
                checked,
              ),
          }}
        >
          <BatchDeleteButton
            count={batch.selectedCount}
            noun={t("interviewExperience.deleteNoun")}
            onDelete={removeSelected}
          />
        </BatchActionBar>
      )}

      {loading ? (
        <LoadingBlock />
      ) : items.length === 0 ? (
        <EmptyState description={t("interviewExperience.empty")} />
      ) : (
        <Listy
          className="rf-card-list"
          items={items}
          rowKey={(item) => item.id}
          itemRender={(item) => (
            <InterviewExperienceListItem
              item={item}
              selecting={batch.selecting}
              selected={batch.isSelected(item.id)}
              onToggleSelect={() => batch.toggle(item.id)}
              onEnterSelecting={batch.enterSelecting}
              onOpenDetail={() => setDetail(item)}
              onEdit={() => openEdit(item)}
              onRemove={() => void doRemove(item)}
            />
          )}
        />
      )}

      <InterviewExperienceFormModal
        open={modalOpen}
        editing={editing}
        form={form}
        saving={saving}
        jobSelect={jobSelect}
        onCancel={() => setModalOpen(false)}
        onOk={() => void save()}
      />

      <InterviewExperienceDetailDrawer
        open={detail !== null}
        detail={detail}
        jobLabel={detailJobLabel}
        onClose={() => setDetail(null)}
        onEdit={(experience) => {
          // 编辑要走弹窗：先关详情再开表单，避免抽屉与弹窗叠在一起。
          openEdit(experience);
          setDetail(null);
        }}
      />
    </Space>
  );
}
