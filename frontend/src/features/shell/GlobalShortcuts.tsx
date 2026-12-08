// SPDX-License-Identifier: Apache-2.0
/**
 * 全局快捷键的落点（R8 / 条目 16）：主题切换、打开设置、助手技能，以及三个页面导航
 * （求职邮件 / 岗位广场 / 投递进度）。
 *
 * 为什么集中在这一个组件里：这些动作"在哪都能按"，落点就是"整个应用"本身。
 * 分散到各页面注册会出现"在 A 页能用、B 页按了没反应"。其余动作（撤回/保存/搜索…）
 * 由各自页面注册，因为它们只在特定的编辑上下文里成立。
 *
 * 侧栏折叠（`mod+b`）**不在这里**：`useSiderCollapse` 是组件局部 state，在这里再调一次
 * 只会拿到第二份 state（按键只改它自己和 localStorage，外壳里的侧栏不会动）。
 * 那条注册在 `AppShell`，它持有真正的 `sider.collapsed`。
 */
import { useNavigate } from "react-router-dom";
import { useShortcut } from "../shortcuts/useShortcutKeymap";
import { toggleTheme } from "../theme/themeStore";

export default function GlobalShortcuts() {
  const navigate = useNavigate();

  useShortcut("toggleTheme", (event) => {
    event.preventDefault();
    toggleTheme();
  });
  useShortcut("openSettings", (event) => {
    event.preventDefault();
    navigate("/settings");
  });
  useShortcut("openSkills", (event) => {
    event.preventDefault();
    navigate("/skills");
  });
  // 条目 16：三个高频页面的直达键。跳到当前页是无害的（刻意不加 `when` 判断），
  // 否则用户在目标页按下会以为"按了没反应"。
  useShortcut("openMail", (event) => {
    event.preventDefault();
    navigate("/mail");
  });
  useShortcut("openJobs", (event) => {
    event.preventDefault();
    navigate("/jobs");
  });
  useShortcut("openTracker", (event) => {
    event.preventDefault();
    navigate("/tracker");
  });

  return null;
}
