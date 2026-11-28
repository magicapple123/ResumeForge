// SPDX-License-Identifier: Apache-2.0
/**
 * 首页三张「最近」卡片的深链（整改 #36）。
 *
 * 用户原话：「点击首页的这些都能跳转到具体的位置，而不是笼统地跳转到某个界面，
 * 至少跳转之后得选中一下」。这里钉三件事：
 *
 * 1. 三条链接都带 id（岗位 → /jobs?job_id=、简历 → /resumes?resume_id=、
 *    投递 → /apply?tab=records&record=）；
 * 2. 整行就是一个 <a>：点公司名（Tag）也会导航，标题不再是独立链接（避免 <a> 嵌套）；
 * 3. 「查看全部」保持裸路由——它的语义就是"看全量"。
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { Stats } from "../../types";
import { t } from "../../i18n";
import { LatestCards } from "./LatestCards";

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

const STATS = {
  latest_jobs: [
    {
      id: 1,
      title: "Frontend Engineer",
      company: "Acme",
      created_at: "2026-11-20T10:00:00",
    },
  ],
  latest_resumes: [
    {
      id: 2,
      title: "Product Resume",
      created_at: "2026-11-21T10:00:00",
    },
  ],
  latest_applications: [
    {
      id: 3,
      job_title: "Backend Engineer",
      company: "Beta",
      status: "success",
      updated_at: "2026-11-22T10:00:00",
    },
  ],
} as unknown as Stats;

function renderCards() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <LocationProbe />
      <LatestCards stats={STATS} />
    </MemoryRouter>,
  );
}

describe("LatestCards 深链（#36）", () => {
  it("三条记录链接都指向具体条目", () => {
    renderCards();
    expect(screen.getByRole("link", { name: /Frontend Engineer/ })).toHaveAttribute(
      "href",
      "/jobs?job_id=1",
    );
    expect(screen.getByRole("link", { name: /Product Resume/ })).toHaveAttribute(
      "href",
      "/resumes?resume_id=2",
    );
    expect(screen.getByRole("link", { name: /Backend Engineer/ })).toHaveAttribute(
      "href",
      "/apply?tab=records&record=3",
    );
  });

  it("点公司名（Tag）也会导航——整行都是一个链接", () => {
    renderCards();
    fireEvent.click(screen.getByText("Acme"));
    expect(screen.getByTestId("location")).toHaveTextContent("/jobs?job_id=1");
  });

  it("「查看全部」保持裸路由（语义是看全量）", () => {
    renderCards();
    const hrefs = screen
      .getAllByRole("link", { name: t("homePage.action.viewAll") })
      .map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(["/jobs", "/resumes"]);
    expect(screen.getByRole("link", { name: t("homePage.action.viewProgress") })).toHaveAttribute(
      "href",
      "/tracker",
    );
  });
});
