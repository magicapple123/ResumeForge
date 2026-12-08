// SPDX-License-Identifier: Apache-2.0
/**
 * MarkdownBlock：块级 Markdown 子集的渲染与安全边界。
 *
 * 这一组用例守两件事：
 * 1. 模型输出里的 `**` / `-` / `1.` / `###` / 管道表格真的成型，而不是原样裸露
 *    （面试页曾经直接插值，用户看到的就是一堆星号和短横线）；
 * 2. **安全**：解析结果是 React 节点，`<script>` 与 `javascript:` 都不许被当成可执行内容。
 */
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MarkdownBlock from "./MarkdownBlock";

// 代码块「复制」走公共剪贴板工具；这里只看它拿到了什么、按钮怎么反馈。
const clipboard = vi.hoisted(() => ({ copyTextToClipboard: vi.fn() }));
vi.mock("../../utils/clipboard", () => clipboard);

function renderBlock(content: string) {
  return render(<MarkdownBlock content={content} />).container;
}

afterEach(() => {
  cleanup();
  clipboard.copyTextToClipboard.mockReset();
});

describe("MarkdownBlock 的块级渲染", () => {
  it("把 **粗体** 渲染成 strong，页面上不留星号", () => {
    const container = renderBlock("结论是 **cost 数据没有出处**。");
    expect(container.querySelectorAll("strong")).toHaveLength(1);
    expect(container.querySelector("strong")?.textContent).toBe("cost 数据没有出处");
    expect(container.textContent).not.toContain("**");
  });

  it("有序与无序列表各自成型，并带项目符号", () => {
    const container = renderBlock("1. 第一条\n2. 第二条\n- 无序项");
    const items = container.querySelectorAll(".assistant-markdown-list-item");
    expect(items).toHaveLength(3);
    // 标记在 aria-hidden 的 span 里：视觉上有缩进层级，读屏不会重复念编号。
    expect(items[0].querySelector("span")?.textContent).toBe("1.");
    expect(items[2].querySelector("span")?.textContent).toBe("•");
    expect(items[2].textContent).toContain("无序项");
  });

  it("### 标题渲染成 h4 层级标题", () => {
    const container = renderBlock("### 核心结论");
    expect(container.querySelector("h4")?.textContent).toBe("核心结论");
  });

  it("管道表格渲染成真正的 table", () => {
    const container = renderBlock("| 阶段 | 建议 |\n| --- | --- |\n| 网申 | 关注官网 |");
    expect(container.querySelectorAll("table")).toHaveLength(1);
    expect(container.querySelectorAll("th")).toHaveLength(2);
    expect(container.querySelectorAll("td")).toHaveLength(2);
    expect(container.querySelector("tbody")?.textContent).toContain("关注官网");
  });

  it("行内代码与链接可点，外链带 noopener noreferrer", () => {
    const container = renderBlock("看 `npm ci` 与 [官方文档](https://example.com/docs)");
    expect(container.querySelector("code")?.textContent).toBe("npm ci");
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe("https://example.com/docs");
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("段落之间由空行分隔，不会挤成一段", () => {
    const container = renderBlock("第一段\n\n第二段");
    expect(container.querySelectorAll("p")).toHaveLength(2);
    // 空行单独成为一个 spacer，而不是被塞进段落里（否则行距会翻倍）。
    expect(container.querySelectorAll(".assistant-markdown-spacer")).toHaveLength(1);
  });

  it("--- 与 *** 渲染成分隔线而不被列表抢走", () => {
    const container = renderBlock("上段\n---\n***\n- - -\n下段");
    expect(container.querySelectorAll("hr.assistant-markdown-rule")).toHaveLength(3);
    expect(container.querySelectorAll(".assistant-markdown-list-item")).toHaveLength(0);
    expect(container.textContent).not.toContain("---");
  });

  it("连续 > 引用行合并进同一个 blockquote 并去掉 >", () => {
    const container = renderBlock("> 第一行\n>\n> 第二行");
    const quotes = container.querySelectorAll("blockquote.assistant-markdown-quote");
    expect(quotes).toHaveLength(1);
    expect(quotes[0].querySelectorAll("p")).toHaveLength(2);
    expect(quotes[0].textContent).toContain("第一行");
    expect(quotes[0].textContent).toContain("第二行");
    expect(quotes[0].textContent).not.toContain(">");
  });

  it("引用内的行内代码渲染在 .assistant-markdown-quote code 内且不露出反引号", () => {
    const container = renderBlock("> 参考 `npm run test`");
    const code = container.querySelector(".assistant-markdown-quote code");
    expect(code?.textContent).toBe("npm run test");
    expect(container.textContent).not.toContain("`");
  });

  it("支持透传 onClick 给根容器", () => {
    const handleClick = vi.fn();
    const { container } = render(<MarkdownBlock content="hello" onClick={handleClick} />);
    fireEvent.click(container.firstElementChild as HTMLElement);
    expect(handleClick).toHaveBeenCalledTimes(1);
  });
});

describe("MarkdownBlock 的代码围栏（#2）", () => {
  it("闭合围栏渲染成 pre code，页面上不留反引号，并带语言标签", () => {
    const container = renderBlock("```python\nprint('hi')\n```");
    expect(container.querySelectorAll("pre")).toHaveLength(1);
    expect(container.querySelector("pre code")?.textContent).toBe("print('hi')");
    expect(container.querySelector(".assistant-code-block-lang")?.textContent).toBe("python");
    expect(container.textContent).not.toContain("```");
  });

  it("没有语言标签时按普通文本块渲染（#32），不再当成代码块", () => {
    const container = renderBlock("```\nplain\n```");
    expect(container.querySelector(".assistant-plain-block")?.textContent).toBe("plain");
    expect(container.querySelector(".assistant-code-block")).toBeNull();
    expect(container.querySelector("pre")).toBeNull();
  });

  it("无语言围栏保留换行与缩进，且没有代码标签 / 复制按钮（#32）", () => {
    const container = renderBlock(
      "```\nAICapabilityHub Pro · AI 能力执行与计量平台\n  组长（3 人团队）\n2026-10 - 2026-11\n```",
    );
    const block = container.querySelector(".assistant-plain-block");
    expect(block?.textContent).toBe(
      "AICapabilityHub Pro · AI 能力执行与计量平台\n  组长（3 人团队）\n2026-10 - 2026-11",
    );
    expect(container.querySelector(".assistant-code-block-lang")).toBeNull();
    expect(container.querySelector(".assistant-code-block-copy")).toBeNull();
    expect(container.querySelector(".assistant-code-block")).toBeNull();
  });

  it("带语言的围栏仍然是代码块（#32 不影响正常代码）", () => {
    const container = renderBlock("```python\nprint(1)\n```");
    expect(container.querySelector(".assistant-code-block")).not.toBeNull();
    expect(container.querySelector(".assistant-plain-block")).toBeNull();
    expect(container.querySelector(".assistant-code-block-copy")).not.toBeNull();
  });

  it("围栏未闭合（流式输出中途）时把剩余内容继续当代码，不解析成标题/表格/粗体", () => {
    const container = renderBlock("```python\n# 注释\n| a | b |\n**不该变粗**");
    expect(container.querySelectorAll("pre")).toHaveLength(1);
    expect(container.querySelector("h4")).toBeNull();
    expect(container.querySelector("table")).toBeNull();
    expect(container.querySelector("strong")).toBeNull();
    const code = container.querySelector("pre code")?.textContent ?? "";
    expect(code).toContain("# 注释");
    expect(code).toContain("**不该变粗**");
  });

  it("四个反引号围栏里的三个反引号不是闭合，内容原样保留", () => {
    const container = renderBlock("````markdown\n```js\nconst a = 1;\n```\n````");
    expect(container.querySelectorAll("pre")).toHaveLength(1);
    const code = container.querySelector("pre code")?.textContent ?? "";
    expect(code).toContain("```js");
    expect(code).toContain("const a = 1;");
    expect(container.querySelector(".assistant-code-block-lang")?.textContent).toBe("markdown");
  });

  it("~~~ 围栏同样生效，反引号行不能闭合它", () => {
    const container = renderBlock("~~~javascript\n```\nkeep\n~~~");
    expect(container.querySelectorAll("pre")).toHaveLength(1);
    expect(container.querySelector(".assistant-code-block-lang")?.textContent).toBe("javascript");
    const code = container.querySelector("pre code")?.textContent ?? "";
    expect(code).toContain("```");
    expect(code).toContain("keep");
  });

  it("代码里的 # ** | 与 URL 一律按原文显示（不走行内解析）", () => {
    // 表格那两行是**完整的** Markdown 表格（表头 + 分隔行）：围栏分支只要晚于表格分支，
    // 这两行就会被抢成一张真表格——这条用例守的就是"先判围栏"这个顺序。
    const source = "# 标题\n**粗体**\n| a | b |\n| --- | --- |\n| 1 | 2 |\nhttps://example.com";
    const container = renderBlock("```md\n" + source + "\n```");
    // 先看 `|`：围栏一旦被段落兜底抢走，表头 + 分隔行就会拼出一张真表格。
    expect(container.querySelector("table")).toBeNull();
    expect(container.querySelector("h4")).toBeNull();
    expect(container.querySelector("strong")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("pre code")?.textContent).toBe(source);
  });

  it("围栏里的 <script> 仍然只是文本", () => {
    const container = renderBlock("```html\n<script>alert(1)</script>\n```");
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("pre code")?.textContent).toContain("<script>");
  });

  it("围栏后面的内容仍按正常块解析（不会把整篇都吞进代码）", () => {
    const container = renderBlock("```text\ncode\n```\n\n正文");
    expect(container.querySelectorAll("pre")).toHaveLength(1);
    expect(container.querySelector("p")?.textContent).toBe("正文");
  });

  it("复制按钮把整段代码交给剪贴板（不裁空白），成功后切到已复制态", async () => {
    clipboard.copyTextToClipboard.mockResolvedValue(true);
    const container = renderBlock("```py\n  indented = True\n```");
    fireEvent.click(container.querySelector(".assistant-code-block-copy") as HTMLElement);
    await waitFor(() =>
      expect(container.querySelector(".assistant-code-block-copy--copied")).not.toBeNull(),
    );
    expect(clipboard.copyTextToClipboard).toHaveBeenCalledWith("  indented = True", document, {
      trim: false,
    });
  });

  it("复制失败时按钮换成失败态，代码本身照旧可读可手动选中", async () => {
    clipboard.copyTextToClipboard.mockResolvedValue(false);
    const container = renderBlock("```py\nprint(1)\n```");
    fireEvent.click(container.querySelector(".assistant-code-block-copy") as HTMLElement);
    await waitFor(() =>
      expect(container.querySelector(".assistant-code-block-copy--failed")).not.toBeNull(),
    );
    expect(container.querySelector("pre code")?.textContent).toBe("print(1)");
  });
});

describe("MarkdownBlock 的安全边界", () => {
  it("<script> 与内联事件不会被当成 HTML 执行", () => {
    const container = renderBlock('<script>alert("xss")</script><img src=x onerror="alert(1)">');
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    // 原样当文本画出来：用户看得见它是什么，但它什么都不做。
    expect(container.textContent).toContain("<script>");
  });

  it("javascript: 链接退化成纯文本，不产生可点的 a", () => {
    const container = renderBlock("[点我](javascript:alert(1))");
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("javascript:alert(1)");
  });
});

describe("MarkdownBlock 代码高亮（Q16）", () => {
  it("Python：关键字 / 注释 / 字符串分别着色，textContent 仍是原文", () => {
    const code = 'def greet(name):\n    # 问候\n    return "hi " + name';
    const container = renderBlock("```python\n" + code + "\n```");
    const pre = container.querySelector("pre code");

    expect(pre?.textContent).toBe(code);
    expect(pre?.querySelector(".token.keyword")?.textContent).toBe("def");
    expect(pre?.querySelector(".token.comment")?.textContent).toContain("问候");
    expect(pre?.querySelector(".token.string")?.textContent).toContain('"hi "');
  });

  it("py 别名与 python 同级生效，Rust / PowerShell 语言包可用", () => {
    const py = renderBlock("```py\nreturn 1\n```");
    expect(py.querySelector(".token.keyword")?.textContent).toBe("return");

    const rust = renderBlock("```rs\npub struct A;\n```");
    expect(rust.querySelector(".token.keyword")).not.toBeNull();

    const shell = renderBlock("```ps1\nGet-ChildItem\n```");
    expect(shell.querySelector("pre code")?.textContent).toBe("Get-ChildItem");
  });

  it("未知语言：只是纯文本代码块，不生成假高亮；无语言围栏走普通文本块", () => {
    const unknown = renderBlock("```klingon\nfoo bar\n```");
    expect(unknown.querySelector(".token")).toBeNull();
    expect(unknown.querySelector("pre code")?.textContent).toBe("foo bar");

    // #32：无语言围栏不再进 `CodeBlock`（没有标签、没有复制按钮），按原文渲染。
    const plain = renderBlock("```\n<b>raw</b>\n```");
    expect(plain.querySelector(".token")).toBeNull();
    expect(plain.querySelector(".assistant-plain-block")?.textContent).toBe("<b>raw</b>");
    expect(plain.querySelector("b")).toBeNull();
  });

  it("高亮不改变复制内容（原始缩进逐字进剪贴板）", async () => {
    clipboard.copyTextToClipboard.mockResolvedValue(true);
    const container = renderBlock("```ts\n  const a = 1;\n```");
    fireEvent.click(container.querySelector(".assistant-code-block-copy") as HTMLElement);

    await waitFor(() =>
      expect(clipboard.copyTextToClipboard).toHaveBeenCalledWith("  const a = 1;", document, {
        trim: false,
      }),
    );
    expect(container.querySelector(".token.keyword")?.textContent).toBe("const");
  });
});
