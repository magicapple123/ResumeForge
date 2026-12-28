// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../../i18n";
import type { BrowserPlatform } from "../../../platform/contracts";
import { BrowserPlatformProvider } from "../../../platform/context";
import { openAiText } from "../../../core/ai/__tests__/testSupport";
import AiPage from "../AiPage";
import { createUiTestPlatform } from "./aiTestUtils";

const JD_RESULT = {
  summary: "Strong backend role",
  responsibilities: ["Build APIs"],
  requirements: ["SQL"],
  keywords: ["TypeScript"],
  risks: ["Scope"],
  questions: ["Next?"],
};

const JOB = {
  id: 1,
  title: "Backend Engineer",
  company: "Acme",
  description: "Build reliable APIs",
  requirements: "SQL",
};

let writeTextMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  writeTextMock = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: writeTextMock },
  });
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
});

function renderAi(platform: BrowserPlatform, path = "/ai") {
  return render(
    <AntdApp>
      <BrowserPlatformProvider platform={platform}>
        <MemoryRouter initialEntries={[path]}>
          <AiPage />
        </MemoryRouter>
      </BrowserPlatformProvider>
    </AntdApp>,
  );
}

const POLISH_DOC = {
  version: 2,
  language: "zh-CN",
  header: { items: [], contact_breaks: [] },
  sections: [
    {
      key: "summary",
      title: "Summary",
      kind: "text",
      layout: {},
      entries: [
        {
          id: "en_polish_1",
          hidden: false,
          lock_content: false,
          lock_layout: false,
          layout: {},
          items: [
            {
              kind: "text",
              id: "tx_polish_1",
              style: "paragraph",
              text: "Original summary text",
              hidden: false,
            },
          ],
        },
      ],
    },
  ],
};

describe("AiPage offline manual collaboration", () => {
  it("deep-links the job, builds/copies a prompt, recovers from a parse failure and saves history", async () => {
    const ctx = createUiTestPlatform({ jobs: [JOB] }, { offline: true });
    renderAi(ctx.platform, "/ai?workflow=jd_analysis&jobId=1");
    await screen.findByTestId("ai-workflow-card");
    expect(screen.getByTestId("ai-offline-alert")).toBeInTheDocument();
    expect(screen.getByTestId("ai-mode-desc").textContent).toBe(
      t("browserAi.workbench.modeManualDesc"),
    );
    expect(screen.queryByTestId("ai-run-button")).toBeNull();
    fireEvent.click(screen.getByTestId("ai-generate-prompt"));
    const promptArea = (await screen.findByTestId("ai-prompt-text")) as HTMLTextAreaElement;
    await waitFor(() => expect(promptArea.value).toContain("Build reliable APIs"));
    fireEvent.click(screen.getByTestId("ai-copy-prompt"));
    await waitFor(() => expect(writeTextMock).toHaveBeenCalledWith(promptArea.value));

    fireEvent.change(screen.getByTestId("ai-raw-output"), { target: { value: "not json" } });
    fireEvent.click(screen.getByTestId("ai-parse-button"));
    await screen.findByTestId("ai-run-error");
    expect((screen.getByTestId("ai-raw-output") as HTMLTextAreaElement).value).toBe("not json");

    fireEvent.change(screen.getByTestId("ai-raw-output"), {
      target: { value: JSON.stringify(JD_RESULT) },
    });
    fireEvent.click(screen.getByTestId("ai-parse-button"));
    await screen.findByTestId("ai-result-view");
    expect(screen.getByText("Strong backend role")).toBeInTheDocument();
    expect(screen.getByTestId("ai-result-meta").textContent).toContain("deepseek-flash");

    fireEvent.click(screen.getByTestId("ai-action-save-history"));
    await screen.findByTestId("ai-history-list");
    const stored = ctx.prefs.raw("browser.ai.history") as Array<Record<string, unknown>>;
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      workflow: "jd_analysis",
      mode: "manual",
      jobId: 1,
      provider: "deepseek",
      model: "deepseek-flash",
    });
    expect(stored[0].title).toBe(`${t("browserAi.workflow.jd_analysis")} · Backend Engineer`);
    expect(JSON.stringify(stored)).not.toContain("apiKey");
    expect(ctx.prefs.raw("aiConsents")).toBeUndefined();
    expect(ctx.fetchImpl).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId(`ai-history-view-${String(stored[0].id)}`));
    await screen.findByTestId("ai-history-detail-modal");
    expect(screen.getByTestId("ai-history-result-view")).toBeInTheDocument();
  });

  it("creates a new resume from a generated result and does not auto-save history", async () => {
    const ctx = createUiTestPlatform(
      {
        jobs: [JOB],
        profiles: [
          {
            id: 1,
            entry_id: "p1",
            section_key: "summary",
            sort_order: 0,
            values: { "summary.content": "Five years of backend work" },
            revision: 1,
            deleted_at: null,
          },
        ],
      },
      { offline: true },
    );
    renderAi(ctx.platform, "/ai?workflow=resume_generate&jobId=1");
    await screen.findByTestId("ai-workflow-card");
    expect(screen.getByTestId("ai-profile-summary").textContent).toContain(
      t("browserAi.workbench.profileReady", { count: 1 }),
    );
    fireEvent.click(screen.getByTestId("ai-generate-prompt"));
    const promptArea = (await screen.findByTestId("ai-prompt-text")) as HTMLTextAreaElement;
    await waitFor(() => expect(promptArea.value).toContain("Five years of backend work"));
    const generated = {
      title: "AI Backend Resume",
      summary: "Backend engineer",
      experience: [{ company: "Acme", role: "Engineer", bullets: ["Built APIs"] }],
      projects: [],
      skills: ["SQL"],
    };
    fireEvent.change(screen.getByTestId("ai-raw-output"), {
      target: { value: JSON.stringify(generated) },
    });
    fireEvent.click(screen.getByTestId("ai-parse-button"));
    await screen.findByTestId("ai-result-view");
    fireEvent.click(screen.getByTestId("ai-action-create-resume"));
    await screen.findByTestId("ai-action-success");
    expect(ctx.db.resumes).toHaveLength(1);
    expect(ctx.db.resumes[0]).toMatchObject({
      title: "AI Backend Resume",
      jobId: 1,
      jobTitle: "Backend Engineer",
    });
    expect(JSON.stringify(ctx.db.resumes[0].content)).toContain("Built APIs");
    expect(ctx.prefs.raw("browser.ai.history")).toBeUndefined();
    expect(screen.getByTestId("ai-open-resumes")).toBeInTheDocument();
  });
  it("writes a polished field back to the resume selected by deep link", async () => {
    const ctx = createUiTestPlatform(
      { resumes: [{ id: 5, title: "My Resume", content: JSON.stringify(POLISH_DOC) }] },
      { offline: true },
    );
    renderAi(ctx.platform, "/ai?workflow=resume_polish&resumeId=5");
    await screen.findByTestId("ai-workflow-card");
    await screen.findByTestId("ai-polish-field-select");
    fireEvent.click(screen.getByTestId("ai-generate-prompt"));
    const promptArea = (await screen.findByTestId("ai-prompt-text")) as HTMLTextAreaElement;
    await waitFor(() => expect(promptArea.value).toContain("Original summary text"));
    fireEvent.change(screen.getByTestId("ai-raw-output"), {
      target: { value: JSON.stringify({ polished: "Polished summary text", notes: ["Tighter"] }) },
    });
    fireEvent.click(screen.getByTestId("ai-parse-button"));
    await screen.findByTestId("ai-result-view");
    fireEvent.click(screen.getByTestId("ai-action-write-back"));
    await screen.findByTestId("ai-action-success");
    const row = ctx.db.resumes.find((resume) => resume.id === 5);
    expect(JSON.stringify(row?.content)).toContain("Polished summary text");
    expect(row?.revision).toBe(1);
    expect((screen.getByTestId("ai-action-write-back") as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("AiPage direct mode, consent and keys", () => {
  it("remembers the key, asks consent once for the exact scope and runs with it", async () => {
    const fetchImpl = vi.fn(async () => openAiText(JSON.stringify(JD_RESULT)));
    const ctx = createUiTestPlatform({ jobs: [JOB] }, { fetchImpl });
    renderAi(ctx.platform, "/ai?workflow=jd_analysis&jobId=1");
    await screen.findByTestId("ai-workflow-card");
    const keyInput = screen.getByLabelText(t("browserAi.config.apiKey")) as HTMLInputElement;
    fireEvent.change(keyInput, { target: { value: "sk-ui-secret-123" } });
    fireEvent.click(screen.getByTestId("ai-config-remember-key"));
    fireEvent.click(screen.getByTestId("ai-config-save"));
    await waitFor(() =>
      expect(ctx.secrets.records.get("ai.apiKey")?.value).toBe("sk-ui-secret-123"),
    );
    await waitFor(() =>
      expect(screen.getByTestId("ai-config-key-status").textContent).toContain(
        t("browserAi.config.keyRemembered"),
      ),
    );
    expect((screen.getByLabelText(t("browserAi.config.apiKey")) as HTMLInputElement).value).toBe(
      "",
    );
    const storedConfig = ctx.prefs.raw("aiConfig") as Record<string, unknown>;
    expect(storedConfig).toMatchObject({
      provider: "deepseek",
      protocol: "openai",
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-flash",
    });
    expect(storedConfig).not.toHaveProperty("apiKey");
    expect(JSON.stringify(storedConfig)).not.toContain("sk-ui-secret-123");

    fireEvent.click(screen.getByTestId("ai-run-button"));
    await screen.findByTestId("ai-consent-modal");
    expect(screen.getByTestId("ai-consent-scope-job")).toBeInTheDocument();
    expect(screen.getByTestId("ai-consent-intro").textContent).toContain("deepseek-flash");
    expect(screen.getByTestId("ai-consent-not-sent").textContent).toContain(
      t("browserAi.consent.notSent1"),
    );
    expect(fetchImpl).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("ai-consent-agree"));
    await screen.findByTestId("ai-result-view");
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    const call = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).toBe("https://api.deepseek.com/chat/completions");
    expect((call[1].headers as Record<string, string>).Authorization).toBe(
      "Bearer sk-ui-secret-123",
    );
    expect(String(call[1].body)).toContain("Build reliable APIs");
    expect(String(call[1].body)).not.toContain("sk-ui-secret-123");
    expect(screen.getByText("Strong backend role")).toBeInTheDocument();
    const records = ctx.prefs.raw("aiConsents") as Array<Record<string, unknown>>;
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      workflow: "jd_analysis",
      providerKey: "openai|deepseek|https://api.deepseek.com",
      scopes: ["job"],
    });
    expect(JSON.stringify(records)).not.toContain("sk-ui-secret-123");
  });

  it("deletes the remembered key from the config card", async () => {
    const ctx = createUiTestPlatform({ jobs: [] });
    await ctx.platform.ai.rememberKey("sk-delete-me");
    renderAi(ctx.platform, "/ai?workflow=jd_analysis");
    await screen.findByTestId("ai-config-card");
    await waitFor(() =>
      expect(screen.getByTestId("ai-config-key-status").textContent).toContain(
        t("browserAi.config.keyRemembered"),
      ),
    );
    fireEvent.click(screen.getByTestId("ai-config-delete-key"));
    const buttons = await screen.findAllByRole("button", {
      name: t("browserAi.config.deleteKeyOk"),
    });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(ctx.secrets.records.has("ai.apiKey")).toBe(false));
    await waitFor(() =>
      expect(screen.getByTestId("ai-config-key-status").textContent).toContain(
        t("browserAi.config.keyNotRemembered"),
      ),
    );
  });
});
