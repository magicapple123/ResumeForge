// SPDX-License-Identifier: Apache-2.0
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import I18nProvider from "../../../i18n/I18nProvider";
import { t } from "../../../i18n";
import { BROWSER_RELEASES_URL, createUnavailableBrowserVersionInfo } from "../../core/version";
import type {
  BrowserVersionInfo,
  PwaPort,
  UpdateState,
  VersionPort,
} from "../../platform/contracts";
import { InstallButton, OfflineBanner, UpdatePrompt, VersionBadge, VersionDrawer } from "./index";

const SAMPLE: BrowserVersionInfo = {
  schemaVersion: 1,
  flavor: "browser",
  browserPreviewLabel: "Browser Preview",
  appVersion: "2.6.6",
  browserVersion: "2.6.6-browser.20261228.abc1234",
  commit: "abc1234",
  commitFull: "abc1234def5678",
  builtAt: "2026-12-28T13:00:00.000Z",
  latestDesktopRelease: "v2.6.6",
  desktopReleaseUrl: BROWSER_RELEASES_URL,
  minDataFormat: 7,
  minDesktopVersion: "2.6.6",
  summary: {
    source: "changelog+git",
    items: ["新增版本面板", "修复更新提示"],
    unreleasedItems: ["新增版本面板"],
    commitSubjects: ["修复更新提示"],
  },
  generatedAt: "2026-12-28T13:00:00.000Z",
};

interface MockPwaOptions {
  offline?: boolean;
  update?: Partial<UpdateState>;
  canInstall?: boolean;
}

function createMockPwa(options: MockPwaOptions = {}) {
  let offline = options.offline ?? false;
  let update: UpdateState = {
    registered: true,
    updateAvailable: false,
    activating: false,
    ...options.update,
  };
  let canInstall = options.canInstall ?? false;
  const offlineListeners = new Set<(value: boolean) => void>();
  const updateListeners = new Set<(value: UpdateState) => void>();
  const installListeners = new Set<(value: boolean) => void>();
  const setOffline = (value: boolean) => {
    offline = value;
    for (const listener of [...offlineListeners]) listener(offline);
  };
  const setUpdate = (value: UpdateState) => {
    update = value;
    for (const listener of [...updateListeners]) listener(update);
  };
  const setCanInstall = (value: boolean) => {
    canInstall = value;
    for (const listener of [...installListeners]) listener(canInstall);
  };
  const checkForUpdate = vi.fn(async () => {
    setUpdate({ ...update, lastCheckedAt: "2026-12-28T13:00:00.000Z", errorCode: undefined });
  });
  const applyUpdate = vi.fn(async () => {
    setUpdate({ ...update, activating: false, updateAvailable: false, errorCode: undefined });
  });
  const promptInstall = vi.fn(async () => {
    setCanInstall(false);
  });
  const pwa: PwaPort = {
    isOffline: () => offline,
    subscribeOffline: (listener) => {
      offlineListeners.add(listener);
      return () => {
        offlineListeners.delete(listener);
      };
    },
    getUpdateState: () => update,
    subscribeUpdate: (listener) => {
      updateListeners.add(listener);
      return () => {
        updateListeners.delete(listener);
      };
    },
    init: vi.fn(async () => undefined),
    checkForUpdate,
    applyUpdate,
    canInstall: () => canInstall,
    promptInstall,
    subscribeInstall: (listener) => {
      installListeners.add(listener);
      return () => {
        installListeners.delete(listener);
      };
    },
  };
  return { pwa, setOffline, setUpdate, setCanInstall, checkForUpdate, applyUpdate, promptInstall };
}

function createVersion(
  impl?: () => Promise<BrowserVersionInfo>,
  info: BrowserVersionInfo = SAMPLE,
) {
  const getInfo = vi.fn(impl ?? (async () => info));
  const version: VersionPort = { getInfo, desktopReleasesUrl: BROWSER_RELEASES_URL };
  return { version, getInfo };
}

describe("VersionBadge", () => {
  it("marks the browser preview, loads the build version and opens the drawer", async () => {
    const onOpen = vi.fn();
    const { version, getInfo } = createVersion();
    render(<VersionBadge version={version} onOpen={onOpen} />);
    expect(screen.getByText(t("browserPwa.previewBadge"))).toBeInTheDocument();
    await screen.findByText(SAMPLE.browserVersion);
    fireEvent.click(screen.getByRole("button", { name: t("browserPwa.badge.aria") }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(getInfo).toHaveBeenCalledTimes(1);
  });

  it("renders a static badge without a handler and follows the active locale", async () => {
    const { version } = createVersion();
    render(
      <I18nProvider locale="en-US">
        <VersionBadge version={version} />
      </I18nProvider>,
    );
    expect(screen.getByText("Browser preview")).toBeInTheDocument();
    await screen.findByText(SAMPLE.browserVersion);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("OfflineBanner and InstallButton", () => {
  it("OfflineBanner appears only while offline", () => {
    const mock = createMockPwa({ offline: false });
    render(<OfflineBanner pwa={mock.pwa} />);
    expect(screen.queryByText(t("browserPwa.offline.banner"))).toBeNull();
    act(() => mock.setOffline(true));
    expect(screen.getByText(t("browserPwa.offline.banner"))).toBeInTheDocument();
    expect(screen.getByTestId("offline-banner")).toBeInTheDocument();
    act(() => mock.setOffline(false));
    expect(screen.queryByText(t("browserPwa.offline.banner"))).toBeNull();
    expect(screen.queryByTestId("offline-banner")).toBeNull();
  });

  it("InstallButton appears only when installable and invokes promptInstall once", async () => {
    const mock = createMockPwa({ canInstall: false });
    render(<InstallButton pwa={mock.pwa} />);
    expect(screen.queryByRole("button", { name: t("browserPwa.install.button") })).toBeNull();
    act(() => mock.setCanInstall(true));
    expect(screen.getByTestId("install-button")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t("browserPwa.install.button") }));
    await waitFor(() => expect(mock.promptInstall).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: t("browserPwa.install.button") })).toBeNull(),
    );
  });
});

describe("UpdatePrompt", () => {
  it("is hidden without a waiting update and hides after Later", () => {
    const hidden = createMockPwa();
    render(<UpdatePrompt pwa={hidden.pwa} />);
    expect(screen.queryByText(t("browserPwa.update.prompt.title"))).toBeNull();

    const mock = createMockPwa({ update: { updateAvailable: true } });
    const onOpenVersion = vi.fn();
    render(<UpdatePrompt pwa={mock.pwa} onOpenVersion={onOpenVersion} />);
    expect(screen.getByText(t("browserPwa.update.prompt.title"))).toBeInTheDocument();
    expect(screen.getByText(t("browserPwa.update.prompt.body"))).toBeInTheDocument();
    expect(screen.getByTestId("update-banner")).toBeInTheDocument();
    expect(screen.getByTestId("update-banner-now")).toBeInTheDocument();
    expect(screen.getByTestId("update-banner-later")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t("browserPwa.update.details") }));
    expect(onOpenVersion).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("browserPwa.update.later")) }));
    expect(screen.queryByText(t("browserPwa.update.prompt.title"))).toBeNull();
    expect(screen.queryByTestId("update-banner")).toBeNull();
  });

  it("blocks dirty updates without a save callback and applies after a successful save", async () => {
    const mock = createMockPwa({ update: { updateAvailable: true } });
    const { rerender } = render(<UpdatePrompt pwa={mock.pwa} hasUnsavedChanges />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("browserPwa.update.apply")) }));
    expect(await screen.findByText(t("browserPwa.update.blockedDirty"))).toBeInTheDocument();
    expect(mock.applyUpdate).not.toHaveBeenCalled();
    const save = vi.fn(async () => true);
    rerender(<UpdatePrompt pwa={mock.pwa} hasUnsavedChanges onSaveBeforeUpdate={save} />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("browserPwa.update.apply")) }));
    await waitFor(() => expect(mock.applyUpdate).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText(t("browserPwa.update.prompt.title"))).toBeNull());
  });

  it("reports a failed save without applying the update", async () => {
    const mock = createMockPwa({ update: { updateAvailable: true } });
    const save = vi.fn(async () => false);
    render(<UpdatePrompt pwa={mock.pwa} hasUnsavedChanges onSaveBeforeUpdate={save} />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("browserPwa.update.apply")) }));
    expect(await screen.findByText(t("browserPwa.update.saveFailed"))).toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(1);
    expect(mock.applyUpdate).not.toHaveBeenCalled();
  });

  it("hides Later while activating and applies a clean update", async () => {
    const activating = createMockPwa({ update: { updateAvailable: true, activating: true } });
    const { unmount } = render(<UpdatePrompt pwa={activating.pwa} />);
    expect(screen.getByText(t("browserPwa.update.status.activating"))).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: new RegExp(t("browserPwa.update.later")) }),
    ).toBeNull();
    unmount();

    const clean = createMockPwa({ update: { updateAvailable: true } });
    render(<UpdatePrompt pwa={clean.pwa} hasUnsavedChanges={false} />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("browserPwa.update.apply")) }));
    await waitFor(() => expect(clean.applyUpdate).toHaveBeenCalledTimes(1));
  });
});

describe("VersionDrawer", () => {
  it("shows the preview notice, build metadata, release, summary, compatibility and safe link", async () => {
    const { version } = createVersion();
    const mock = createMockPwa();
    render(<VersionDrawer open onClose={vi.fn()} version={version} pwa={mock.pwa} />);
    expect(await screen.findByText(SAMPLE.browserVersion)).toBeInTheDocument();
    expect(screen.getByTestId("version-drawer")).toBeInTheDocument();
    expect(screen.getByTestId("version-browser")).toHaveTextContent(SAMPLE.browserVersion);
    expect(screen.getByTestId("version-commit")).toHaveTextContent(SAMPLE.commit);
    expect(screen.getByTestId("version-release")).toHaveTextContent(SAMPLE.latestDesktopRelease);
    expect(screen.getByTestId("version-differences")).toBeInTheDocument();
    expect(screen.getByTestId("version-check-update")).toBeInTheDocument();
    expect(screen.getByText(t("browserPwa.drawer.title"))).toBeInTheDocument();
    expect(screen.getByText(t("browserPwa.previewBadge"))).toBeInTheDocument();
    expect(screen.getByText(t("browserPwa.previewNotice"))).toBeInTheDocument();
    expect(screen.getByText(SAMPLE.commit)).toBeInTheDocument();
    expect(screen.getByText(SAMPLE.latestDesktopRelease)).toBeInTheDocument();
    expect(screen.getByText(SAMPLE.summary.items[0])).toBeInTheDocument();
    expect(screen.getByText(SAMPLE.summary.items[1])).toBeInTheDocument();
    expect(screen.getByText(String(SAMPLE.minDataFormat))).toBeInTheDocument();
    expect(screen.getAllByText(SAMPLE.minDesktopVersion).length).toBeGreaterThanOrEqual(1);
    expect(document.querySelector("time")?.getAttribute("datetime")).toBe(SAMPLE.builtAt);
    const link = screen.getByRole("link", { name: t("browserPwa.desktop.link") });
    expect(link).toHaveAttribute("data-testid", "version-release-link");
    expect(link).toHaveAttribute("href", BROWSER_RELEASES_URL);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.getByText(t("browserPwa.version.browserVersion"))).toBeInTheDocument();
    expect(screen.getByText(t("browserPwa.update.status.idle"))).toBeInTheDocument();
  });

  it("shows the curated-empty message when the build has no summary items", async () => {
    const { version } = createVersion(undefined, {
      ...SAMPLE,
      summary: { source: "none", items: [], unreleasedItems: [], commitSubjects: [] },
    });
    render(<VersionDrawer open onClose={vi.fn()} version={version} pwa={createMockPwa().pwa} />);
    expect(await screen.findByText(t("browserPwa.summary.empty"))).toBeInTheDocument();
    expect(screen.getByTestId("version-differences-empty")).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("checks for updates and reflects the fresh status", async () => {
    const mock = createMockPwa();
    const { version } = createVersion();
    render(<VersionDrawer open onClose={vi.fn()} version={version} pwa={mock.pwa} />);
    await screen.findByText(SAMPLE.browserVersion);
    fireEvent.click(screen.getByRole("button", { name: t("browserPwa.update.check") }));
    await waitFor(() => expect(mock.checkForUpdate).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(t("browserPwa.update.status.latest"))).toBeInTheDocument();
  });

  it("applies a waiting update after saving dirty edits and honors Later", async () => {
    const mock = createMockPwa({ update: { updateAvailable: true } });
    const { version } = createVersion();
    const onClose = vi.fn();
    const onLater = vi.fn();
    const save = vi.fn(async () => true);
    render(
      <VersionDrawer
        open
        onClose={onClose}
        onLaterUpdate={onLater}
        version={version}
        pwa={mock.pwa}
        hasUnsavedChanges
        onSaveBeforeUpdate={save}
      />,
    );
    await screen.findByText(SAMPLE.browserVersion);
    expect(await screen.findByText(t("browserPwa.update.status.available"))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("browserPwa.update.later")) }));
    expect(onLater).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId("version-update-now")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("browserPwa.update.apply")) }));
    await waitFor(() => expect(mock.applyUpdate).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: new RegExp(t("browserPwa.update.apply")) }),
      ).toBeNull(),
    );
  });

  it("retries metadata loading and keeps update controls available after failure", async () => {
    const getInfo = vi
      .fn<() => Promise<BrowserVersionInfo>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(SAMPLE);
    const version: VersionPort = { getInfo, desktopReleasesUrl: BROWSER_RELEASES_URL };
    render(<VersionDrawer open onClose={vi.fn()} version={version} pwa={createMockPwa().pwa} />);
    expect(await screen.findByText(t("browserPwa.update.loadFailed"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("browserPwa.update.check") })).toBeInTheDocument();
    expect(screen.getByTestId("version-retry")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("browserPwa.update.retry")) }));
    expect(await screen.findByText(SAMPLE.browserVersion)).toBeInTheDocument();
    expect(getInfo).toHaveBeenCalledTimes(2);
  });

  it("treats the unavailable metadata fallback as a load failure", async () => {
    const { version } = createVersion(async () => createUnavailableBrowserVersionInfo());
    render(<VersionDrawer open onClose={vi.fn()} version={version} pwa={createMockPwa().pwa} />);
    expect(await screen.findByText(t("browserPwa.update.loadFailed"))).toBeInTheDocument();
    expect(screen.queryByText(t("browserPwa.summary.empty"))).toBeNull();
  });

  it("offers the install action when the browser allows installation", async () => {
    const mock = createMockPwa({ canInstall: true });
    const { version } = createVersion();
    render(<VersionDrawer open onClose={vi.fn()} version={version} pwa={mock.pwa} />);
    await screen.findByText(SAMPLE.browserVersion);
    expect(screen.getByTestId("version-install")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t("browserPwa.install.button") }));
    await waitFor(() => expect(mock.promptInstall).toHaveBeenCalledTimes(1));
  });
});
