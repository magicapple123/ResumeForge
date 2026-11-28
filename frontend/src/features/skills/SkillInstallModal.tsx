// SPDX-License-Identifier: Apache-2.0
/**
 * #25 从链接 / GitHub 安装技能包。
 *
 * 两段式：先填来源 → 后端下载并**列出候选**（一个仓库常有多个技能，不无脑全导）→ 选中一个
 * 再安装。包里只有一个技能时后端会直接装完，界面直接跳到成功。
 *
 * 为什么下载走后端：浏览器直连第三方站点会被 CORS 挡住，更关键的是 SSRF 校验（拒绝本机/
 * 内网地址、每一跳重定向重新判定）必须在服务端做。
 */
import { Alert, App, Button, Input, Modal, Radio, Space, Typography } from "antd";
import { useState } from "react";
import { installSkill, type SkillInstallCandidate } from "../../api/skill";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

type Source = "url" | "github";

interface Props {
  open: boolean;
  onClose: () => void;
  /** 装好之后通知工作台刷新，并把这次导入的边界（warnings）带出去展示。 */
  onInstalled: (warnings: string[]) => void;
}

function candidateDetail(candidate: SkillInstallCandidate): string {
  const parts: string[] = [];
  if (candidate.description) parts.push(candidate.description);
  parts.push(t("skills.install.candidateFiles", { count: candidate.file_count }));
  parts.push(
    candidate.license
      ? t("skills.install.license", { license: candidate.license })
      : t("skills.install.noLicense"),
  );
  if (candidate.scripts > 0) {
    parts.push(t("skills.install.candidateScripts", { count: candidate.scripts }));
  }
  return parts.join(" · ");
}

export default function SkillInstallModal({ open, onClose, onInstalled }: Props) {
  useLocale();
  const { message } = App.useApp();
  const [source, setSource] = useState<Source>("url");
  const [url, setUrl] = useState("");
  const [repo, setRepo] = useState("");
  const [ref, setRef] = useState("");
  const [candidates, setCandidates] = useState<SkillInstallCandidate[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const reset = () => {
    setCandidates([]);
    setWarnings([]);
    setPicked("");
    setError("");
  };

  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const run = async (path?: string) => {
    if (busy) return;
    if (source === "url" && !url.trim()) return setError(t("skills.install.needTarget"));
    if (source === "github" && !repo.trim()) return setError(t("skills.install.needTarget"));
    setBusy(true);
    setError("");
    try {
      const result = await installSkill({
        source,
        url: source === "url" ? url.trim() : undefined,
        repo: source === "github" ? repo.trim() : undefined,
        ref: source === "github" && ref.trim() ? ref.trim() : undefined,
        path,
      });
      if (result.imported) {
        message.success(t("skills.install.success", { name: result.imported.name }));
        onInstalled(result.imported.warnings ?? []);
        reset();
        onClose();
        return;
      }
      setCandidates(result.candidates);
      setWarnings(result.warnings ?? []);
      const installable = result.candidates.filter((item) => !item.blocked);
      setPicked(installable[0]?.path ?? "");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : `${t("skills.install.failed")}`);
    } finally {
      setBusy(false);
    }
  };

  const primary = () => {
    if (candidates.length === 0) return void run();
    if (allBlocked) return setError(t("skills.install.allBlocked"));
    if (!picked) return setError(t("skills.install.pickOne"));
    return void run(picked);
  };

  // 主按钮的文案随阶段变化：先「列出技能」，列出候选后变成「安装选中的技能」。
  const okLabel = candidates.length === 0 ? t("skills.install.list") : t("skills.install.import");
  const installable = candidates.filter((item) => !item.blocked);
  const allBlocked = candidates.length > 0 && installable.length === 0;

  return (
    <Modal
      open={open}
      title={t("skills.install.title")}
      onCancel={close}
      // 有提交动作的弹层禁止蒙层关闭：下载已经发出去时误触关掉会留下半截状态。
      mask={{ closable: false }}
      closable={!busy}
      confirmLoading={busy}
      okText={okLabel}
      // 显式钉住无障碍名：`confirmLoading` 期间 antd 会往按钮里塞一个 `aria-label="loading"`
      // 的转圈图标，按钮的可访问名因此变成「loading 安装选中的技能」——既读屏念错，也让
      // 「按名字找按钮」不稳定。文案本身就是完整标签，这里保持一致即可。
      okButtonProps={{ "aria-label": okLabel }}
      onOk={primary}
      destroyOnHidden
    >
      <Space orientation="vertical" size={12} style={{ width: "100%" }}>
        <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
          {t("skills.install.intro")}
        </Typography.Paragraph>

        {candidates.length === 0 && (
          <>
            <Radio.Group
              value={source}
              onChange={(event) => {
                setSource(event.target.value as Source);
                setError("");
              }}
              options={[
                { value: "url", label: t("skills.install.source.url") },
                { value: "github", label: t("skills.install.source.github") },
              ]}
              optionType="button"
            />
            {source === "url" ? (
              <Input
                aria-label={t("skills.install.urlLabel")}
                data-testid="skill-install-url"
                placeholder={t("skills.install.urlPlaceholder")}
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                onPressEnter={() => void run()}
              />
            ) : (
              <Space.Compact style={{ width: "100%" }}>
                <Input
                  aria-label={t("skills.install.repoLabel")}
                  data-testid="skill-install-repo"
                  placeholder={t("skills.install.repoPlaceholder")}
                  value={repo}
                  onChange={(event) => setRepo(event.target.value)}
                  onPressEnter={() => void run()}
                />
                <Input
                  aria-label={t("skills.install.refLabel")}
                  data-testid="skill-install-ref"
                  placeholder={t("skills.install.refPlaceholder")}
                  value={ref}
                  onChange={(event) => setRef(event.target.value)}
                  style={{ maxWidth: 180 }}
                />
              </Space.Compact>
            )}
          </>
        )}

        {candidates.length > 0 && (
          <>
            {warnings.length > 0 && (
              <Alert
                type="info"
                showIcon
                title={t("skills.install.warningsTitle")}
                data-testid="skill-install-warnings"
                description={
                  <ul style={{ marginBottom: 0, paddingLeft: 18 }}>
                    {warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                }
              />
            )}
            {allBlocked && <Alert type="warning" showIcon title={t("skills.install.allBlocked")} />}
            <Typography.Text type="secondary">
              {t("skills.install.found", { count: candidates.length })}
            </Typography.Text>
            <Radio.Group
              value={picked}
              onChange={(event) => setPicked(event.target.value as string)}
              data-testid="skill-install-candidates"
            >
              <Space orientation="vertical" size={8} style={{ width: "100%" }}>
                {candidates.map((candidate) => (
                  <Radio key={candidate.path} value={candidate.path} disabled={candidate.blocked}>
                    <Space orientation="vertical" size={0}>
                      <Typography.Text strong type={candidate.blocked ? "secondary" : undefined}>
                        {candidate.name}
                      </Typography.Text>
                      {candidate.blocked ? (
                        candidate.blocked_reason && (
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            {candidate.blocked_reason}
                          </Typography.Text>
                        )
                      ) : (
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          {candidateDetail(candidate)}
                        </Typography.Text>
                      )}
                    </Space>
                  </Radio>
                ))}
              </Space>
            </Radio.Group>
            <Button size="small" onClick={reset} disabled={busy}>
              {t("skills.install.back")}
            </Button>
          </>
        )}

        {error && <Alert type="error" showIcon title={error} data-testid="skill-install-error" />}
      </Space>
    </Modal>
  );
}
