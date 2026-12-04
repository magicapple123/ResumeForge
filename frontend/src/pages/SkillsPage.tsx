// SPDX-License-Identifier: Apache-2.0
/**
 * 助手技能工作台：三个页签——技能、简历版式、MCP 服务器。
 *
 * 页签以 URL 为唯一依据（`/skills?tab=skills|templates|mcp`，缺省与未知值都是「技能」），
 * 刷新和前进/后退都落在同一页签；MCP 管理只在这里做，设置页不再重复提供。
 *
 * 「技能」= 一段长期生效的提示词 + 若干知识文件。它改变的是助手怎么回答问题，
 * 所以这一页的重点不是"管理列表"，而是让用户明白自己能造出什么样的助手。
 */
import { LinkOutlined, PlusOutlined, UploadOutlined } from "@ant-design/icons";
import {
  Alert,
  App,
  Button,
  Card,
  Space,
  Collapse,
  Dropdown,
  Table,
  Tabs,
  Typography,
  Upload,
} from "antd";
import LoadingBlock from "../components/common/LoadingBlock";
import EmptyState from "../components/common/EmptyState";
import type { HTMLAttributes } from "react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useApi } from "../hooks/useApi";
import ErrorState from "../components/common/ErrorState";
import { deleteSkill, importSkill, listSkills, validateSkill } from "../api/skill";
import { RowContextMenu } from "../components/common/RowActions";
import SkillEditorModal, { type SkillDraft } from "../features/skills/SkillEditorModal";
import SkillInstallModal from "../features/skills/SkillInstallModal";
import SkillLearningPanel from "../features/skills/SkillLearningPanel";
import TemplateWorkbench from "../features/templates/TemplateWorkbench";
// MCP 卡整张搬过来（同一个组件、同一份存储与 API）：设置页不再重复管理。
import McpServersCard from "../features/settings/mcp/McpServersCard";
import { t, type MessageKey } from "../i18n";
import { useLocale } from "../i18n/i18nContext";
import type { AssistantSkill } from "../types";
import { skillColumns, skillRowActions, type SkillRowHandlers } from "./skillsPageColumns";

/**
 * 内置模板：给"不知道技能能写成什么样"的用户一个可直接改的起点。
 *
 * 界面上的名称与提示走 `labelKey` / `hintKey`（渲染处再 `t()`，模块作用域不求值）；
 * `name` / `description` / `prompt` 会随技能一起保存并交给模型，属于「喂给模型的内容」，
 * 保持中文（见各自上一行的 i18n-ok）。
 */
const SKILL_TEMPLATES: {
  labelKey: MessageKey;
  hintKey: MessageKey;
  draft: SkillDraft;
}[] = [
  {
    labelKey: "skills.builtin.digest.label",
    hintKey: "skills.builtin.digest.hint",
    draft: {
      // i18n-ok: 技能名会随技能提交，并作为技能元数据喂给模型，不随界面语言变
      name: "简历要点精炼",
      // i18n-ok: 适用场景是模型判断「何时用这个技能」的依据，不是界面文案
      description: "用户贴出一段经历、要求改写成简历要点时使用",
      // i18n-ok: prompt 正文是喂给模型的系统指令，翻译会改变助手的生成行为
      prompt: [
        "改写简历要点时遵守以下要求：",
        "1. 每条不超过 35 个汉字，以强动作动词开头；",
        "2. 只重组用户给出的事实，不虚构数据、技能、奖项或结果；",
        "3. 一段经历最多输出 3 条要点，优先保留能体现影响力和技术难度的内容；",
        "4. 输出后附一行「事实来源」，说明每条要点对应原文的哪一部分；",
        "5. 如果原文缺少结果信息，直接问用户补一句，不要自己编。",
      ].join("\n"),
    },
  },
  {
    labelKey: "skills.builtin.interview.label",
    hintKey: "skills.builtin.interview.hint",
    draft: {
      // i18n-ok: 技能名会随技能提交，并作为技能元数据喂给模型，不随界面语言变
      name: "面试问题预测",
      // i18n-ok: 适用场景是模型判断「何时用这个技能」的依据，不是界面文案
      description: "用户准备面试、要求模拟提问时使用",
      // i18n-ok: prompt 正文是喂给模型的系统指令，翻译会改变助手的生成行为
      prompt: [
        "预测面试问题时：",
        "1. 先从岗位 JD 里挑出 3 个最关键的能力要求，说明为什么它重要；",
        "2. 每个能力给出 2 个可能被问到的问题，区分「项目细节类」与「思路考察类」；",
        "3. 每个问题给出回答框架（要讲哪几点、用什么例子），不要替用户编造具体经历；",
        "4. 最后指出用户资料里最可能被追问的薄弱点，并给出补救建议。",
      ].join("\n"),
    },
  },
  {
    labelKey: "skills.builtin.match.label",
    hintKey: "skills.builtin.match.hint",
    draft: {
      // i18n-ok: 技能名会随技能提交，并作为技能元数据喂给模型，不随界面语言变
      name: "岗位匹配分析",
      // i18n-ok: 适用场景是模型判断「何时用这个技能」的依据，不是界面文案
      description: "用户问「这个岗位我能不能投」「匹配度如何」时使用",
      // i18n-ok: prompt 正文是喂给模型的系统指令，翻译会改变助手的生成行为
      prompt: [
        "做岗位匹配分析时：",
        "1. 先列出 JD 的硬性要求（学历、年限、必备技能），逐条标注「已具备 / 部分具备 / 缺失」，并引用用户资料中的证据；",
        "2. 再评估加分项与方向契合度，说明哪些经历值得在简历里往前放；",
        "3. 对缺失项给出可执行的补强建议（学什么、做什么项目、怎么在简历里弱化）；",
        "4. 最后给一句明确结论：建议投递 / 谨慎投递 / 建议先补强，并说明理由。",
      ].join("\n"),
    },
  },
];

const ACCEPT = ".md,.zip";

/** 三个页签的 key：同时是 `?tab=` 的协议值（改名要连带改链接与测试）。 */
const TAB_KEYS = ["skills", "templates", "mcp"] as const;
type SkillsTab = (typeof TAB_KEYS)[number];

/**
 * URL 是页签的**唯一依据**：刷新、前进/后退、直接粘 `/skills?tab=mcp` 都落到同一页签。
 * 未知值（旧链接写错、手工改地址）安全回落到「技能」，不报错也不留空页。
 */
function parseTab(raw: string | null): SkillsTab {
  return TAB_KEYS.find((key) => key === raw) ?? "skills";
}

export default function SkillsPage() {
  useLocale();
  const { message } = App.useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseTab(searchParams.get("tab"));
  // push（不是 replace）：切页签要留下历史，浏览器返回键才能回到上一个页签。
  const switchTab = (next: string) => {
    const params = new URLSearchParams(searchParams);
    params.set("tab", next);
    setSearchParams(params);
  };
  const { data, loading, error, reload: load } = useApi(listSkills);
  const skills = data ?? [];
  const [importing, setImporting] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  // 最近一次导入/安装的边界（scripts 只存不执行、二进制已跳过、名称回退…）。
  // 放在页内 Alert 而不是 toast：一条 warning 常常几十个字，toast 说不清也看不完。
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorSkillId, setEditorSkillId] = useState<number | null>(null);
  const [editorDraft, setEditorDraft] = useState<SkillDraft | null>(null);

  const remove = async (skill: AssistantSkill) => {
    try {
      await deleteSkill(skill.id);
      message.success(t("skills.toast.deleted", { name: skill.name }));
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("skills.toast.deleteFailed"));
    }
  };

  /** #31F 验证闭环：用户确认技能确实用过且效果正确 → 标记已验证。 */
  const validateOne = async (skill: AssistantSkill) => {
    try {
      await validateSkill(skill.id);
      message.success(t("skills.learning.validated"));
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("skills.learning.validateFailed"));
    }
  };

  const importFile = async (file: File) => {
    if (importing) return;
    setImporting(true);
    try {
      const saved = await importSkill(file);
      message.success(t("skills.toast.imported", { name: saved.name }));
      // #24：标准包里可能有 scripts、二进制、名称与目录不一致——这些边界必须让用户看见。
      setImportWarnings(saved.warnings ?? []);
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("skills.toast.importFailed"));
    } finally {
      setImporting(false);
    }
  };

  const openCreate = (draft: SkillDraft | null = null) => {
    setEditorSkillId(null);
    setEditorDraft(draft);
    setEditorOpen(true);
  };

  const openEditor = (skill: AssistantSkill) => {
    setEditorSkillId(skill.id);
    setEditorDraft(null);
    setEditorOpen(true);
  };

  // 行操作与列定义在 `skillsPageColumns.tsx`：这里只注入三个动作（它们都要请求后端并刷新）。
  const rowHandlers: SkillRowHandlers = {
    openEditor,
    validate: (skill) => void validateOne(skill),
    remove: (skill) => void remove(skill),
  };
  const actionsFor = (skill: AssistantSkill) => skillRowActions(skill, rowHandlers);
  const columns = skillColumns(rowHandlers);

  return (
    <div className="workbench-page">
      <div className="profile-page-header">
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>
            {t("skills.breadcrumb")}
          </Typography.Title>
          {/* 页头只有这一句总览：技能、版式、MCP 服务器都在这一页，第二段指引已移进
              「技能」页签的「技能是什么」（MCP / 版式页签的页头不该出现技能指引）。 */}
          <Typography.Text type="secondary">{t("skills.page.subtitle")}</Typography.Text>
        </div>
        {tab === "skills" && (
          <Space wrap>
            {/* #25：从公开链接 / GitHub 仓库安装（下载与 SSRF 校验都在后端做）。 */}
            {/* 图标会被算进按钮的可访问名（"link 从链接安装"），这里钉成文案本身。 */}
            <Button
              aria-label={t("skills.install.entry")}
              icon={<LinkOutlined />}
              onClick={() => setInstallOpen(true)}
            >
              {t("skills.install.entry")}
            </Button>
            <Upload
              accept={ACCEPT}
              showUploadList={false}
              disabled={importing}
              beforeUpload={(file) => {
                void importFile(file as File);
                return Upload.LIST_IGNORE;
              }}
            >
              <Button icon={<UploadOutlined />} loading={importing}>
                {t("skills.action.import")}
              </Button>
            </Upload>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => openCreate()}>
              {t("skills.action.create")}
            </Button>
          </Space>
        )}
      </div>

      <Tabs
        activeKey={tab}
        onChange={switchTab}
        items={[
          { key: "skills", label: t("skills.tab.skills") },
          // key 保持 `templates`：它同时是路由 query 与状态机里的名字，改名要连带改
          // 跳转与测试；界面上的名字已改成「版式」（自制模板下线后只剩版式）。
          { key: "templates", label: t("skills.tab.layout") },
          // 稳定地址 `/skills?tab=mcp`（#12）：助手的「管理 MCP」与旧设置深链都落到这里。
          { key: "mcp", label: t("skills.tab.mcp") },
        ]}
      />

      {tab === "templates" ? (
        <TemplateWorkbench />
      ) : tab === "mcp" ? (
        <McpServersCard />
      ) : (
        <>
          {/* I-20：说明从"两张始终展开的卡"收成**默认收起的一条**。
              首屏此前要滚过约 250px 的指南才看到技能表，而这段说明读一次就够；
              收起来之后第一行数据回到首屏，需要时点标题展开。 */}
          <Card size="small" className="settings-card skills-intro-card">
            <Collapse
              ghost
              size="small"
              className="skills-intro-collapse"
              items={[
                {
                  key: "guide",
                  label: <Typography.Text strong>{t("skills.guide.whatTitle")}</Typography.Text>,
                  children: (
                    <>
                      <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
                        {t("skills.guide.whatBody")}
                      </Typography.Paragraph>
                      {/* T14：启用入口在对话里，技能库没有全局开关——这句话原来在页头，
                          #13 把它移进「技能是什么」，只对真正需要它的人出现。 */}
                      <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
                        {t("conversationSkills.page.intro")}
                      </Typography.Paragraph>
                      <Typography.Title level={5}>{t("skills.guide.howTitle")}</Typography.Title>
                      <ol className="skills-intro-steps">
                        <li>{t("skills.guide.how1")}</li>
                        <li>{t("skills.guide.how2")}</li>
                        <li>{t("skills.guide.how3")}</li>
                      </ol>
                    </>
                  ),
                },
              ]}
            />
            {/* I-20：三颗模板按钮收成一个「从模板新建」下拉。
                原来三个 `Button` 各占 ~120px，把首屏高度吃掉一截；收进下拉后
                占位只有一颗按钮。适用场景**不能丢**（它是用户选模板的唯一依据），
                所以从 tooltip 挪进菜单项第二行常驻显示。 */}
            <Space wrap>
              <Typography.Text type="secondary">{t("skills.guide.templates")}</Typography.Text>
              <Dropdown
                trigger={["click"]}
                menu={{
                  items: SKILL_TEMPLATES.map((template) => ({
                    key: template.labelKey,
                    label: (
                      <div className="skills-template-item">
                        <div className="skills-template-item__name">{t(template.labelKey)}</div>
                        <div className="skills-template-item__hint">{t(template.hintKey)}</div>
                      </div>
                    ),
                    onClick: () => openCreate(template.draft),
                  })),
                }}
              >
                <Button size="small">{t("skills.guide.newFromTemplate")}</Button>
              </Dropdown>
            </Space>
          </Card>

          {/* #31D/E/F：从对话检测 → 四段草稿确认 → 待验证；以及 90 天未加载归档提示。 */}
          <SkillLearningPanel onChanged={() => void load()} />

          {importWarnings.length > 0 && (
            <Alert
              type="warning"
              showIcon
              closable
              onClose={() => setImportWarnings([])}
              style={{ marginBottom: 16 }}
              title={t("skills.install.warningsTitle")}
              description={
                <ul className="skills-warnings">
                  {importWarnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              }
              data-testid="skill-import-warnings"
            />
          )}

          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            title={t("skills.budget.title")}
          />

          {loading ? (
            <LoadingBlock />
          ) : error ? (
            <ErrorState
              description={t("skills.error.loadFailed", { error })}
              onRetry={() => void load()}
            />
          ) : skills.length === 0 ? (
            <EmptyState description={t("skills.empty")} />
          ) : (
            <Table
              rowKey="id"
              columns={columns}
              dataSource={skills}
              pagination={false}
              components={{
                body: {
                  // 整行右键：和「更多」菜单共用同一份菜单项，右键即可编辑。
                  row: (props: HTMLAttributes<HTMLTableRowElement>) => {
                    const rowKey = String(
                      (props as { "data-row-key"?: string })["data-row-key"] ?? "",
                    );
                    const skill = skills.find((item) => String(item.id) === rowKey);
                    return (
                      <RowContextMenu items={skill ? actionsFor(skill) : []}>
                        <tr {...props} />
                      </RowContextMenu>
                    );
                  },
                },
              }}
            />
          )}
        </>
      )}

      <SkillEditorModal
        open={editorOpen}
        skillId={editorSkillId}
        draft={editorDraft}
        onClose={() => setEditorOpen(false)}
        onSaved={() => void load()}
      />

      <SkillInstallModal
        open={installOpen}
        onClose={() => setInstallOpen(false)}
        onInstalled={(warnings) => {
          setImportWarnings(warnings);
          void load();
        }}
      />
    </div>
  );
}
