// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { QUESTION_BANK_TYPES } from "../../../../types/interview";
import zhCommon from "../../../../i18n/messages/browser/zh-CN.common";
import zhInterview from "../../../../i18n/messages/browser/zh-CN.interview";
import { BrowserPlatformProvider } from "../../../platform/context";
import InterviewPage from "../InterviewPage";
import { FakeInterviewDb, createFakePlatform } from "./fakeInterviewDb";

function AiProbe() {
  const location = useLocation();
  return <div data-testid="ai-route">{location.search}</div>;
}

function renderInterview(db: FakeInterviewDb, entry = "/interview") {
  return render(
    <AntdApp>
      <BrowserPlatformProvider platform={createFakePlatform(db)}>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/interview" element={<InterviewPage />} />
            <Route path="/ai" element={<AiProbe />} />
          </Routes>
        </MemoryRouter>
      </BrowserPlatformProvider>
    </AntdApp>,
  );
}

const jobSeed = { id: 7, title: "Platform Engineer", company: "Acme", deleted_at: null };

/** Ant Design inserts a space between two Chinese characters inside buttons. */
function retryButtonName(): RegExp {
  return new RegExp(zhCommon["browserCommon.common.retry"].split("").join("\\s*"));
}

describe("InterviewPage", () => {
  it("opens on prep, switches tabs, shows the empty state and links to AI prep", async () => {
    const db = new FakeInterviewDb({ jobs: [jobSeed] });
    renderInterview(db);

    expect(await screen.findByTestId("interview-page")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: zhInterview["browserInterview.page.title"] }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("interview-tab-prep")).toBeInTheDocument();
    expect(screen.getByTestId("interview-tab-records")).toBeInTheDocument();
    expect(screen.getByTestId("interview-tab-reviews")).toBeInTheDocument();
    expect(await screen.findByTestId("prep-add-button")).toBeInTheDocument();
    expect(screen.getByTestId("prep-ai-job-select")).toBeInTheDocument();
    expect(screen.getByText(zhInterview["browserInterview.prep.emptyDesc"])).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("interview-tab-records"));
    expect(await screen.findByTestId("record-add-button")).toBeInTheDocument();
    expect(screen.getByText(zhInterview["browserInterview.record.emptyDesc"])).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("interview-ai-prep-button"));
    const probe = await screen.findByTestId("ai-route");
    expect(probe.textContent).toBe("?workflow=interview_prep");
  });

  it("honours ?tab= and carries a deep-linked jobId into the AI prep link", async () => {
    const db = new FakeInterviewDb({ jobs: [jobSeed] });
    renderInterview(db, "/interview?tab=records&jobId=7");

    expect(await screen.findByTestId("record-add-button")).toBeInTheDocument();
    expect(screen.queryByTestId("prep-add-button")).toBeNull();
    fireEvent.click(screen.getByTestId("interview-ai-prep-button"));
    const probe = await screen.findByTestId("ai-route");
    expect(probe.textContent).toBe("?workflow=interview_prep&jobId=7");
  });

  it("lists an interview record and opens its read-only detail modal", async () => {
    const db = new FakeInterviewDb({
      experiences: [
        {
          id: 5,
          title: "Backend interview",
          company: "Acme",
          position: "Backend Engineer",
          job_id: null,
          content: "Discussed caching layers",
          questions: JSON.stringify(["Why cache?", "How to evict?"]),
          tags: JSON.stringify(["redis"]),
          source: "self",
          difficulty: "mid",
          round_type: "tech",
          interview_date: "2026-12-01",
          created_at: "2026-12-28 10:00:00",
          updated_at: "2026-12-28 11:00:00",
          deleted_at: null,
        },
      ],
      reviews: [
        {
          id: 9,
          job_id: null,
          job_title: "Platform Engineer",
          company: "Acme",
          resume_id: null,
          resume_title: "",
          questions: JSON.stringify(["Design a queue"]),
          analysis: JSON.stringify({
            question: "Design a queue",
            framework: "Clarify then design",
            key_points: ["Throughput", "Backpressure"],
            follow_up: ["Why not Kafka?"],
            pitfalls: ["Ignoring ordering"],
            custom_flag: { kept: true },
          }),
          suggestions: JSON.stringify([
            { priority: "high", section: "skills", issue: "x", suggestion: "y", evidence: [] },
          ]),
          model: "manual",
          created_at: "2026-12-28 10:00:00",
          updated_at: "2026-12-28 11:00:00",
          deleted_at: null,
        },
      ],
    });
    renderInterview(db, "/interview?tab=records");

    const card = await screen.findByTestId("record-card-5");
    expect(card).toHaveTextContent("Backend interview");
    expect(card).toHaveTextContent("Acme");
    expect(card).toHaveTextContent("Backend Engineer");
    fireEvent.click(screen.getByTestId("record-view-5"));
    const detail = await screen.findByTestId("record-detail-modal");
    expect(detail).toHaveTextContent("Discussed caching layers");
    expect(detail).toHaveTextContent("Why cache?");
    expect(detail).toHaveTextContent("How to evict?");
  });

  it("renders the review tab with summary and preserved analysis keys", async () => {
    const db = new FakeInterviewDb({
      reviews: [
        {
          id: 9,
          job_id: null,
          job_title: "Platform Engineer",
          company: "Acme",
          resume_id: null,
          resume_title: "",
          questions: JSON.stringify(["Design a queue", "How to shard?"]),
          analysis: JSON.stringify({
            question: "Design a queue",
            framework: "Clarify then design",
            key_points: ["Throughput", "Backpressure"],
            follow_up: ["Why not Kafka?"],
            pitfalls: ["Ignoring ordering"],
            custom_flag: { kept: true },
          }),
          suggestions: JSON.stringify([
            { priority: "high", section: "skills", issue: "x", suggestion: "y", evidence: [] },
          ]),
          model: "manual",
          created_at: "2026-12-28 10:00:00",
          updated_at: "2026-12-28 11:00:00",
          deleted_at: null,
        },
      ],
    });
    renderInterview(db, "/interview?tab=reviews");

    const card = await screen.findByTestId("review-card-9");
    expect(card).toHaveTextContent("Acme");
    expect(card).toHaveTextContent("Platform Engineer");
    expect(card).toHaveTextContent("Design a queue");
    fireEvent.click(screen.getByTestId("review-view-9"));
    const detail = await screen.findByTestId("review-detail-modal");
    expect(detail).toHaveTextContent("Clarify then design");
    expect(detail).toHaveTextContent("Backpressure");
    expect(screen.getByTestId("review-unknown-analysis")).toHaveTextContent("custom_flag");
    expect(screen.getByTestId("review-suggestions-json")).toHaveTextContent("skills");
  });

  it("shows a localized error with retry and recovers", async () => {
    const db = new FakeInterviewDb({ failReadsOnce: true });
    renderInterview(db);

    const error = await screen.findByTestId("interview-error");
    expect(error).toHaveTextContent(zhCommon["browserCommon.error.generic"]);
    expect(screen.queryByTestId("prep-add-button")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: retryButtonName() }));
    expect(await screen.findByTestId("prep-add-button")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("interview-error")).toBeNull());
  });

  it("creates a manual prep set through the modal and reloads the list", async () => {
    const db = new FakeInterviewDb();
    renderInterview(db);

    fireEvent.click(await screen.findByTestId("prep-add-button"));
    expect(await screen.findByTestId("prep-form-modal")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("prep-title-input"), { target: { value: "Cache prep" } });
    expect(screen.queryAllByTestId("prep-question-input")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("prep-add-question-0"));
    const questionInputs = await screen.findAllByTestId("prep-question-input");
    expect(questionInputs).toHaveLength(1);
    fireEvent.change(questionInputs[0], { target: { value: "How does a cache warm up?" } });
    fireEvent.change(screen.getByTestId("prep-purpose-input"), {
      target: { value: "Check depth" },
    });
    fireEvent.click(screen.getByTestId("prep-save-button"));

    await waitFor(() => expect(db.preps).toHaveLength(1));
    expect(db.preps[0]).toMatchObject({ job_title: "Cache prep", model: "manual" });
    const stored = JSON.parse(String(db.preps[0].groups)) as {
      type: string;
      questions: { question: string; purpose: string; answer_hint: string }[];
    }[];
    expect(stored.map((group) => group.type)).toEqual([...QUESTION_BANK_TYPES]);
    expect(stored[0].questions).toEqual([
      { question: "How does a cache warm up?", purpose: "Check depth", answer_hint: "" },
    ]);
    expect(stored[1].questions).toEqual([]);
    expect(stored[2].questions).toEqual([]);
    expect(await screen.findByTestId("prep-card-1")).toHaveTextContent("Cache prep");
  });

  it("edits a prep set, prefills its groups and updates the stored record", async () => {
    const stored = JSON.stringify([
      {
        type: QUESTION_BANK_TYPES[0],
        questions: [{ question: "Old question", purpose: "P", answer_hint: "H" }],
      },
    ]);
    const db = new FakeInterviewDb({
      preps: [
        {
          id: 4,
          job_id: null,
          job_title: "Old prep",
          company: "",
          resume_id: null,
          resume_title: "",
          groups: stored,
          model: "deepseek",
          created_at: "2026-12-28 10:00:00",
          updated_at: "2026-12-28 11:00:00",
          deleted_at: null,
        },
      ],
    });
    renderInterview(db);

    fireEvent.click(await screen.findByTestId("prep-edit-4"));
    expect(await screen.findByTestId("prep-form-modal")).toBeInTheDocument();
    const question = await screen.findByTestId("prep-question-input");
    expect(question).toHaveValue("Old question");
    fireEvent.change(question, { target: { value: "New question" } });
    fireEvent.change(screen.getByTestId("prep-title-input"), { target: { value: "New prep" } });
    fireEvent.click(screen.getByTestId("prep-save-button"));

    await waitFor(() =>
      expect(db.writes.some((write) => write.sql.startsWith("UPDATE question_bank_record"))).toBe(
        true,
      ),
    );
    const update = db.writes[db.writes.length - 1];
    expect(update.params[1]).toBe("New prep");
    expect(update.params[6]).toBe("deepseek");
    const savedGroups = JSON.parse(String(db.preps[0].groups)) as {
      questions: { question: string }[];
    }[];
    expect(savedGroups[0].questions[0].question).toBe("New question");
    expect(await screen.findByTestId("prep-card-4")).toHaveTextContent("New prep");
  });

  it("edits a review while preserving unknown analysis keys and stored suggestions", async () => {
    const suggestion = {
      priority: "high",
      section: "skills",
      issue: "x",
      suggestion: "y",
      evidence: [],
    };
    const db = new FakeInterviewDb({
      reviews: [
        {
          id: 8,
          job_id: null,
          job_title: "Engineer",
          company: "Acme",
          resume_id: null,
          resume_title: "",
          questions: JSON.stringify(["Q1"]),
          analysis: JSON.stringify({
            question: "Focus",
            framework: "STAR",
            key_points: ["A"],
            follow_up: ["F"],
            pitfalls: ["P"],
            custom_flag: { kept: true },
          }),
          suggestions: JSON.stringify([suggestion]),
          model: "deepseek",
          created_at: "2026-12-28 10:00:00",
          updated_at: "2026-12-28 11:00:00",
          deleted_at: null,
        },
      ],
    });
    renderInterview(db, "/interview?tab=reviews");

    fireEvent.click(await screen.findByTestId("review-edit-8"));
    expect(await screen.findByTestId("review-form-modal")).toBeInTheDocument();
    const keyPoints = await screen.findByTestId("review-keypoints-input");
    expect(keyPoints).toHaveValue("A");
    fireEvent.change(keyPoints, { target: { value: "A1\nA2" } });
    fireEvent.click(screen.getByTestId("review-save-button"));

    await waitFor(() =>
      expect(
        db.writes.some((write) => write.sql.startsWith("UPDATE interview_review_record")),
      ).toBe(true),
    );
    const update = db.writes[db.writes.length - 1];
    expect(update.sql).toContain("model = 'manual'");
    expect(JSON.parse(String(update.params[6]))).toMatchObject({
      question: "Focus",
      framework: "STAR",
      key_points: ["A1", "A2"],
      follow_up: ["F"],
      pitfalls: ["P"],
      custom_flag: { kept: true },
    });
    expect(JSON.parse(String(update.params[7]))).toEqual([suggestion]);
    expect(await screen.findByTestId("review-card-8")).toBeInTheDocument();
  });

  it("keeps the record form open on a save failure and retries the same write", async () => {
    const db = new FakeInterviewDb({ failWritesOnce: true });
    renderInterview(db, "/interview?tab=records");

    fireEvent.click(await screen.findByTestId("record-add-button"));
    expect(await screen.findByTestId("record-form-modal")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("record-title-input"), {
      target: { value: "Failed then saved" },
    });
    fireEvent.change(screen.getByTestId("record-questions-input"), {
      target: { value: "Q1\n\nQ2" },
    });
    fireEvent.click(screen.getByTestId("record-save-button"));

    const error = await screen.findByTestId("interview-error");
    expect(error).toHaveTextContent(zhCommon["browserCommon.error.generic"]);
    expect(db.experiences).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: retryButtonName() }));

    await waitFor(() => expect(db.experiences).toHaveLength(1));
    const row = db.experiences[0];
    expect(row.title).toBe("Failed then saved");
    expect(JSON.parse(String(row.questions))).toEqual(["Q1", "Q2"]);
    expect(row.source).toBe("self");
    expect(await screen.findByTestId("record-card-1")).toHaveTextContent("Failed then saved");
  });

  it("requires explicit confirmation before hard-deleting an interview record", async () => {
    const db = new FakeInterviewDb({
      experiences: [
        {
          id: 6,
          title: "Delete me",
          company: "Acme",
          position: "Engineer",
          job_id: null,
          content: "notes",
          questions: JSON.stringify(["Q1"]),
          tags: JSON.stringify([]),
          source: "self",
          difficulty: "",
          round_type: "",
          interview_date: "",
          created_at: "2026-12-28 10:00:00",
          updated_at: "2026-12-28 11:00:00",
          deleted_at: null,
        },
      ],
    });
    renderInterview(db, "/interview?tab=records");

    await screen.findByTestId("record-card-6");
    fireEvent.click(screen.getByTestId("record-delete-6"));
    const body = await screen.findByTestId("record-delete-confirm-body");
    expect(body).toHaveTextContent("Delete me");
    expect(body).toHaveTextContent("1");
    expect(db.experiences).toHaveLength(1);

    fireEvent.click(
      screen.getByRole("button", {
        name: zhInterview["browserInterview.record.deleteConfirmAction"],
      }),
    );
    await waitFor(() => expect(db.experiences).toHaveLength(0));
    expect(db.writes[db.writes.length - 1]).toEqual({
      sql: "DELETE FROM interview_experience WHERE id = ?",
      params: [6],
    });
    expect(await screen.findByTestId("record-add-button")).toBeInTheDocument();
  });
});
