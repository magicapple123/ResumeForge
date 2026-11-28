// SPDX-License-Identifier: Apache-2.0
/**
 * #25 从链接 / GitHub 安装技能包：列出候选 → 选中 → 安装 → 把导入边界带回工作台。
 *
 * 断言走 data-testid / role 与 i18n 键，不写中文字面量（cjkRatchet 的 tests 口径只降不升）；
 * 后端返回的 warning 在测试里用 ASCII 假数据。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t, type MessageKey } from "../../i18n";
import SkillInstallModal from "./SkillInstallModal";

const mocks = vi.hoisted(() => ({ installSkill: vi.fn() }));

vi.mock("../../api/skill", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/skill")>()),
  installSkill: mocks.installSkill,
}));

const CANDIDATES = [
  {
    path: "repo-main/alpha",
    name: "alpha",
    description: "",
    license: "MIT",
    file_count: 2,
    scripts: 1,
  },
  {
    path: "repo-main/beta",
    name: "beta",
    description: "",
    license: "",
    file_count: 0,
    scripts: 0,
  },
];

beforeEach(() => {
  mocks.installSkill.mockReset();
});

afterEach(cleanup);

function renderModal(onInstalled = vi.fn(), onClose = vi.fn()) {
  render(
    <AntdApp>
      <SkillInstallModal open onClose={onClose} onInstalled={onInstalled} />
    </AntdApp>,
  );
  return { onInstalled, onClose };
}

const copy = (key: MessageKey) => t(key);

describe("SkillInstallModal", () => {
  it("lists candidates for a GitHub repo and imports only the picked one", async () => {
    mocks.installSkill.mockResolvedValueOnce({
      label: "https://codeload.github.com/owner/repo/tar.gz/HEAD",
      candidates: CANDIDATES,
      imported: null,
    });
    const { onInstalled } = renderModal();

    fireEvent.click(screen.getByRole("radio", { name: copy("skills.install.source.github") }));
    fireEvent.change(screen.getByTestId("skill-install-repo"), {
      target: { value: "owner/repo" },
    });
    fireEvent.click(screen.getByRole("button", { name: copy("skills.install.list") }));

    await waitFor(() => expect(screen.getByText("beta")).toBeTruthy());
    expect(mocks.installSkill).toHaveBeenLastCalledWith({
      source: "github",
      url: undefined,
      repo: "owner/repo",
      ref: undefined,
      path: undefined,
    });

    mocks.installSkill.mockResolvedValueOnce({
      label: "https://codeload.github.com/owner/repo/tar.gz/HEAD",
      candidates: [],
      imported: { id: 3, name: "beta", warnings: ["scripts are stored, never executed"] },
    });

    fireEvent.click(screen.getAllByRole("radio")[1]);
    fireEvent.click(screen.getByRole("button", { name: copy("skills.install.import") }));

    await waitFor(() =>
      expect(mocks.installSkill).toHaveBeenLastCalledWith(
        expect.objectContaining({ path: "repo-main/beta" }),
      ),
    );
    // 导入边界必须带回工作台（"scripts 只存不执行"的提示不能丢在半路）。
    await waitFor(() =>
      expect(onInstalled).toHaveBeenCalledWith(["scripts are stored, never executed"]),
    );
  });

  it("installs a single-skill pack straight away and closes", async () => {
    mocks.installSkill.mockResolvedValueOnce({
      label: "https://skills.example.com/x.md",
      candidates: [],
      imported: { id: 1, name: "pdf-extract", warnings: [] },
    });
    const { onInstalled, onClose } = renderModal();

    fireEvent.change(screen.getByTestId("skill-install-url"), {
      target: { value: "https://skills.example.com/x.md" },
    });
    fireEvent.click(screen.getByRole("button", { name: copy("skills.install.list") }));

    await waitFor(() => expect(onInstalled).toHaveBeenCalledWith([]));
    expect(onClose).toHaveBeenCalled();
  });

  it("shows the backend error instead of silently failing", async () => {
    mocks.installSkill.mockRejectedValueOnce(new Error("only public hosts are allowed"));
    renderModal();

    fireEvent.change(screen.getByTestId("skill-install-url"), {
      target: { value: "http://127.0.0.1/x.zip" },
    });
    fireEvent.click(screen.getByRole("button", { name: copy("skills.install.list") }));

    await waitFor(() => expect(screen.getByTestId("skill-install-error")).toBeTruthy());
  });

  it("refuses to call the API without a target", async () => {
    renderModal();

    fireEvent.click(screen.getByRole("button", { name: copy("skills.install.list") }));

    await waitFor(() => expect(screen.getByTestId("skill-install-error")).toBeTruthy());
    expect(mocks.installSkill).not.toHaveBeenCalled();
  });

  it("disables blocked candidates and lists skipped-member warnings", async () => {
    mocks.installSkill.mockResolvedValueOnce({
      label: "https://skills.example.com/pack.zip",
      candidates: [
        {
          path: "repo-main/alpha",
          name: "alpha",
          description: "",
          license: "MIT",
          file_count: 2,
          scripts: 0,
          blocked: false,
        },
        {
          path: "repo-main/beta",
          name: "beta",
          description: "",
          license: "",
          file_count: 0,
          scripts: 0,
          blocked: true,
          blocked_reason: "beta/SKILL.md exceeds the per-file limit, skipped",
        },
      ],
      warnings: ["skipped 1 unreadable member: beta/SKILL.md"],
      imported: null,
    });
    renderModal();

    fireEvent.change(screen.getByTestId("skill-install-url"), {
      target: { value: "https://skills.example.com/pack.zip" },
    });
    fireEvent.click(screen.getByRole("button", { name: copy("skills.install.list") }));

    await waitFor(() => expect(screen.getByText("beta")).toBeTruthy());
    expect(screen.getByTestId("skill-install-warnings")).toBeTruthy();

    const blockedRadio = screen.getByRole("radio", { name: /beta/ });
    expect(blockedRadio).toBeDisabled();
    expect(screen.getByText("beta/SKILL.md exceeds the per-file limit, skipped")).toBeTruthy();

    const installableRadio = screen.getByRole("radio", { name: /alpha/ });
    expect(installableRadio).not.toBeDisabled();
  });

  it("warns when every candidate is blocked and refuses to install", async () => {
    mocks.installSkill.mockResolvedValueOnce({
      label: "https://skills.example.com/pack.zip",
      candidates: [
        {
          path: "repo-main/alpha",
          name: "alpha",
          description: "",
          license: "",
          file_count: 0,
          scripts: 0,
          blocked: true,
          blocked_reason: "alpha/SKILL.md exceeds the per-file limit, skipped",
        },
      ],
      warnings: ["skipped 1 unreadable member: alpha/SKILL.md"],
      imported: null,
    });
    renderModal();

    fireEvent.change(screen.getByTestId("skill-install-url"), {
      target: { value: "https://skills.example.com/pack.zip" },
    });
    fireEvent.click(screen.getByRole("button", { name: copy("skills.install.list") }));

    await waitFor(() => expect(screen.getByTestId("skill-install-candidates")).toBeTruthy());
    expect(screen.getByText(copy("skills.install.allBlocked"))).toBeTruthy();
    expect(screen.getByRole("radio")).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: copy("skills.install.import") }));
    await waitFor(() => expect(screen.getByTestId("skill-install-error")).toBeTruthy());
  });
});
