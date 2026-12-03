// SPDX-License-Identifier: Apache-2.0
/** `/` 命令面板的纯逻辑（#26 + 04）：触发边界、两段候选、别名、隐藏项与 token 剔除。 */
import { beforeEach, describe, expect, it } from "vitest";
import { t } from "../../../../i18n";
import type { AssistantSkill } from "../../../../types";
import {
  buildSlashItems,
  findSlashCommand,
  forgetSlashTokens,
  insertSkillToken,
  nextActiveIndex,
  nextReasoningEffort,
  rememberSlashToken,
  removeSlashQuery,
  slashCommandLabel,
  slashCommandRunsAsTask,
  slashQueryAt,
  SLASH_COMMANDS,
  stripSlashTokens,
} from "./slashCommands";

function skill(id: number, name: string, description = ""): AssistantSkill {
  return {
    id,
    name,
    description,
    enabled: true,
    source_name: "",
    prompt_chars: 10,
    files: [],
    updated_at: "2026-11-28T00:00:00",
  };
}

/** 只保留"面板会显示哪些条目"的摘要，断言就不会被徽标/描述的换行影响。 */
function labels(items: ReturnType<typeof buildSlashItems>): string[] {
  return items.map((item) => item.label);
}

beforeEach(() => {
  forgetSlashTokens();
});

describe("slashQueryAt 触发边界", () => {
  it("行首与空白之后的 / 会触发", () => {
    expect(slashQueryAt("/", 1)).toEqual({ start: 0, query: "" });
    expect(slashQueryAt("/h", 2)).toEqual({ start: 0, query: "h" });
    expect(slashQueryAt("帮我看 /技", 6)).toEqual({ start: 4, query: "技" });
    // 第二行行首也算行首。
    expect(slashQueryAt("第一行\n/清", 6)).toEqual({ start: 4, query: "清" });
  });

  it("URL 与 a/b 里的斜杠不触发（那不是命令入口）", () => {
    expect(slashQueryAt("https://a/b", 11)).toBeNull();
    expect(slashQueryAt("a/b", 3)).toBeNull();
    // 冒号后面的双斜杠同样不算。
    expect(slashQueryAt("看 https://ex", 12)).toBeNull();
  });

  it("打空格即退出命令态（命令不接受带空格的参数）", () => {
    expect(slashQueryAt("/新对话 再说", 8)).toBeNull();
  });

  it("第二个斜杠出现后按普通正文处理", () => {
    expect(slashQueryAt("/a/b", 4)).toBeNull();
  });

  it("光标位置非法时不抛错、不触发", () => {
    expect(slashQueryAt("/x", -1)).toBeNull();
    expect(slashQueryAt("/x", 99)).toBeNull();
  });
});

describe("buildSlashItems 两段内容", () => {
  it("空查询给出全部命令，且顺序稳定（顺序是协议的一部分）", () => {
    const items = buildSlashItems({
      query: "",
      translate: (key) => t(key),
      skills: [],
      selectedSkillIds: new Set<number>(),
    });
    expect(items).toHaveLength(SLASH_COMMANDS.length);
    expect(items.every((item) => item.kind === "command")).toBe(true);
    expect(items.map((item) => (item.kind === "command" ? item.id : ""))).toEqual(
      SLASH_COMMANDS.map((command) => command.id),
    );
  });

  it("hiddenIds 藏掉「这条会话用不上」的命令（没有会话就没有导出/压缩/还原）", () => {
    const items = buildSlashItems({
      query: "",
      translate: (key) => t(key),
      skills: [],
      selectedSkillIds: new Set<number>(),
      hiddenIds: new Set(["compact", "restore", "export"] as const),
    });
    const ids = items.map((item) => (item.kind === "command" ? item.id : ""));
    expect(ids).not.toContain("compact");
    expect(ids).not.toContain("restore");
    expect(ids).not.toContain("export");
    // 其余命令与技能不受影响。
    expect(ids).toContain("context");
    expect(items).toHaveLength(SLASH_COMMANDS.length - 3);
  });

  it("中文名与英文别名都能命中同一条命令", () => {
    const run = (query: string) =>
      buildSlashItems({
        query,
        translate: (key) => t(key),
        skills: [],
        selectedSkillIds: new Set<number>(),
      }).map((item) => item.key);
    expect(run("新")).toEqual(["command:new"]);
    expect(run("new")).toEqual(["command:new"]);
  });

  it("新增命令的中英文别名命中同一命令（压缩/compact、导出/export、总结/summarize）", () => {
    const run = (query: string) =>
      buildSlashItems({
        query,
        translate: (key) => t(key),
        skills: [],
        selectedSkillIds: new Set<number>(),
      }).map((item) => item.key);
    expect(run("压缩")).toEqual(["command:compact"]);
    expect(run("compact")).toEqual(["command:compact"]);
    expect(run("导出")).toEqual(["command:export"]);
    expect(run("export")).toEqual(["command:export"]);
    expect(run("总结")).toEqual(["command:summarize"]);
    expect(run("summarize")).toEqual(["command:summarize"]);
    // 「上下文」是「还原上下文」的子串：子串匹配下两条都出，命中顺序仍是命令表顺序。
    expect(run("上下文")).toContain("command:context");
    expect(run("上下文")).toContain("command:restore");
    expect(run("context")).toEqual(["command:context"]);
    expect(run("还原")).toEqual(["command:restore"]);
    expect(run("restore")).toEqual(["command:restore"]);
  });

  it("技能排在命令之后，按名字排序，已启用的带 selected 标记", () => {
    const names = ["简历诊断", "面试官诊断"];
    const items = buildSlashItems({
      query: "诊",
      translate: (key) => t(key),
      skills: [skill(2, names[0]), skill(1, names[1])],
      selectedSkillIds: new Set([2]),
    });
    // 顺序口径就是 `localeCompare`（同一份技能库每次渲染顺序一致），不在这里钉具体语种排序。
    expect(labels(items)).toEqual([...names].sort((left, right) => left.localeCompare(right)));
    const selected = items.find((item) => item.kind === "skill" && item.skill.id === 2);
    expect(selected).toMatchObject({ kind: "skill", selected: true });
  });

  it("技能描述也参与匹配（用户只记得用途时也能找到）", () => {
    const items = buildSlashItems({
      query: "排版",
      translate: (key) => t(key),
      skills: [skill(1, "简历优化", "检查排版与用词")],
      selectedSkillIds: new Set<number>(),
    });
    expect(labels(items)).toEqual(["简历优化"]);
  });

  it("查不到任何东西时返回空数组（面板据此显示空结果文案）", () => {
    const items = buildSlashItems({
      query: "zzz",
      translate: (key) => t(key),
      skills: [skill(1, "简历诊断")],
      selectedSkillIds: new Set<number>(),
    });
    expect(items).toEqual([]);
  });
});

describe("键盘游标", () => {
  it("上下移动并在两端回绕", () => {
    expect(nextActiveIndex(0, 1, 3)).toBe(1);
    expect(nextActiveIndex(2, 1, 3)).toBe(0);
    expect(nextActiveIndex(0, -1, 3)).toBe(2);
    expect(nextActiveIndex(9, 1, 0)).toBe(0);
  });
});

describe("token 的插入与剔除", () => {
  it("选中技能把 /关键词 换成 /技能名 并把光标放到后面", () => {
    const query = slashQueryAt("帮我看 /简", 6);
    expect(query).not.toBeNull();
    const next = insertSkillToken("帮我看 /简", query!, "简历诊断");
    expect(next.text).toBe("帮我看 /简历诊断 ");
    expect(next.caret).toBe(next.text.length);
  });

  it("命令执行后不留任何文字，光标回到原来那个位置", () => {
    const text = "请看 /清";
    const query = slashQueryAt(text, text.length);
    expect(query).not.toBeNull();
    const next = removeSlashQuery(text, query!);
    expect(next.text).toBe("请看 ");
    expect(next.caret).toBe(3);
  });

  it("只剔行首插入过的 token，正文与缩进逐字保留", () => {
    rememberSlashToken("简历诊断");
    expect(stripSlashTokens("/简历诊断 帮我把这段写短一点")).toBe("帮我把这段写短一点");
    // 第二行行首的同一个 token 也剔（多行正文各带一个提示）。
    expect(stripSlashTokens("第一行\n/简历诊断 第二行")).toBe("第一行\n第二行");
    // 缩进保留。
    expect(stripSlashTokens("  /简历诊断 缩进正文")).toBe("  缩进正文");
  });

  it("用户手打的斜杠、以及没插入过的技能名都不动", () => {
    rememberSlashToken("简历诊断");
    expect(stripSlashTokens("/usr/local 是什么")).toBe("/usr/local 是什么");
    expect(stripSlashTokens("/简历优化 帮我看看")).toBe("/简历优化 帮我看看");
    // 行中的 token 不是"行首 token"，不动。
    expect(stripSlashTokens("请看 /简历诊断 这段")).toBe("请看 /简历诊断 这段");
  });

  it("一个 token 都没插入过时原样返回（零成本快路径）", () => {
    const text = "/简历诊断 正文";
    expect(stripSlashTokens(text)).toBe(text);
  });
});

describe("命令元数据（04：结构化 id 与界面文案分开）", () => {
  it("草稿标签的文字按当前语言取，不在状态里存文案", () => {
    expect(slashCommandLabel("compact", (key) => t(key))).toBe(
      `/${t("assistantComposer.slash.command.compact")}`,
    );
    expect(slashCommandLabel("summarize", (key) => t(key))).toBe(
      `/${t("assistantComposer.slash.command.summarize")}`,
    );
  });

  it("只有 /总结对话 作为助手任务发出，其余是本机/会话动作", () => {
    expect(slashCommandRunsAsTask("summarize")).toBe(true);
    expect(slashCommandRunsAsTask("compact")).toBe(false);
    expect(slashCommandRunsAsTask("export")).toBe(false);
    expect(slashCommandRunsAsTask("new")).toBe(false);
  });

  it("每条命令都有中英文可用的说明，且 id 唯一", () => {
    const ids = SLASH_COMMANDS.map((command) => command.id);
    expect(new Set(ids).size).toBe(ids.length);
    SLASH_COMMANDS.forEach((command) => {
      expect(findSlashCommand(command.id)).toBe(command);
      expect(t(command.labelKey)).not.toBe("");
      expect(t(command.descKey)).not.toBe("");
      expect(command.aliases.length).toBeGreaterThan(0);
    });
  });
});

describe("思考档位循环", () => {
  it("沿档位表前进并在末端回绕", () => {
    expect(nextReasoningEffort("")).toBe("none");
    expect(nextReasoningEffort("high")).toBe("");
    // 未知档位（手工写进 localStorage 的脏值）回到第一档。
    expect(nextReasoningEffort("xhigh" as never)).toBe("");
  });
});
