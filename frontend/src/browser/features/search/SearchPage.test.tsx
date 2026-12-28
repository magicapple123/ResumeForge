import { App as AntdApp } from "antd";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import { BrowserError } from "../../core/errors";
import type { SqlParam } from "../../core/sqlite";
import type { BrowserPlatform } from "../../platform/contracts";
import { BrowserPlatformProvider } from "../../platform/context";
import SearchPage from "./SearchPage";

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-probe">{location.search}</div>;
}

function rowsResponder(sql: string): unknown[] {
  if (sql.includes("FROM job")) {
    return [
      {
        id: 11,
        title: "前端工程师",
        company: "示例科技",
        description: "负责 React 前端开发",
        requirements: "",
        note: "",
        total_count: 1,
      },
    ];
  }
  if (sql.includes("FROM user_file")) {
    return [
      {
        id: 71,
        original_name: "示例作品集.pdf",
        mime: "application/pdf",
        size: 2048,
        total_count: 1,
      },
    ];
  }
  if (sql.includes("FROM interview_experience")) {
    return [
      {
        id: 51,
        title: "前端面经",
        company: "示例科技",
        position: "前端工程师",
        content: "React 原理",
        total_count: 1,
      },
    ];
  }
  if (sql.includes("FROM interview_review_record")) {
    return [
      {
        id: 61,
        job_title: "前端工程师",
        company: "示例科技",
        resume_title: "前端简历",
        questions_text: "React 状态管理",
        total_count: 1,
      },
    ];
  }
  return [];
}

function makePlatform(allImpl?: (sql: string, params: SqlParam[]) => Promise<unknown[]>) {
  const calls: { sql: string; params: SqlParam[] }[] = [];
  const all = vi.fn(async (sql: string, params: SqlParam[] = []) => {
    calls.push({ sql, params });
    if (allImpl) return (await allImpl(sql, params)) as never[];
    return rowsResponder(sql) as never[];
  });
  return { platform: { db: { all } } as unknown as BrowserPlatform, calls, all };
}

function renderSearch(platform: BrowserPlatform, entry = "/search") {
  return render(
    <BrowserPlatformProvider platform={platform}>
      <AntdApp>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route
              path="/search"
              element={
                <>
                  <SearchPage />
                  <LocationProbe />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      </AntdApp>
    </BrowserPlatformProvider>,
  );
}

describe("SearchPage", () => {
  it("shows guidance and shortcut buttons for an empty keyword without querying", async () => {
    const { platform, calls } = makePlatform();
    renderSearch(platform, "/search");
    expect(await screen.findByTestId("search-empty")).toBeInTheDocument();
    expect(screen.getByText(t("browserSearch.empty.description"))).toBeInTheDocument();
    for (const key of ["jobs", "resumes", "profile", "tracker", "interview", "materials"]) {
      expect(screen.getByTestId(`search-quick-${key}`)).toBeInTheDocument();
    }
    expect(calls).toHaveLength(0);
  });

  it("reads q from the URL and renders grouped results with deep links", async () => {
    const { platform } = makePlatform();
    renderSearch(platform, "/search?q=%E7%A4%BA%E4%BE%8B");
    const jobLink = await screen.findByTestId("search-result-job-11");
    expect(jobLink).toHaveAttribute(
      "href",
      `/jobs?${new URLSearchParams({ q: "示例" }).toString()}`,
    );
    expect(screen.getByTestId("search-result-material-71")).toHaveAttribute(
      "href",
      `/materials?${new URLSearchParams({ q: "示例作品集.pdf" }).toString()}`,
    );
    expect(screen.getByTestId("search-group-interview")).toBeInTheDocument();
    expect(screen.getByTestId("search-result-interview_experience-51")).toHaveAttribute(
      "href",
      "/interview",
    );
    expect(screen.getByTestId("search-result-interview_review-61")).toHaveAttribute(
      "href",
      "/interview",
    );
    expect(screen.getByTestId("search-summary")).toHaveTextContent(
      t("browserSearch.summary.total", { term: "示例", total: 4 }),
    );
    expect(screen.queryByTestId("search-no-results")).not.toBeInTheDocument();
  });

  it("submits on Enter and on the submit button, updating the URL q", async () => {
    const { platform, calls } = makePlatform();
    renderSearch(platform, "/search");
    const input = await screen.findByTestId("search-input");
    fireEvent.change(input, { target: { value: "React" } });
    fireEvent.keyDown(input, { key: "Enter", code: "Enter", charCode: 13 });
    await waitFor(() => {
      expect(screen.getByTestId("location-probe")).toHaveTextContent("q=React");
    });
    await screen.findByTestId("search-result-job-11");
    expect(calls.some((call) => call.params.includes("%React%"))).toBe(true);

    fireEvent.change(input, { target: { value: "  示例  " } });
    fireEvent.click(screen.getByTestId("search-submit"));
    await waitFor(() => {
      expect(screen.getByTestId("location-probe")).toHaveTextContent(
        `q=${new URLSearchParams({ q: "示例" }).toString().slice(2)}`,
      );
    });
    await screen.findByTestId("search-result-job-11");
  });

  it("shows a no-results empty state and clears the keyword", async () => {
    const { platform } = makePlatform(async () => []);
    renderSearch(platform, "/search?q=%E4%B8%8D%E5%AD%98%E5%9C%A8");
    const empty = await screen.findByTestId("search-no-results");
    expect(empty).toHaveTextContent(t("browserSearch.noResults.description", { term: "不存在" }));
    fireEvent.click(screen.getByRole("button", { name: t("browserSearch.noResults.action") }));
    await screen.findByTestId("search-empty");
    expect(screen.getByTestId("location-probe")).not.toHaveTextContent("q=");
  });

  it("shows a localized error with retry, then renders results after retrying", async () => {
    const { platform, all } = makePlatform();
    all.mockRejectedValueOnce(new BrowserError("storage.readFailed"));
    renderSearch(platform, "/search?q=%E7%A4%BA%E4%BE%8B");
    const error = await screen.findByTestId("search-error");
    expect(error).toHaveTextContent(t("browserCommon.error.storageReadFailed"));
    fireEvent.click(within(error).getByRole("button"));
    await screen.findByTestId("search-result-job-11");
    expect(screen.queryByTestId("search-error")).not.toBeInTheDocument();
  });

  it("shows the loading block while the query is in flight", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { platform } = makePlatform(async (sql) => {
      await gate;
      return rowsResponder(sql);
    });
    renderSearch(platform, "/search?q=%E7%A4%BA%E4%BE%8B");
    expect(await screen.findByTestId("search-loading")).toBeInTheDocument();
    release();
    await screen.findByTestId("search-result-job-11");
    expect(screen.queryByTestId("search-loading")).not.toBeInTheDocument();
  });
});
