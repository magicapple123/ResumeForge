// SPDX-License-Identifier: Apache-2.0
/**
 * 快速编辑卡（#13）的三层契约：
 *
 * 1. **入口**：点哪一处就落在哪一栏（阶段说明 / 下一步正文 / 日期 chip）；空行给虚线胶囊，
 *    ⋮ 菜单里还有一条「快速编辑」（触屏没有 hover，这是唯一不靠悬停的入口）；
 * 2. **请求体只含三个字段**：`stage_note` / `next_action` / `next_action_date`。整份 PUT 的
 *    那套字段（status / job_id / resume_id / channel / link / applied_at）一个都不能带上——
 *    否则"改一句话"就会把别人刚改的字段覆盖成本地旧快照；
 * 3. **失败不关闭、连点只发一次**：错误留在卡里（输入还在），`inFlight` 是 ref 才挡得住双击。
 */
import { App as AntdApp } from "antd";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
// 只 mock 单个函数：其余导出保持真实实现（`importOriginal` 里再取）。
import { patchTrackQuickFields } from "../../api/tracker";
import { t } from "../../i18n";
import type { Track } from "../../types";
import TrackCard from "./TrackCard";
import { TrackQuickEditCard } from "./TrackQuickEditCard";
import { useTrackQuickEdit } from "./useTrackQuickEdit";

vi.mock("../../api/tracker", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/tracker")>();
  return { ...actual, patchTrackQuickFields: vi.fn() };
});

const patchMock = vi.mocked(patchTrackQuickFields);

const COMPANY = "Acme";
const JOB_TITLE = "Backend Intern";
const STAGE_NOTE = "First round passed";
const NEXT_ACTION = "Confirm second-round time";
const NEXT_DATE = "2026-10-08";

const BASE: Track = {
  id: 1,
  company: COMPANY,
  title: JOB_TITLE,
  status: "applied",
  stage_note: "",
  applied_at: "2026-09-18",
  status_date: "",
  next_action: "",
  next_action_date: "",
  note: "",
  evidence: "",
  job_id: null,
  resume_id: null,
  external_resume_id: null,
  channel: "unknown",
  resume_title: "",
  link: "",
  source: "manual",
  created_at: "2026-09-18T08:00:00",
  updated_at: "2026-09-18T08:00:00",
};

const row = (patch: Partial<Track> = {}): Track => ({ ...BASE, ...patch });

const stageInput = () => screen.getByLabelText(t("trackerUi.quick.field.stageNote"));
const nextInput = () => screen.getByLabelText(t("trackerUi.quick.field.nextAction"));
const dateInput = () => screen.getByLabelText(t("trackerUi.quick.field.date"));
const saveButton = () => screen.getByRole("button", { name: t("trackerUi.quick.save") });

/** 卡片级渲染：浮层内容单独测，直接给 onSave，不经过网络层。 */
function renderCard(initialFocus: "stage" | "next" | "date", patch: Partial<Track> = {}) {
  const onSave = vi.fn().mockResolvedValue({ ok: true });
  const onCancel = vi.fn();
  render(
    <TrackQuickEditCard
      track={row(patch)}
      initialFocus={initialFocus}
      saving={false}
      onSave={onSave}
      onCancel={onCancel}
    />,
  );
  return { onSave, onCancel };
}

describe("TrackQuickEditCard 的聚焦", () => {
  it.each([
    ["stage", "trackerUi.quick.field.stageNote", stageInput],
    ["next", "trackerUi.quick.field.nextAction", nextInput],
    ["date", "trackerUi.quick.field.date", dateInput],
  ] as const)("initialFocus=%s 时落在对应那一栏", (focus, _key, input) => {
    renderCard(focus);
    expect(input()).toHaveFocus();
  });
});

describe("TrackQuickEditCard 的保存", () => {
  it("只把三个字段交出去（日期空着就是空串）", async () => {
    const { onSave } = renderCard("stage", {
      stage_note: STAGE_NOTE,
      next_action: NEXT_ACTION,
    });

    fireEvent.click(saveButton());

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const fields = onSave.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.keys(fields).sort()).toEqual(["next_action", "next_action_date", "stage_note"]);
    expect(fields).toEqual({
      stage_note: STAGE_NOTE,
      next_action: NEXT_ACTION,
      next_action_date: "",
    });
  });

  it("日期原样按 YYYY-MM-DD 送回去（不清空、不改格式）", async () => {
    const { onSave } = renderCard("date", {
      next_action: NEXT_ACTION,
      next_action_date: NEXT_DATE,
    });

    fireEvent.click(saveButton());

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ next_action_date: NEXT_DATE });
  });

  it("失败不关闭：错误留在卡里，输入仍在，取消不会被顺手触发", async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: false, error: "network down" });
    const onCancel = vi.fn();
    render(
      <TrackQuickEditCard
        track={row({ stage_note: STAGE_NOTE })}
        initialFocus="stage"
        saving={false}
        onSave={onSave}
        onCancel={onCancel}
      />,
    );

    fireEvent.click(saveButton());

    expect(await screen.findByRole("alert")).toHaveTextContent("network down");
    // 输入框还在（用户不用重新打字），也没有被判定为"已保存"而关掉。
    expect(stageInput()).toHaveValue(STAGE_NOTE);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("连点保存只提交一次（同步 ref 挡住第二次，state 挡不住）", async () => {
    const onSave = vi.fn().mockReturnValue(new Promise(() => {}));
    render(
      <TrackQuickEditCard
        track={row({ stage_note: STAGE_NOTE })}
        initialFocus="stage"
        saving={false}
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(saveButton());
    fireEvent.click(saveButton());

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

/** 真实的 hook + 真实的 TrackCard：从"点入口"一路走到"发出 PATCH"。 */
function HarnessCard({ initial }: { initial: Track }) {
  const [current] = useState(initial);
  // `useToast()` 读的是 `App.useApp()`：hook 必须挂在 AntdApp **里面**，否则拿不到 message 实例。
  const quick = useTrackQuickEdit({ onChanged: () => undefined });
  return (
    <TrackCard
      track={current}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
      onQuickFields={quick.save}
      quickSaving={quick.savingId === current.id}
    />
  );
}

function Harness({ initial }: { initial: Track }) {
  return (
    <MemoryRouter initialEntries={["/tracker"]}>
      <AntdApp>
        <HarnessCard initial={initial} />
      </AntdApp>
    </MemoryRouter>
  );
}

describe("TrackCard 的快速编辑入口", () => {
  beforeEach(() => {
    patchMock.mockReset();
    patchMock.mockImplementation(async (id, payload) => ({ ...row({ id }), ...payload }));
  });

  it("点阶段说明 → 浮层打开且光标落在「阶段说明」", async () => {
    render(<Harness initial={row({ stage_note: STAGE_NOTE })} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: t("trackerUi.quick.aria.editStage", { text: STAGE_NOTE }),
      }),
    );

    expect(await screen.findByLabelText(t("trackerUi.quick.field.stageNote"))).toHaveFocus();
  });

  it("点下一步正文 → 光标落在「下一步」", async () => {
    render(<Harness initial={row({ next_action: NEXT_ACTION })} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: t("trackerUi.quick.aria.editNext", { text: NEXT_ACTION }),
      }),
    );

    expect(await screen.findByLabelText(t("trackerUi.quick.field.nextAction"))).toHaveFocus();
  });

  it("点日期 chip → 光标落在「截止日期」", async () => {
    render(<Harness initial={row({ next_action: NEXT_ACTION, next_action_date: NEXT_DATE })} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: t("trackerUi.quick.aria.editDate", { text: NEXT_DATE }),
      }),
    );

    expect(await screen.findByLabelText(t("trackerUi.quick.field.date"))).toHaveFocus();
  });

  it("空行给两个虚线胶囊入口（阶段说明 / 下一步）", () => {
    render(<Harness initial={row()} />);

    expect(
      screen.getByRole("button", { name: t("trackerUi.quick.aria.addStage", { name: COMPANY }) }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: t("trackerUi.quick.aria.addNext", { name: COMPANY }) }),
    ).toBeInTheDocument();
  });

  it("⋮ 菜单里有「快速编辑」，点了打开浮层并聚焦阶段说明（触屏入口）", async () => {
    render(<Harness initial={row()} />);

    fireEvent.click(
      screen.getByRole("button", { name: t("trackerUi.card.aria.more", { name: COMPANY }) }),
    );
    const item = await screen.findByRole("menuitem", { name: t("trackerUi.quick.action") });
    fireEvent.click(item);

    expect(await screen.findByLabelText(t("trackerUi.quick.field.stageNote"))).toHaveFocus();
  });

  it("保存只发三个字段，成功后关闭浮层", async () => {
    render(<Harness initial={row({ stage_note: STAGE_NOTE, next_action: NEXT_ACTION })} />);

    const trigger = screen.getByRole("button", {
      name: t("trackerUi.quick.aria.editStage", { text: STAGE_NOTE }),
    });
    fireEvent.click(trigger);
    fireEvent.change(await screen.findByLabelText(t("trackerUi.quick.field.stageNote")), {
      target: { value: "Second round done" },
    });
    fireEvent.click(saveButton());

    await waitFor(() => expect(patchMock).toHaveBeenCalledTimes(1));
    const [id, body] = patchMock.mock.calls[0];
    expect(id).toBe(1);
    // 精确到键集合：多带 status / job_id 之类的字段就会红（那是 PUT 的形状）。
    expect(Object.keys(body).sort()).toEqual(["next_action", "next_action_date", "stage_note"]);
    expect(body).toEqual({
      stage_note: "Second round done",
      next_action: NEXT_ACTION,
      next_action_date: "",
    });
    // 成功后收起浮层：触发按钮的 aria-expanded 跟着真实状态回落（读屏要能报"已收起"）。
    await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "false"));
  });

  it("PATCH 失败时浮层保持打开并显示错误（列表不刷新）", async () => {
    patchMock.mockRejectedValueOnce(new Error("network down"));
    render(<Harness initial={row({ stage_note: STAGE_NOTE })} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: t("trackerUi.quick.aria.editStage", { text: STAGE_NOTE }),
      }),
    );
    // 改一个字再存：三个值都没动的话后端不会收到请求（也就没有"失败"可验）。
    fireEvent.change(await screen.findByLabelText(t("trackerUi.quick.field.stageNote")), {
      target: { value: "Second round done" },
    });
    fireEvent.click(saveButton());

    expect(await screen.findByRole("alert")).toHaveTextContent("network down");
    expect(screen.getByLabelText(t("trackerUi.quick.field.stageNote"))).toHaveValue(
      "Second round done",
    );
  });
});

/**
 * 入口形态与光标契约（#08）：可点的入口必须是 `<button>`，只读复用的纯文本是带
 * `is-static` 的 `<span>`。手形只给前者——CSS 侧由 `styles/tracker-quick-edit.test.ts` 钉住，
 * 这里只保证"哪个分支渲染成哪种元素"没被换掉。
 */
describe("TrackCard 的快速编辑入口形态", () => {
  it("可编辑的文本是按钮（`track-quick-trigger`，不带 `is-static`）", () => {
    render(<Harness initial={row({ stage_note: STAGE_NOTE })} />);

    const trigger = screen.getByRole("button", {
      name: t("trackerUi.quick.aria.editStage", { text: STAGE_NOTE }),
    });
    expect(trigger.className).toContain("track-quick-trigger");
    expect(trigger.className).not.toContain("is-static");
  });

  it("没有 onQuickFields（只读复用）时退化成纯文本，并带 `is-static`", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/tracker"]}>
        <AntdApp>
          <TrackCard
            track={row({ stage_note: STAGE_NOTE, next_action: NEXT_ACTION })}
            onEdit={vi.fn()}
            onDelete={vi.fn()}
          />
        </AntdApp>
      </MemoryRouter>,
    );

    // 只读时这两处不再是按钮：点不开浮层，也不该出现在 tab 序列里。
    expect(
      screen.queryByRole("button", {
        name: t("trackerUi.quick.aria.editStage", { text: STAGE_NOTE }),
      }),
    ).toBeNull();
    const staticNodes = container.querySelectorAll(".track-quick-trigger.is-static");
    expect(staticNodes).toHaveLength(2);
    expect(staticNodes[0].tagName).toBe("SPAN");
  });
});

describe("useTrackQuickEdit 的连点防护", () => {
  it("同一行两次 save 只发一次 PATCH，第二次直接挡回", async () => {
    patchMock.mockReset();
    patchMock.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useTrackQuickEdit({ onChanged: vi.fn() }), {
      wrapper: ({ children }) => <AntdApp>{children}</AntdApp>,
    });

    act(() => {
      void result.current.save(row(), {
        stage_note: STAGE_NOTE,
        next_action: "",
        next_action_date: "",
      });
      void result.current.save(row(), {
        stage_note: "changed again",
        next_action: "",
        next_action_date: "",
      });
    });

    expect(patchMock).toHaveBeenCalledTimes(1);
  });
});

/**
 * 真正上线缆的那一层：hook 交给 api 之后，`request()` 实际发出的 body 是什么。
 *
 * 上一层只断言"hook 传了三个字段"，测不到 `patchTrackQuickFields` 自己往里加东西
 * （把 PATCH 改成整份 PUT 的形态就发生在这一层）。这里用 `importActual` 拿真实实现 + 假 fetch。
 */
describe("quick-fields 请求体", () => {
  it("只有三个键，且方法是 PATCH（不是整份 PUT）", async () => {
    const actual = await vi.importActual<typeof import("../../api/tracker")>("../../api/tracker");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 1 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      await actual.patchTrackQuickFields(1, {
        stage_note: STAGE_NOTE,
        next_action: NEXT_ACTION,
        next_action_date: NEXT_DATE,
      });
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(String(url)).toContain("/tracker/1/quick-fields");
      expect(init.method).toBe("PATCH");
      expect(Object.keys(JSON.parse(String(init.body))).sort()).toEqual([
        "next_action",
        "next_action_date",
        "stage_note",
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
