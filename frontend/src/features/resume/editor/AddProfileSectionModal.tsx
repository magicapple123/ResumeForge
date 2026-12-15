// SPDX-License-Identifier: Apache-2.0
/**
 * 「添加板块」弹窗（ISSUE-002）：中栏页签末尾「+」的唯一入口。
 *
 * ## 两个页签
 *
 * 1. **新建板块**（默认展示）：沿用任务 11 的「仅本份简历」自建板块——输入标题，确认后
 *    由宿主生成 `custom:<id>` 空板块；
 * 2. **从我的资料添加**：用 `getCurrentProjection()` 的 v2 文档（`projectionDocument()` 唯一
 *    解析）列出资料板块，排除 `basic_info`（它对应页眉「基本信息」页签）；标题用资料板块名，
 *    缺失按目录名；已有同 key 板块标「已添加」并禁用（不可重复添加，补内容继续走「从资料
 *    填入」）。列表下方复选框「携带该板块的具体内容」**默认勾选**：勾选连带资料条目内容，
 *    不勾选只加空骨架 `entries: []`。
 *
 * 数据与合并规则全部在纯函数 `document/addProfileSection.ts`，本组件只负责取数、展示与
 * 把用户选择交回宿主（宿主走 `onChange(addSection(...))` 记历史/可撤销）。
 *
 * ## 关闭语义
 *
 * 两个页签都能往文档里写东西，按 AGENTS 弹层规范禁掉蒙层关闭；`×` / Esc 同 `onCancel`。
 */
import { Button, Checkbox, Input, Modal, Radio, Spin, Tabs, Tag, Typography } from "antd";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../i18n/i18nContext";
import type { DocumentFieldCatalog, ResumeDocument } from "../../../types/resumeDocument";
import { getCurrentProjection } from "../../profile/library/api";
import type { PaperProjectionOut } from "../../profile/library/types";
import { profileSectionOptions, type ProfileSectionOption } from "../document/addProfileSection";
import { buildFallbackCatalog, catalogSectionOf } from "../document/fieldCatalog";

/** 与后端 `ResumeSection.title` 的 `max_length` 一致。 */
const TITLE_MAX_LENGTH = 64;

type AddTabKey = "create" | "profile";

interface Props {
  open: boolean;
  /** 当前文档（只读：用来判断哪些板块已经添加过）。 */
  document: ResumeDocument;
  /** 字段目录（用于系统板块的本地化目录名）；缺省用内置 fallback。 */
  catalog?: DocumentFieldCatalog | null;
  onClose: () => void;
  /** 「新建板块」确认：回传已 trim 的标题（调用方生成 `custom:<id>`）。 */
  onCreate: (title: string) => void;
  /** 「从我的资料添加」确认：已映射的资料板块 + 是否携带内容。 */
  onAddFromProfile: (option: ProfileSectionOption, withContent: boolean) => void;
  /** 测试可注入；缺省走真实投影接口。 */
  loadProjection?: () => Promise<PaperProjectionOut>;
}

export default function AddProfileSectionModal({
  open,
  document,
  catalog = null,
  onClose,
  onCreate,
  onAddFromProfile,
  loadProjection = getCurrentProjection,
}: Props) {
  const { t } = useI18n();
  // 宿主按需挂载本组件（每次打开都是全新实例）：默认页签「新建板块」、复选框默认勾选。
  const [tab, setTab] = useState<AddTabKey>("create");
  const [title, setTitle] = useState("");
  const [projection, setProjection] = useState<PaperProjectionOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [withContent, setWithContent] = useState(true);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    if (!open) return;
    let active = true;
    loadProjection()
      .then((data) => {
        if (active) setProjection(data);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // loadProjection 缺省是模块级稳定函数；测试若传入内联 stub 也不需要重取。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reloadNonce]);

  const resolvedCatalog = useMemo(() => catalog ?? buildFallbackCatalog(t), [catalog, t]);
  const options = useMemo(
    () =>
      profileSectionOptions(projection, {
        catalogTitle: (key) => catalogSectionOf(resolvedCatalog, key)?.title ?? "",
      }),
    [projection, resolvedCatalog],
  );
  const addedKeys = useMemo(
    () => new Set(document.sections.map((section) => section.key)),
    [document],
  );
  const selectable = useMemo(
    () => options.filter((option) => !addedKeys.has(option.key)),
    [options, addedKeys],
  );

  // 默认选中第一条可添加的板块；用户点选后以点选为准（已添加 / 列表刷新自动回落）。
  const pickedOption =
    pickedKey === null ? undefined : selectable.find((option) => option.key === pickedKey);
  const selectedOption: ProfileSectionOption | null = pickedOption ?? selectable[0] ?? null;
  const trimmed = title.trim();
  const canSubmit = tab === "create" ? trimmed !== "" : selectedOption !== null;

  const submit = () => {
    if (tab === "create") {
      if (!trimmed) return;
      onCreate(trimmed);
      onClose();
      return;
    }
    if (!selectedOption) return;
    onAddFromProfile(selectedOption, withContent);
    onClose();
  };

  const createPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <Input
        autoFocus
        value={title}
        maxLength={TITLE_MAX_LENGTH}
        aria-label={t("document.section.titleLabel")}
        placeholder={t("document.section.titleLabel")}
        onChange={(event) => setTitle(event.target.value)}
        onPressEnter={() => {
          if (tab === "create") submit();
        }}
      />
      <Typography.Paragraph type="secondary" style={{ margin: 0, fontSize: 12 }}>
        {t("document.section.addBody")}
        <br />
        {t("document.section.addNameHint")}
      </Typography.Paragraph>
    </div>
  );

  const profilePane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {loading ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Spin size="small" />
          <span>{t("editor.profile-section.loading")}</span>
        </div>
      ) : failed ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span>{t("editor.profile-section.load-failed")}</span>
          <Button
            size="small"
            type="link"
            onClick={() => {
              setLoading(true);
              setFailed(false);
              setReloadNonce((value) => value + 1);
            }}
          >
            {t("resume.manual.retry")}
          </Button>
        </div>
      ) : options.length === 0 ? (
        <Typography.Text type="secondary">{t("editor.profile-section.empty")}</Typography.Text>
      ) : (
        <>
          <Radio.Group
            value={selectedOption?.key ?? null}
            onChange={(event) => setPickedKey(event.target.value as string)}
            style={{ display: "flex", flexDirection: "column", gap: 8 }}
          >
            {options.map((option) => {
              const added = addedKeys.has(option.key);
              return (
                <Radio key={option.key} value={option.key} disabled={added}>
                  <span style={{ marginRight: 8 }}>{option.title}</span>
                  {added ? (
                    <Tag style={{ marginInlineEnd: 0 }}>
                      {t("editor.profile-section.already-added")}
                    </Tag>
                  ) : (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {t("editor.sources.entry-count", { count: option.entries.length })}
                    </Typography.Text>
                  )}
                </Radio>
              );
            })}
          </Radio.Group>
          <Checkbox
            checked={withContent}
            onChange={(event) => setWithContent(event.target.checked)}
          >
            {t("editor.profile-section.carry-content")}
          </Checkbox>
          <Typography.Paragraph type="secondary" style={{ margin: 0, fontSize: 12 }}>
            {t("editor.profile-section.hint")}
          </Typography.Paragraph>
        </>
      )}
    </div>
  );

  return (
    <Modal
      open={open}
      title={t("editor.profile-section.title")}
      onCancel={onClose}
      // 会往文档里写东西：蒙层不关闭，避免手抖点外面把正在输入/选择的丢掉。
      mask={{ closable: false }}
      okText={tab === "create" ? t("document.section.addConfirm") : t("editor.profile-section.add")}
      cancelText={t("common.action.cancel")}
      okButtonProps={{ disabled: !canSubmit }}
      onOk={submit}
      width={520}
    >
      <Tabs
        activeKey={tab}
        onChange={(key) => setTab(key as AddTabKey)}
        items={[
          {
            key: "create",
            label: t("editor.profile-section.tab-create"),
            children: createPane,
          },
          {
            key: "profile",
            label: t("editor.profile-section.tab-profile"),
            children: profilePane,
          },
        ]}
      />
    </Modal>
  );
}
