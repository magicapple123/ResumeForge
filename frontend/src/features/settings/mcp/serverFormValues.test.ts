// SPDX-License-Identifier: Apache-2.0
/**
 * 表单值与请求体之间的转换（纯函数）。
 *
 * 钉住两件事：**两种传输的字段互斥**（切到 HTTP 后不能把上次填的命令一起提交），以及
 * 环境变量文本框的解析口径（没有 `=` 的行忽略、值里可以再有 `=`）。
 */
import { describe, expect, it } from "vitest";

import { envOf, envTextOf, initialValues, linesOf, toInput } from "./serverFormValues";

const BASE = {
  name: " demo ",
  transport: "stdio" as const,
  url: "http://127.0.0.1:1/mcp",
  command: " npx ",
  args: " -y\nserver \n\n",
  env: "TOKEN=abc\nBROKEN\nURL=https://x/?a=1\n",
  enabled: true,
  read_only: false,
  accept: true,
};

describe("MCP 表单转换", () => {
  it("stdio 只提交命令相关字段，url 被清空", () => {
    const input = toInput(BASE);
    expect(input.url).toBe("");
    expect(input.command).toBe("npx");
    expect(input.args).toEqual(["-y", "server"]);
    expect(input.env).toEqual({ TOKEN: "abc", URL: "https://x/?a=1" });
    expect(input.accept_local_execution).toBe(true);
  });

  it("http 只提交地址，命令相关字段被清空", () => {
    const input = toInput({ ...BASE, transport: "http" });
    expect(input.url).toBe("http://127.0.0.1:1/mcp");
    expect(input.command).toBe("");
    expect(input.args).toEqual([]);
    expect(input.env).toEqual({});
    expect(input.accept_local_execution).toBe(false);
  });

  it("名字去首尾空白，开关保持布尔", () => {
    const input = toInput(BASE);
    expect(input.name).toBe("demo");
    expect(input.enabled).toBe(true);
    expect(input.read_only).toBe(false);
  });

  it("文本行解析去空行与空白", () => {
    expect(linesOf(" a \n\n b ")).toEqual(["a", "b"]);
    expect(linesOf("")).toEqual([]);
  });

  it("env 解析忽略无等号的行与空键", () => {
    expect(envOf("A=1\n=2\nJUST_KEY\nB=x=y")).toEqual({ A: "1", B: "x=y" });
  });

  it("回显时 env 只给键（值永不下行）", () => {
    expect(envTextOf(["TOKEN", "OTHER"])).toBe("TOKEN=\nOTHER=");
  });

  it("新建时默认不启用且只读", () => {
    const values = initialValues(null);
    expect(values.enabled).toBe(false);
    expect(values.read_only).toBe(true);
    expect(values.transport).toBe("http");
  });

  it("编辑时回填命令行与参数，确认框默认不勾", () => {
    const values = initialValues({
      id: 3,
      name: "local",
      transport: "stdio",
      url: "",
      command: "npx",
      args: ["-y", "server"],
      env_keys: ["TOKEN"],
      enabled: true,
      read_only: true,
      command_line: "npx -y server",
      tools: [],
      visible_tool_count: 0,
      last_ok_at: null,
      last_error: "",
    });
    expect(values.args).toBe("-y\nserver");
    expect(values.env).toBe("TOKEN=");
    expect(values.accept).toBe(false);
  });
});
