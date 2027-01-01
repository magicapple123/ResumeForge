// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
/** Global overlays for the browser v3 shell: onboarding, space, guide, shortcuts, version, install, model. */
import { DownloadOutlined, RightOutlined } from "@ant-design/icons";
import { Alert, Button, Checkbox, Drawer, Form, Input, Modal, Segmented } from "antd";
import { useEffect, useState } from "react";
import type { AiConfig, AiProtocol } from "../../core/ai/types";
import { useI18n } from "../../../i18n/i18nContext";
import type { BrowserVersionInfo } from "../../platform/contracts";
import { useBrowserPlatform } from "../../platform/context";
import { errorText } from "../../ui/errorText";
import { LinkBtn } from "../ui/primitives";
import { setTransientAiKey } from "./aiKey";
import { ShortcutsDrawer, StartModal } from "./V3OverlayModals";
import { DESKTOP_ONLY, NAV, nameOf } from "./nav";
import { useV3 } from "../ui/context";

function EditionLine({
  item,
  onClick,
}: {
  item: { key: string; name: string };
  onClick: () => void;
}) {
  return (
    <a
      className="line"
      href={`#${item.key}`}
      onClick={(event) => {
        event.preventDefault();
        onClick();
      }}
    >
      {NAV.find((n) => n.key === item.key)?.icon}
      <span className="grow">{item.name}</span>
      {DESKTOP_ONLY[item.key] ? <span className="edition">{V3.s_875cda85}</span> : null}
      <RightOutlined />
    </a>
  );
}

interface ModelDraft {
  protocol: AiProtocol;
  baseUrl: string;
  model: string;
  apiKey: string;
  remember: boolean;
}

function ModelDrawer({ onClose }: { onClose: () => void }) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message } = useV3();
  const [form] = Form.useForm<ModelDraft>();
  const [loaded, setLoaded] = useState(false);
  const [config, setConfig] = useState<AiConfig | null>(null);
  const [remembered, setRemembered] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let alive = true;
    void Promise.all([platform.ai.getConfig(), platform.ai.getKeyStatus()]).then(
      ([cfg, status]) => {
        if (!alive) return;
        setConfig(cfg);
        setRemembered(Boolean(status.remembered));
        form.setFieldsValue({
          protocol: cfg.protocol,
          baseUrl: cfg.baseUrl,
          model: cfg.model,
          apiKey: "",
          remember: Boolean(status.remembered),
        });
        setLoaded(true);
      },
      (error: unknown) => {
        if (alive) message.error(errorText(t, error));
      },
    );
    return () => {
      alive = false;
    };
  }, [platform, form, message, t]);

  const save = async (values: ModelDraft) => {
    if (!config) return;
    setSaving(true);
    try {
      const next: AiConfig = {
        ...config,
        protocol: values.protocol,
        baseUrl: values.baseUrl.trim(),
        model: values.model.trim(),
      };
      await platform.ai.saveConfig(next);
      setConfig(next);
      const key = values.apiKey.trim();
      if (values.remember && key) {
        await platform.ai.rememberKey(key);
        setRemembered(true);
        setTransientAiKey("");
        form.setFieldValue("apiKey", "");
      } else if (!values.remember) {
        setTransientAiKey(key);
        if (remembered) await platform.ai.deleteRememberedKey();
        setRemembered(false);
      }
      message.success(values.remember && key ? V3.s_b071913f : V3.s_038f5a0f);
      onClose();
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open
      title={V3.s_4db4aab1}
      onClose={onClose}
      size={500}
      footer={
        <div className="row end">
          <Button
            type="primary"
            loading={saving || undefined}
            disabled={!loaded || undefined}
            onClick={() => form.submit()}
          >
            {V3.s_dc37611a}
          </Button>
        </div>
      }
    >
      {loaded ? (
        <Form form={form} layout="vertical" onFinish={(values) => void save(values)}>
          <Form.Item label={V3.s_b0c43167} name="protocol">
            <Segmented
              options={[
                { label: V3.s_83a19c76, value: "openai" },
                { label: V3.s_8daeb990, value: "anthropic" },
              ]}
            />
          </Form.Item>
          <Form.Item label={V3.s_86e11829} name="baseUrl">
            <Input placeholder={V3.s_api_ph} autoComplete="off" />
          </Form.Item>
          <Form.Item label={V3.s_38719c99} name="model">
            <Input placeholder={V3.s_5843b69c} autoComplete="off" />
          </Form.Item>
          <Form.Item label={V3.s_5df1d83e} name="apiKey">
            <Input.Password
              placeholder={remembered ? V3.s_09791dec : V3.s_3f0194dd}
              autoComplete="new-password"
            />
          </Form.Item>
          <Form.Item name="remember" valuePropName="checked">
            <Checkbox>{V3.s_7fb09a7f}</Checkbox>
          </Form.Item>
          <p className="muted">{V3.s_4cf95211}</p>
        </Form>
      ) : null}
    </Drawer>
  );
}

function InstallDrawer({ onClose }: { onClose: () => void }) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message } = useV3();
  const [canInstall, setCanInstall] = useState(platform.pwa.canInstall());
  const [busy, setBusy] = useState(false);
  useEffect(() => platform.pwa.subscribeInstall(setCanInstall), [platform]);
  const install = async () => {
    setBusy(true);
    try {
      await platform.pwa.promptInstall();
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Drawer open title={V3.s_5525dac5} onClose={onClose} size={500}>
      <div className="stack">
        <p>{V3.s_97274683}</p>
        <p>{V3.s_76361020}</p>
        {canInstall ? (
          <Button
            type="primary"
            loading={busy || undefined}
            icon={<DownloadOutlined />}
            onClick={() => void install()}
          >
            {V3.s_00b94eee}
          </Button>
        ) : (
          <Alert type="info" showIcon title={V3.s_fa1a57fe} description={V3.s_56802bbe} />
        )}
      </div>
    </Drawer>
  );
}

function DesktopDrawer({ onClose }: { onClose: () => void }) {
  const platform = useBrowserPlatform();
  return (
    <Drawer open title={V3.s_e38c47f2} onClose={onClose} size={490}>
      <div className="stack">
        <p>{V3.s_f76fc81e}</p>
        <p>{V3.s_dfa156a4}</p>
        <Button
          type="primary"
          icon={<DownloadOutlined />}
          target="_blank"
          rel="noopener"
          href={platform.version.desktopReleasesUrl}
        >
          {V3.s_5e14043a}
        </Button>
      </div>
    </Drawer>
  );
}

function VersionSummaryModal({ onClose }: { onClose: () => void }) {
  const platform = useBrowserPlatform();
  const [info, setInfo] = useState<BrowserVersionInfo | null>(null);
  useEffect(() => {
    let alive = true;
    void platform.version
      .getInfo()
      .then((value) => {
        if (alive) setInfo(value);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [platform]);
  const desktopVersion = info?.latestDesktopRelease || info?.appVersion || "—";
  const commit = info?.commit || "—";
  return (
    // popup-ok: 只读版本信息弹窗，关闭无损失，保留 antd 默认蒙层关闭
    <Modal open title={V3.s_version_diff} width={680} footer={null} onCancel={onClose}>
      <div className="stack compact">
        <strong>{V3.lite_ver_about_title}</strong>
        <span className="muted">{V3.t_lite_ver_build_line(desktopVersion, commit)}</span>
        <p>{V3.lite_ver_preview_copy}</p>
        <b>{V3.lite_ver_desktop_only_label}</b>
        <p>{V3.lite_ver_desktop_only_copy}</p>
        <Button
          type="primary"
          icon={<DownloadOutlined />}
          href={platform.version.desktopReleasesUrl}
          target="_blank"
          rel="noopener"
        >
          {V3.lite_desktop_download}
        </Button>
        <div className="row">
          <LinkBtn
            href="https://github.com/magicapple123/ResumeForge"
            target="_blank"
            rel="noopener"
          >
            {V3.lite_github}
          </LinkBtn>
          <LinkBtn
            href="https://github.com/magicapple123/ResumeForge/issues"
            target="_blank"
            rel="noopener"
          >
            {V3.lite_feedback}
          </LinkBtn>
        </div>
      </div>
    </Modal>
  );
}

export default function V3Overlays() {
  const platform = useBrowserPlatform();
  const { overlay, close, go, path, mode, setMode } = useV3();
  const [datasets, setDatasets] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (overlay?.id !== "space") return;
    let alive = true;
    void platform.datasets.list().then((list) => {
      if (alive) setDatasets(list.map((d) => ({ id: d.id, name: d.name })));
    });
    return () => {
      alive = false;
    };
  }, [overlay?.id, platform]);
  if (!overlay) return null;

  if (overlay.id === "start") {
    return <StartModal onDone={close} />;
  }
  if (overlay.id === "shortcuts") {
    return <ShortcutsDrawer onClose={close} />;
  }
  if (overlay.id === "model") {
    return <ModelDrawer onClose={close} />;
  }
  if (overlay.id === "install") {
    return <InstallDrawer onClose={close} />;
  }
  if (overlay.id === "desktop") {
    return <DesktopDrawer onClose={close} />;
  }
  if (overlay.id === "version") {
    return <VersionSummaryModal onClose={close} />;
  }
  if (overlay.id === "space") {
    const activeId = platform.datasets.activeId();
    const activeName =
      datasets.find((d) => d.id === activeId)?.name ?? platform.datasets.active().name;
    const spaceItems = NAV.filter((n) => n.group === "space");
    return (
      <Drawer open title={V3.s_cd6fd5dd} onClose={close} size={500}>
        <div className="stack">
          <div className="row between">
            <span>{V3.s_ddc98972}</span>
            <Button
              onClick={() => {
                close();
                go(V3.s_f967f533);
              }}
            >
              {activeName} {V3.s_06a7b00f}
            </Button>
          </div>
          <div className="row between wrap">
            <span>{V3.s_09b58aa3}</span>
            <Segmented
              value={mode}
              onChange={(value) => setMode(value as typeof mode)}
              options={[V3.s_80ec9e2b, V3.s_30b2c979, V3.s_f4bbd91f]}
            />
          </div>
          <div className="lines">
            {spaceItems.map((item) => (
              <EditionLine
                key={item.key}
                item={{ key: item.key, name: nameOf(item.key) }}
                onClick={() => {
                  close();
                  go(item.key);
                }}
              />
            ))}
          </div>
        </div>
      </Drawer>
    );
  }
  // guide
  return (
    <Drawer open title={V3.s_06c1e769} onClose={close} size={500}>
      <div className="stack">
        <h2>{V3.s_ee618a77}</h2>
        <p>{V3.s_545a282d}</p>
        <Alert type="info" showIcon title={V3.s_39b006ea} description={V3.s_fa87e02e} />
        <div className="row wrap">
          <Button
            type="primary"
            onClick={() => {
              close();
              go(path === "/" ? "/profile" : "/");
            }}
          >
            {path === "/" ? V3.s_278c91fc : V3.s_ab85b3ad}
          </Button>
          <Button
            onClick={() => {
              close();
              go(V3.s_9d01050d);
            }}
          >
            {V3.s_cb675d56}
          </Button>
        </div>
        <div className="lines">
          {NAV.map((item) => (
            <EditionLine
              key={item.key}
              item={{ key: item.key, name: nameOf(item.key) }}
              onClick={() => {
                close();
                go(item.key);
              }}
            />
          ))}
        </div>
      </div>
    </Drawer>
  );
}
