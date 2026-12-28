// SPDX-License-Identifier: Apache-2.0
/** Jobs page integration tests: real SQLite repository + real AntD page in jsdom. */
import { App as AntdApp } from "antd";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { initSqlEngine, SqliteConnection, type SqlParam } from "../../core/sqlite";
import { BrowserError } from "../../core/errors";
import { BrowserPlatformProvider } from "../../platform/context";
import type { BrowserDatabasePort, BrowserPlatform, DbSession } from "../../platform/contracts";
import { t } from "../../../i18n";
import { JOB_RECOGNITION_SOURCES, JOB_STATUS_OPEN } from "../../../types/job";
import { emptyJobInput, type JobInput } from "./jobFields";
import JobsPage from "./JobsPage";
import { createJob, getJob, softDeleteJob } from "./repository";

const DDL = `CREATE TABLE job (
  id INTEGER NOT NULL,
  title VARCHAR(128) NOT NULL, company VARCHAR(128) NOT NULL, location VARCHAR(64) NOT NULL,
  salary VARCHAR(64) NOT NULL, job_type VARCHAR(32) NOT NULL, description TEXT NOT NULL,
  requirements TEXT NOT NULL, additional_info TEXT NOT NULL, keywords JSON NOT NULL,
  source VARCHAR(64) NOT NULL, source_url VARCHAR(512) NOT NULL, posted_at VARCHAR(32) NOT NULL,
  status VARCHAR(16) NOT NULL, note TEXT NOT NULL, note_images JSON DEFAULT '[]' NOT NULL,
  favorite BOOLEAN NOT NULL, recognition_source VARCHAR(32) DEFAULT '' NOT NULL,
  origin_source VARCHAR(64) DEFAULT '' NOT NULL, created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL, deleted_at DATETIME, analysis_cache JSON DEFAULT '{}' NOT NULL,
  ghost_ignored BOOLEAN DEFAULT 0 NOT NULL, favorited_at DATETIME,
  favorited_at_estimated BOOLEAN DEFAULT 0 NOT NULL, queue_only BOOLEAN DEFAULT '0' NOT NULL,
  PRIMARY KEY (id)
)`;

const TIMESTAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

class MemoryDb {
  constructor(private readonly conn: SqliteConnection) {}
  all<T = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    return Promise.resolve(this.conn.all<T>(sql, params));
  }
  get<T = Record<string, SqlParam>>(sql: string, params: SqlParam[] = []): Promise<T | undefined> {
    return Promise.resolve(this.conn.get<T>(sql, params));
  }
  run(sql: string, params: SqlParam[] = []) {
    return Promise.resolve(this.conn.run(sql, params));
  }
  async mutate<T>(work: (tx: DbSession) => Promise<T> | T): Promise<T> {
    this.conn.exec("BEGIN IMMEDIATE;");
    try {
      const tx: DbSession = {
        all: async <R = Record<string, SqlParam>,>(sql: string, params: SqlParam[] = []) =>
          this.conn.all<R>(sql, params),
        get: async <R = Record<string, SqlParam>,>(sql: string, params: SqlParam[] = []) =>
          this.conn.get<R>(sql, params),
        run: async (sql: string, params: SqlParam[] = []) => this.conn.run(sql, params),
        exec: async (sql: string) => {
          this.conn.exec(sql);
        },
      };
      const result = await work(tx);
      this.conn.exec("COMMIT;");
      return result;
    } catch (error) {
      this.conn.exec("ROLLBACK;");
      throw error;
    }
  }
}

let engine: Awaited<ReturnType<typeof initSqlEngine>>;
let conn: SqliteConnection;
let db: BrowserDatabasePort;

beforeAll(async () => {
  engine = await initSqlEngine();
});

beforeEach(() => {
  conn = new SqliteConnection(engine);
  conn.exec(DDL + ";");
  db = new MemoryDb(conn) as unknown as BrowserDatabasePort;
});

afterEach(() => {
  conn.close();
});

function rawRow(id: number): Record<string, unknown> {
  return (conn.get<Record<string, unknown>>("SELECT * FROM job WHERE id = ?", [id]) ??
    {}) as Record<string, unknown>;
}

function rawCount(): number {
  return Number(conn.get<{ total: number }>("SELECT COUNT(*) AS total FROM job")?.total ?? 0);
}

async function seed(overrides: Partial<JobInput> & { title: string }) {
  const created = await createJob(db, { ...emptyJobInput(), ...overrides });
  if (!created) throw new Error();
  return created;
}

function LocationProbe() {
  const location = useLocation();
  return (
    <div data-testid="location-probe">
      {location.pathname}
      {location.search}
    </div>
  );
}

function renderJobs(initialEntry: string, targetDb: BrowserDatabasePort = db) {
  const platform = { db: targetDb } as unknown as BrowserPlatform;
  return render(
    <AntdApp>
      <BrowserPlatformProvider platform={platform}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route
              path="/jobs"
              element={
                <>
                  <JobsPage />
                  <LocationProbe />
                </>
              }
            />
            <Route path="/ai" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>
      </BrowserPlatformProvider>
    </AntdApp>,
  );
}

function locationText(): string {
  return screen.getByTestId("location-probe").textContent ?? "";
}

/** AntD inserts a visual space between two CJK characters in buttons. */
function spaceTolerant(label: string): RegExp {
  return new RegExp(
    [...label].map((char) => char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*"),
  );
}

describe("JobsPage", () => {
  it("applies favorite deep links and keeps the view while filtering", async () => {
    const alpha = await seed({ title: "Alpha Favorite", favorite: true });
    const beta = await seed({ title: "Beta Normal" });
    const gamma = await seed({ title: "Gamma Deleted" });
    await softDeleteJob(db, gamma.id);
    renderJobs("/jobs?favorite=1");
    await screen.findByTestId(`job-card-${alpha.id}`);
    expect(screen.queryByTestId(`job-card-${beta.id}`)).toBeNull();
    expect(screen.queryByTestId(`job-card-${gamma.id}`)).toBeNull();
    expect(screen.getByTestId("jobs-favorite-filter")).toBeChecked();
    expect(screen.getByTestId("jobs-filter-status")).toBeInTheDocument();
    expect(screen.getByTestId("jobs-filter-type")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("jobs-search"), { target: { value: "alpha" } });
    await waitFor(() => {
      expect(locationText()).toContain("q=alpha");
      expect(locationText()).toContain("favorite=1");
    });
    await screen.findByTestId(`job-card-${alpha.id}`);
    fireEvent.click(screen.getByTestId("jobs-trash-toggle"));
    await waitFor(() => {
      expect(locationText()).toContain("view=trash");
      expect(locationText()).toContain("q=alpha");
      expect(locationText()).toContain("favorite=1");
    });
    await screen.findByTestId("jobs-empty");
    expect(screen.queryByTestId(`job-card-${gamma.id}`)).toBeNull();
    fireEvent.click(screen.getByTestId("jobs-empty-back"));
    await waitFor(() => expect(locationText()).not.toContain("view=trash"));
    await screen.findByTestId(`job-card-${alpha.id}`);
  });

  it("creates, edits, soft deletes and restores a job through the UI", async () => {
    renderJobs("/jobs");
    await screen.findByTestId("jobs-empty");
    fireEvent.click(screen.getByTestId("jobs-create-button"));
    expect(await screen.findByTestId("job-form-modal")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("job-save-button"));
    expect(await screen.findByText(t("browserJobs.form.titleRequired"))).toBeInTheDocument();
    expect(rawCount()).toBe(0);
    fireEvent.change(await screen.findByTestId("job-title-input"), {
      target: { value: "UI Created Role" },
    });
    fireEvent.change(screen.getByTestId("job-company-input"), { target: { value: "Acme" } });
    fireEvent.change(screen.getByTestId("job-description-input"), {
      target: { value: "Build things" },
    });
    fireEvent.click(screen.getByTestId("job-save-button"));
    const createdCard = await screen.findByTestId("job-card-1");
    expect(createdCard).toHaveTextContent("UI Created Role");
    expect(createdCard.tagName).toBe("TR");
    expect(within(createdCard).getByTestId("job-edit-1")).toBeInTheDocument();
    const created = rawRow(1);
    expect(created.title).toBe("UI Created Role");
    expect(created.company).toBe("Acme");
    expect(created.description).toBe("Build things");
    expect(created.keywords).toBe("[]");
    expect(created.note_images).toBe("[]");
    expect(created.source).toBe("");
    expect(created.posted_at).toBe("");
    expect(created.recognition_source).toBe(JOB_RECOGNITION_SOURCES[0]);
    expect(created.status).toBe(JOB_STATUS_OPEN);
    expect(created.created_at).toMatch(TIMESTAMP);
    const createdAt = created.created_at;

    fireEvent.click(screen.getByTestId("job-edit-1"));
    const editTitle = await screen.findByTestId("job-title-input");
    expect(editTitle).toHaveValue("UI Created Role");
    fireEvent.change(editTitle, { target: { value: "UI Edited Role" } });
    fireEvent.click(screen.getByTestId("job-save-button"));
    await waitFor(() => expect(rawRow(1).title).toBe("UI Edited Role"));
    expect(rawRow(1).created_at).toBe(createdAt);
    await waitFor(() =>
      expect(screen.getByTestId("job-card-1")).toHaveTextContent("UI Edited Role"),
    );

    fireEvent.click(screen.getByTestId("job-delete-1"));
    const content = t("browserJobs.delete.content", { title: "UI Edited Role" });
    expect(await screen.findByText(content)).toBeInTheDocument();
    const confirmButtons = await screen.findAllByTestId("jobs-delete-confirm");
    expect(confirmButtons).toHaveLength(1);
    fireEvent.click(confirmButtons[0]);
    await waitFor(() => expect(rawRow(1).deleted_at).toMatch(TIMESTAMP));
    await waitFor(() => expect(screen.queryByTestId("job-card-1")).toBeNull());
    await screen.findByTestId("jobs-empty");

    fireEvent.click(screen.getByTestId("jobs-trash-toggle"));
    await screen.findByTestId("job-card-1");
    expect(screen.getByTestId("job-restore-1")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("job-restore-1"));
    await waitFor(() => expect(rawRow(1).deleted_at).toBeNull());
    await screen.findByTestId("jobs-empty");
    fireEvent.click(screen.getByTestId("jobs-empty-back"));
    await screen.findByTestId("job-card-1");
  });

  it("toggles favorite in place and routes AI actions with the job id", async () => {
    const job = await seed({ title: "AI Role" });
    const before = await getJob(db, job.id);
    const first = renderJobs("/jobs");
    await screen.findByTestId(`job-card-${job.id}`);
    fireEvent.click(screen.getByTestId(`job-favorite-${job.id}`));
    await waitFor(() => expect(rawRow(job.id).favorite).toBe(1));
    expect(rawRow(job.id).updated_at).toBe(before?.updated_at);
    expect(rawRow(job.id).favorited_at).toMatch(TIMESTAMP);
    await waitFor(() =>
      expect(screen.getByTestId(`job-favorite-${job.id}`)).toHaveAttribute("aria-pressed", "true"),
    );
    first.unmount();

    const second = renderJobs("/jobs");
    await screen.findByTestId(`job-card-${job.id}`);
    expect(screen.getByTestId(`job-ai-match-${job.id}`)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId(`job-ai-analyze-${job.id}`));
    await waitFor(() => expect(locationText()).toBe(`/ai?workflow=jd_analysis&jobId=${job.id}`));
    second.unmount();

    renderJobs("/jobs");
    await screen.findByTestId(`job-card-${job.id}`);
    fireEvent.click(screen.getByTestId(`job-ai-match-${job.id}`));
    await waitFor(() => expect(locationText()).toBe(`/ai?workflow=job_match&jobId=${job.id}`));
  });

  it("imports JSON with skip reasons and a pasted JD as one job", async () => {
    renderJobs("/jobs");
    await screen.findByTestId("jobs-empty");
    fireEvent.click(screen.getByTestId("jobs-import-button"));
    fireEvent.change(await screen.findByTestId("jobs-import-json"), {
      target: {
        value: JSON.stringify([
          { title: "Imported Role", company: "Acme" },
          { company: "Missing title" },
          { title: "Bad favorite", favorite: "yes" },
        ]),
      },
    });
    fireEvent.click(screen.getByTestId("jobs-import-submit"));
    await screen.findByTestId("jobs-import-result");
    expect(screen.getByTestId("jobs-import-summary")).toHaveTextContent(
      t("browserJobs.import.resultSummary", { imported: 1, skipped: 2 }),
    );
    expect(screen.getByTestId("jobs-import-skipped-1")).toHaveTextContent(
      t("browserJobs.form.title"),
    );
    expect(screen.getByTestId("jobs-import-skipped-1")).toHaveTextContent(
      t("browserJobs.import.issue.required"),
    );
    expect(screen.getByTestId("jobs-import-skipped-2")).toHaveTextContent(
      t("browserJobs.import.fieldFavorite"),
    );
    await waitFor(() =>
      expect(screen.getByTestId("jobs-import-submit")).toHaveTextContent(
        spaceTolerant(t("browserJobs.import.done")),
      ),
    );
    fireEvent.click(screen.getByTestId("jobs-import-submit"));
    expect(await screen.findByTestId("job-card-1")).toHaveTextContent("Imported Role");
    expect(rawRow(1).recognition_source).toBe(JOB_RECOGNITION_SOURCES[0]);
    expect(rawCount()).toBe(1);

    fireEvent.click(screen.getByTestId("jobs-import-button"));
    fireEvent.click(await screen.findByTestId("jobs-import-mode-text"));
    await waitFor(() => expect(screen.queryByTestId("jobs-import-result")).toBeNull());
    fireEvent.change(screen.getByTestId("jobs-import-title"), { target: { value: "Pasted Role" } });
    fireEvent.change(screen.getByTestId("jobs-import-text"), {
      target: { value: "JD body from paste" },
    });
    fireEvent.click(screen.getByTestId("jobs-import-submit"));
    await waitFor(() => expect(rawCount()).toBe(2));
    await screen.findByTestId("jobs-import-result");
    fireEvent.click(screen.getByTestId("jobs-import-submit"));
    await screen.findByTestId("job-card-2");
    expect(rawRow(2).title).toBe("Pasted Role");
    expect(rawRow(2).description).toBe("JD body from paste");
    expect(rawRow(2).recognition_source).toBe(JOB_RECOGNITION_SOURCES[1]);
  });

  it("shows a localized error state and retries the load", async () => {
    await seed({ title: "Retry Role" });
    let failures = 1;
    const flaky = {
      get: async (sql: string, params: SqlParam[] = []) => {
        if (failures > 0) {
          failures -= 1;
          throw new BrowserError("storage.readFailed");
        }
        return db.get(sql, params);
      },
      all: async <T,>(sql: string, params: SqlParam[] = []) => db.all<T>(sql, params),
      run: async (sql: string, params: SqlParam[] = []) => db.run(sql, params),
      mutate: async <T,>(work: Parameters<BrowserDatabasePort["mutate"]>[0]) =>
        db.mutate(work as never) as Promise<T>,
    } as unknown as BrowserDatabasePort;
    renderJobs("/jobs", flaky);
    const errorBox = await screen.findByTestId("jobs-error");
    expect(errorBox).toHaveTextContent(t("browserJobs.error.title"));
    expect(errorBox).toHaveTextContent(t("browserCommon.error.storageReadFailed"));
    fireEvent.click(
      screen.getByRole("button", { name: spaceTolerant(t("browserCommon.common.retry")) }),
    );
    expect(await screen.findByTestId("job-card-1")).toHaveTextContent("Retry Role");
  });

  it("opens a job deep link even when filters hide it and keeps the other query params", async () => {
    const job = await seed({
      title: "Deep Link Role",
      company: "Deep Co",
      description: "Deep link description",
    });
    await seed({ title: "Other Role" });
    renderJobs(`/jobs?job_id=${job.id}&q=no-match&favorite=1`);

    await screen.findByTestId("jobs-empty");
    const modal = await screen.findByTestId("job-detail-modal");
    expect(screen.getByText("Deep Link Role")).toBeInTheDocument();
    expect(modal).toHaveTextContent("Deep link description");
    expect(locationText()).toContain(`job_id=${job.id}`);
    expect(locationText()).toContain("q=no-match");
    expect(locationText()).toContain("favorite=1");

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(locationText()).not.toContain("job_id="));
    expect(locationText()).toContain("q=no-match");
    expect(locationText()).toContain("favorite=1");
  });

  it("ignores a malformed job_id deep link and still renders the list", async () => {
    const job = await seed({ title: "Plain Role" });
    renderJobs("/jobs?job_id=abc");

    await screen.findByTestId(`job-card-${job.id}`);
    expect(screen.queryByTestId("job-detail-modal")).toBeNull();
    expect(locationText()).toContain("job_id=abc");
  });
});
