// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { BrowserPlatformProvider } from "../../../platform/context";
import type { BrowserPlatform } from "../../../platform/contracts";
import { t } from "../../../../i18n";
import ResumesPage from "../ResumesPage";
import { createResumeFromProfile, softDeleteResume } from "../repository";
import {
  createResumeTestDb,
  insertLegacyResume,
  readResume,
  seedDefaultProfile,
  seedJob,
  type ResumeTestDb,
} from "./resumeTestDb";

let harness: ResumeTestDb | null = null;
let printSpy: ReturnType<typeof vi.fn>;
let downloads: string[];

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="route-location">{location.pathname + location.search}</div>;
}

function renderResumes(platform: BrowserPlatform, initialEntry = "/resumes") {
  return render(
    <BrowserPlatformProvider platform={platform}>
      <AntdApp>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route
              path="/resumes"
              element={
                <>
                  <ResumesPage />
                  <LocationProbe />
                </>
              }
            />
            <Route path="/ai" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>
      </AntdApp>
    </BrowserPlatformProvider>,
  );
}

async function setup(): Promise<{ harness: ResumeTestDb; platform: BrowserPlatform }> {
  const created = await createResumeTestDb();
  harness = created;
  seedJob(created, { id: 7, title: "Backend Engineer", company: "Acme" });
  seedDefaultProfile(created);
  return { harness: created, platform: { db: created.db } as unknown as BrowserPlatform };
}

beforeEach(() => {
  printSpy = vi.fn();
  Object.defineProperty(window, "print", {
    configurable: true,
    writable: true,
    value: printSpy,
  });
  downloads = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push(this.download);
  });
});

afterEach(() => {
  document.body.classList.remove("resume-printing");
  window.dispatchEvent(new Event("afterprint"));
  harness?.close();
  harness = null;
});

describe("ResumesPage", () => {
  it("creates from the profile, edits the body, previews, prints, exports and opens AI polish", async () => {
    const { harness: db, platform } = await setup();
    renderResumes(platform);
    expect(screen.getByTestId("resumes-page")).toBeInTheDocument();
    await screen.findByTestId("resumes-empty");
    expect(screen.getByTestId("resumes-empty-create")).toBeInTheDocument();
    expect(screen.getByTestId("resume-ai-generate")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("resumes-create-button"));
    await screen.findByTestId("resume-editor-modal");
    expect(screen.getByTestId("resume-template-select")).toBeInTheDocument();

    // Empty title is rejected inline and writes nothing.
    fireEvent.click(screen.getByTestId("resume-save-button"));
    await waitFor(() =>
      expect(document.body.textContent).toContain(t("browserResumes.validation.titleRequired")),
    );
    expect(
      Number((await db.db.get<{ c: number }>("SELECT COUNT(*) AS c FROM resume_record"))?.c),
    ).toBe(0);

    fireEvent.change(screen.getByTestId("resume-title-input"), {
      target: { value: "Ada Backend Resume" },
    });
    fireEvent.change(screen.getByTestId("resume-note-input"), {
      target: { value: "focused on platform" },
    });
    fireEvent.mouseDown(screen.getByTestId("resume-job-select"));
    fireEvent.click(await screen.findByText("Backend Engineer · Acme"));
    fireEvent.mouseDown(screen.getByTestId("resume-template-select"));
    fireEvent.click(await screen.findByText(t("browserResumes.template.scholar.name")));
    await waitFor(() =>
      expect(document.body.textContent).toContain(t("browserResumes.template.scholar.desc")),
    );
    fireEvent.click(screen.getByTestId("resume-save-button"));
    const card = await screen.findByTestId("resume-card-1");
    expect(within(card).getByText("Ada Backend Resume")).toBeInTheDocument();
    expect(card.tagName).toBe("TR");
    expect(within(card).getByTestId("resume-preview-1")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("resume-editor-modal")).toBeNull());
    const createdRow = readResume(db, 1);
    expect(createdRow?.template).toBe("scholar");
    expect(createdRow?.job_id).toBe(7);
    expect(createdRow?.job_title).toBe("Backend Engineer");
    expect(createdRow?.company).toBe("Acme");
    expect(createdRow?.note).toBe("focused on platform");
    expect(String(createdRow?.content)).toContain("Built the difference engine pipeline");

    // Edit: title, one bullet text, delete the other bullet, add a new bullet.
    fireEvent.click(screen.getByTestId("resume-edit-1"));
    await screen.findByTestId("resume-body-editor");
    fireEvent.change(screen.getByTestId("resume-title-input"), {
      target: { value: "Ada Backend Resume v2" },
    });
    fireEvent.change(screen.getByTestId("resume-item-1-0-3"), {
      target: { value: "Shipped the engine" },
    });
    fireEvent.click(screen.getByTestId("resume-remove-item-1-0-4"));
    fireEvent.click(screen.getByTestId("resume-add-bullet-1-0"));
    await screen.findByTestId("resume-item-1-0-4");
    fireEvent.change(screen.getByTestId("resume-item-1-0-4"), {
      target: { value: "Added reliability tests" },
    });
    fireEvent.click(screen.getByTestId("resume-save-button"));
    await waitFor(() => expect(screen.queryByTestId("resume-editor-modal")).toBeNull());
    await waitFor(() =>
      expect(
        within(screen.getByTestId("resume-card-1")).getByText("Ada Backend Resume v2"),
      ).toBeInTheDocument(),
    );
    const updatedRow = readResume(db, 1);
    expect(updatedRow?.revision).toBe(1);
    const updatedContent = String(updatedRow?.content);
    expect(updatedContent).toContain("Shipped the engine");
    expect(updatedContent).toContain("Added reliability tests");
    expect(updatedContent).not.toContain("Cut latency by half");

    // Preview, print, export and AI polish.
    fireEvent.click(screen.getByTestId("resume-preview-1"));
    await screen.findByTestId("resume-preview-modal");
    const preview = screen.getByTestId("resume-preview-document");
    expect(preview).toHaveClass("rf-resume-paper", "rf-tpl-scholar");
    expect(preview).toHaveTextContent("Ada Lovelace");
    expect(preview).toHaveTextContent("Shipped the engine");
    expect(screen.getByTestId("resume-ai-polish")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("resume-print-button"));
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(document.body.classList.contains("resume-printing")).toBe(true);
    expect(document.querySelector(".resume-print-root")).not.toBeNull();
    await act(async () => {
      window.dispatchEvent(new Event("afterprint"));
    });
    await waitFor(() => expect(document.body.classList.contains("resume-printing")).toBe(false));
    await waitFor(() => expect(document.querySelector(".resume-print-root")).toBeNull());

    fireEvent.click(screen.getByTestId("resume-export-html"));
    fireEvent.click(screen.getByTestId("resume-export-md"));
    fireEvent.click(screen.getByTestId("resume-export-json"));
    expect(downloads).toEqual([
      "Ada Backend Resume v2-scholar.html",
      "Ada Backend Resume v2-scholar.md",
      "Ada Backend Resume v2-scholar.json",
    ]);

    fireEvent.click(screen.getByTestId("resume-ai-polish"));
    expect(await screen.findByTestId("route-location")).toHaveTextContent(
      "/ai?workflow=resume_polish&resumeId=1",
    );
  });

  it("searches, deletes into trash after confirmation, restores and syncs ?view=trash", async () => {
    const { harness: db, platform } = await setup();
    await createResumeFromProfile(db.db, {
      title: "Backend Alpha",
      jobId: 7,
      template: "classic",
      language: "zh-CN",
      note: "referral",
    });
    await createResumeFromProfile(db.db, {
      title: "Design Beta",
      jobId: null,
      template: "modern",
      language: "en-US",
      note: "searchable-note",
    });
    renderResumes(platform);
    await screen.findByTestId("resume-card-1");
    expect(screen.getByTestId("resume-card-2")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("resumes-search"), {
      target: { value: "searchable-note" },
    });
    await waitFor(() => expect(screen.queryByTestId("resume-card-1")).toBeNull());
    expect(screen.getByTestId("resume-card-2")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("resumes-search"), {
      target: { value: "no-such-resume" },
    });
    await screen.findByTestId("resumes-empty");
    fireEvent.click(screen.getByTestId("resumes-empty-clear"));
    await screen.findByTestId("resume-card-1");

    fireEvent.click(screen.getByTestId("resume-delete-1"));
    const confirm = await screen.findByTestId("resume-delete-confirm");
    expect(screen.getByText(t("browserResumes.delete.description"))).toBeInTheDocument();
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.queryByTestId("resume-card-1")).toBeNull());
    expect(readResume(db, 1)?.deleted_at).not.toBeNull();
    expect(readResume(db, 1)?.updated_at).toBe(readResume(db, 1)?.deleted_at);

    fireEvent.click(screen.getByTestId("resume-trash-toggle"));
    await waitFor(() =>
      expect(screen.getByTestId("route-location")).toHaveTextContent("/resumes?view=trash"),
    );
    await screen.findByTestId("resume-card-1");
    expect(screen.queryByTestId("resume-card-2")).toBeNull();
    expect(screen.queryByTestId("resume-edit-1")).toBeNull();
    expect(screen.queryByTestId("resume-delete-1")).toBeNull();

    fireEvent.click(screen.getByTestId("resume-restore-1"));
    await screen.findByTestId("resumes-empty");
    expect(readResume(db, 1)?.deleted_at).toBeNull();

    fireEvent.click(screen.getByTestId("resume-trash-toggle"));
    await waitFor(() =>
      expect(screen.getByTestId("route-location")).toHaveTextContent(/^\/resumes$/),
    );
    await screen.findByTestId("resume-card-1");
    expect(screen.getByTestId("resume-card-2")).toBeInTheDocument();
  });

  it("opens the deep linked trash view and routes AI generation to /ai", async () => {
    const { harness: db, platform } = await setup();
    await createResumeFromProfile(db.db, {
      title: "Trashed Resume",
      jobId: null,
      template: "classic",
      language: "zh-CN",
    });
    await softDeleteResume(db.db, 1);
    renderResumes(platform, "/resumes?view=trash");
    await screen.findByTestId("resume-card-1");
    expect(screen.getByTestId("resume-trash-toggle")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("resume-restore-1")).toBeInTheDocument();
    expect(screen.queryByTestId("resume-delete-1")).toBeNull();

    fireEvent.click(screen.getByTestId("resume-trash-toggle"));
    await screen.findByTestId("resumes-empty");
    fireEvent.click(screen.getByTestId("resume-ai-generate"));
    expect(await screen.findByTestId("route-location")).toHaveTextContent(
      "/ai?workflow=resume_generate",
    );
  });

  it("carries the selected job into the AI generate link", async () => {
    const { platform } = await setup();
    renderResumes(platform);
    await screen.findByTestId("resumes-empty");
    fireEvent.click(screen.getByTestId("resumes-create-button"));
    await screen.findByTestId("resume-editor-modal");
    fireEvent.mouseDown(screen.getByTestId("resume-job-select"));
    fireEvent.click(await screen.findByText("Backend Engineer · Acme"));
    fireEvent.click(screen.getByTestId("resumes-create-ai-generate"));
    expect(await screen.findByTestId("route-location")).toHaveTextContent(
      "/ai?workflow=resume_generate&jobId=7",
    );
  });

  it("hydrates the search box from ?q= and keeps typing in sync with the URL", async () => {
    const { harness: db, platform } = await setup();
    await createResumeFromProfile(db.db, {
      title: "Backend Alpha",
      jobId: 7,
      template: "classic",
      language: "zh-CN",
      note: "referral",
    });
    await createResumeFromProfile(db.db, {
      title: "Design Beta",
      jobId: null,
      template: "modern",
      language: "en-US",
      note: "searchable-note",
    });
    renderResumes(platform, "/resumes?q=Design");
    expect(screen.getByTestId("resumes-search")).toHaveValue("Design");
    await screen.findByTestId("resume-card-2");
    expect(screen.queryByTestId("resume-card-1")).toBeNull();
    expect(screen.getByTestId("route-location")).toHaveTextContent("/resumes?q=Design");

    fireEvent.change(screen.getByTestId("resumes-search"), { target: { value: "Backend" } });
    await waitFor(() => expect(screen.queryByTestId("resume-card-2")).toBeNull());
    expect(screen.getByTestId("resume-card-1")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId("route-location")).toHaveTextContent("/resumes?q=Backend"),
    );

    fireEvent.change(screen.getByTestId("resumes-search"), { target: { value: "" } });
    await waitFor(() => expect(screen.getByTestId("resume-card-2")).toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getByTestId("route-location")).toHaveTextContent(/^\/resumes$/),
    );
  });

  it("keeps non-v2 content read-only, exports raw JSON and preserves it when metadata is saved", async () => {
    const { harness: db, platform } = await setup();
    const rawContent = '{ "version": 1, "name": "Legacy Person" }';
    insertLegacyResume(db, {
      title: "Legacy Resume",
      content: rawContent,
      documentVersion: 1,
      template: "classic",
    });
    renderResumes(platform);
    await screen.findByTestId("resume-card-1");

    fireEvent.click(screen.getByTestId("resume-preview-1"));
    await screen.findByTestId("resume-preview-modal");
    expect(screen.getByTestId("resume-non-v2-notice")).toBeInTheDocument();
    expect(screen.getByTestId("resume-preview-raw")).toHaveTextContent('"Legacy Person"');
    expect(screen.queryByTestId("resume-print-button")).toBeNull();
    expect(screen.queryByTestId("resume-export-html")).toBeNull();
    expect(screen.queryByTestId("resume-ai-polish")).toBeNull();
    fireEvent.click(screen.getByTestId("resume-export-json"));
    expect(downloads).toEqual(["Legacy Resume-classic.json"]);

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByTestId("resume-preview-modal")).toBeNull());

    fireEvent.click(screen.getByTestId("resume-edit-1"));
    await screen.findByTestId("resume-editor-modal");
    expect(screen.getByTestId("resume-body-readonly")).toBeInTheDocument();
    expect(screen.queryByTestId("resume-body-editor")).toBeNull();
    fireEvent.change(screen.getByTestId("resume-title-input"), {
      target: { value: "Legacy Resume Renamed" },
    });
    fireEvent.click(screen.getByTestId("resume-save-button"));
    await waitFor(() => expect(screen.queryByTestId("resume-editor-modal")).toBeNull());
    await screen.findByTestId("resume-card-1");
    const row = readResume(db, 1);
    expect(row?.title).toBe("Legacy Resume Renamed");
    expect(row?.content).toBe(rawContent);
    expect(row?.document_version).toBe(1);
    expect(row?.revision).toBe(1);
  });

  it("opens a resume deep link with view and q preserved, then clears only resume_id on close", async () => {
    const { harness: db, platform } = await setup();
    await createResumeFromProfile(db.db, {
      title: "Deep Link Resume",
      jobId: 7,
      template: "classic",
      language: "zh-CN",
      note: "linked",
    });
    await softDeleteResume(db.db, 1);
    renderResumes(platform, "/resumes?view=trash&q=no-match&resume_id=1");

    await screen.findByTestId("resume-preview-modal");
    expect(screen.getByTestId("resume-preview-document")).toHaveTextContent("Ada Lovelace");
    expect(screen.getByTestId("resumes-search")).toHaveValue("no-match");
    expect(screen.getByTestId("route-location")).toHaveTextContent(
      "/resumes?view=trash&q=no-match&resume_id=1",
    );

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByTestId("resume-preview-modal")).toBeNull());
    await waitFor(() =>
      expect(screen.getByTestId("route-location")).toHaveTextContent(
        "/resumes?view=trash&q=no-match",
      ),
    );
    expect(screen.getByTestId("resumes-empty")).toBeInTheDocument();
  });

  it("ignores a malformed resume_id deep link and keeps the normal list usable", async () => {
    const { platform } = await setup();
    renderResumes(platform, "/resumes?resume_id=abc");

    await screen.findByTestId("resumes-empty");
    expect(screen.queryByTestId("resume-preview-modal")).toBeNull();
    expect(screen.getByTestId("route-location")).toHaveTextContent("/resumes?resume_id=abc");
  });
});
