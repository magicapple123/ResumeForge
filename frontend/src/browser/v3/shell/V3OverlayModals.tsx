// SPDX-License-Identifier: Apache-2.0
/** Onboarding and shortcut editor drawers/modals for the browser v3 shell. */
import { Alert, Button, Checkbox, Drawer, Modal } from "antd";
import { useEffect, useState } from "react";
import { useBrowserPlatform } from "../../platform/context";
import { DESKTOP_ONLY, NAV } from "./nav";
import { useV3 } from "../ui/context";
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";

const SHORTCUTS_PREF = "browser.v3.shortcuts";
const MAX_SHORTCUTS = 5;

export function StartModal({ onDone }: { onDone: () => void }) {
  const platform = useBrowserPlatform();
  const [ok, setOk] = useState(false);
  const [saving, setSaving] = useState(false);
  const accept = async () => {
    if (!ok || saving) return;
    setSaving(true);
    try {
      await platform.prefs.set("onboardingAcknowledgedAt", new Date().toISOString());
      onDone();
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      title={V3.s_aa82961c}
      open
      closable={false}
      mask={{ closable: false }}
      keyboard={false}
      width={500}
      footer={
        <Button
          type="primary"
          disabled={!ok || undefined}
          loading={saving || undefined}
          onClick={() => void accept()}
        >
          {V3.s_6fdd9b90}
        </Button>
      }
      onCancel={onDone}
    >
      <div className="stack">
        <p>{V3.s_84c16d9c}</p>
        <Alert type="warning" showIcon title={V3.s_1f07e15e} description={V3.s_2f96f01f} />
        <Checkbox checked={ok} onChange={(e) => setOk(e.target.checked)}>
          {V3.s_bbd93760}
        </Checkbox>
      </div>
    </Modal>
  );
}

export function ShortcutsDrawer({ onClose }: { onClose: () => void }) {
  const platform = useBrowserPlatform();
  const { message, refresh } = useV3();
  const [chosen, setChosen] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const candidates = NAV.filter(
    (n) => n.key !== "/" && n.key !== "/search" && !DESKTOP_ONLY[n.key],
  );
  useEffect(() => {
    let alive = true;
    void platform.prefs.get<string[]>(SHORTCUTS_PREF, []).then((stored) => {
      if (!alive) return;
      const valid = Array.isArray(stored)
        ? stored.filter((k) => candidates.some((c) => c.key === k))
        : [];
      setChosen(valid);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform]);
  const save = async () => {
    if (!chosen.length) return;
    await platform.prefs.set(SHORTCUTS_PREF, chosen);
    message.success(V3.s_5373c66b);
    refresh();
    onClose();
  };
  return (
    <Drawer
      open
      title={V3.s_c849df66}
      onClose={onClose}
      size={500}
      footer={
        <div className="row end">
          <Button
            type="primary"
            disabled={!chosen.length || !loaded || undefined}
            onClick={() => void save()}
          >
            {V3.s_a48ea550}
          </Button>
        </div>
      }
    >
      <div className="stack">
        <p>{V3.s_be88f096}</p>
        {loaded
          ? candidates.map((n) => {
              const checked = chosen.includes(n.key);
              const full = chosen.length >= MAX_SHORTCUTS && !checked;
              return (
                <Checkbox
                  key={n.key}
                  checked={checked}
                  disabled={full || undefined}
                  onChange={(e) =>
                    setChosen((prev) =>
                      e.target.checked ? [...prev, n.key] : prev.filter((k) => k !== n.key),
                    )
                  }
                >
                  {n.name}
                </Checkbox>
              );
            })
          : null}
      </div>
    </Drawer>
  );
}
