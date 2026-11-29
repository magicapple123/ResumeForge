# SPDX-License-Identifier: Apache-2.0
"""守卫：`frontend/src` 里那些**只有真浏览器才看得出、jsdom 测不到**的样式不变量。

为什么值得一条测试守：投投悬浮球的视觉素材必须保持单一职责——球体只显示表情素材，
不再把纸飞机和星星烘焙或叠加到球身上；悬浮球的入口状态与定位样式也必须保持可检索，
否则用户会看到重复图形或在预览弹窗里失去入口。

放在后端测试里而不是前端：jsdom 不解析布局、也不加载 CSS（`?raw` 与
`import.meta.glob` 都被 vitest 的 CSS 处理挡掉，取回来是空串），而前端 tsconfig 不含
`@types/node`，读不到 `node:fs`。本项目已有"用后端测试守前端文件"的先例，见
``test_frontend_module_naming.py``。真正的几何量测在临时脚本里做过（起一个受控浏览器，
量椭圆上四个采样点是否都落在以球心为中心的椭圆上），那类脚本不进仓库。
"""

from __future__ import annotations

import re
from pathlib import Path

FRONTEND_SRC = Path(__file__).resolve().parents[2] / "frontend" / "src"
ORB_TSX = FRONTEND_SRC / "features" / "tou-tou" / "TouTouOrb.tsx"
# 2026 年样式表拆分：tou-tou.css（554 行，超 500 行预算）按分段标题切成两个分片，
# 平铺在 styles/ 下（antdOverrideGuard 的非递归扫描要求平铺），tou-tou.css 只剩 `@import` 清单。
# 分片清单与 tou-tou.css 的 import 顺序一一对应；守卫读全部片，不读聚合清单。
ORB_CSS_PARTS = (
    FRONTEND_SRC / "styles" / "tou-tou-orb.css",
    FRONTEND_SRC / "styles" / "tou-tou-cards.css",
)
CARD_CSS = FRONTEND_SRC / "features" / "tou-tou" / "tou-tou-assistant.css"
COMPOSER_CSS = FRONTEND_SRC / "styles" / "assistant-composer.css"
# 输入区高度的唯一真源（`autoSize` 行内高就写在这里，CSS 不再管高度）。
COMPOSER_TSX = FRONTEND_SRC / "features" / "assistant" / "components" / "AssistantComposer.tsx"
THEME_PROVIDER_TSX = FRONTEND_SRC / "components" / "ThemeProvider.tsx"
APP_THEME_TS = FRONTEND_SRC / "theme" / "appTheme.ts"
DARK_THEME_TS = FRONTEND_SRC / "theme" / "darkTheme.ts"
MAIN_TSX = FRONTEND_SRC / "main.tsx"
TOKENS_TS = FRONTEND_SRC / "theme" / "tokens.ts"


def _orb_css() -> str:
    """悬浮球样式表的全文（拼接全部拆分片，聚合清单本身不含规则）。"""
    return "\n".join(path.read_text(encoding="utf-8") for path in ORB_CSS_PARTS)


def test_popup_zindex_base_stays_above_the_floating_cards():
    """antd 弹层基准 z 必须高于投投助手卡（2990）/剪贴板卡（2985）。

    所有弹层经 getPopupContainer 挂到 body，z 由 seed token ``zIndexPopupBase``（默认
    1000）派生——不提基准的话，浮窗里的右键菜单、下拉、confirm、message 会被卡片整个
    盖住，表现为"点了没反应"（2026-10-02 用户报告的两处 bug 同根因）。jsdom 测不到
    视觉遮挡，在这里钉住配置防回漂。

    RF-12 之后基准经语义 token 引用（``layer.popupBase``），所以钉整条链：
    main.tsx 必须引用 token，tokens.ts 必须把值钉在 3100。
    """
    # 2026-10-19：深色改用独立 ThemeConfig 后，基准从 ThemeProvider 移进两套主题文件；
    # 两边**都**要引用语义 token（深色缺了就会出现"弹层被助手卡盖住"），不能写死数字。
    for path in (APP_THEME_TS, DARK_THEME_TS):
        assert "zIndexPopupBase: layer.popupBase" in path.read_text(encoding="utf-8"), path.name
    tokens = TOKENS_TS.read_text(encoding="utf-8")
    assert "popupBase: 3100" in tokens


def test_orb_no_longer_renders_satellite_icons():
    component = ORB_TSX.read_text(encoding="utf-8")
    stylesheet = _orb_css()
    assert "PlaneIcon" not in component
    assert "StarIcon" not in component
    assert "tt-orbit" not in component
    assert "tt-orbit" not in stylesheet


def test_orb_position_supports_all_four_edges():
    component = ORB_TSX.read_text(encoding="utf-8")
    hook = (FRONTEND_SRC / "features" / "tou-tou" / "useTouTouOrbDrag.ts").read_text(
        encoding="utf-8"
    )
    for edge in ("left", "right", "top", "bottom"):
        assert f'"{edge}"' in hook
        assert "is-edge-${position.side}" in component


def test_floating_panel_layout_prerequisites_stay_in_place():
    """浮窗排版有两条"规则静默失效"的坑，各钉一处。

    ① 输入框那条规定必须**直接落在 textarea 上**：当前 antd 的 `Input.TextArea` 不再渲染
    `.ant-input-textarea` 这层包装（实测 textarea 的父节点就是 `.assistant-composer`），
    选择器里串上它会匹配不到，规则一声不吭地失效——`styles/assistant-composer.css` 里那条
    104px 就是这么死的。

    ② 浮窗页容器必须是 `border-box`：全站默认 content-box 时，`height: 100%` 再加上内边距
    会比卡片高出一截，底部那行（发送按钮）被卡片的 `overflow: hidden` 裁掉。
    """
    # 先压平空白：prettier 会按行宽折行，直接比子串会被"换行位置"误伤。
    stylesheet = " ".join(CARD_CSS.read_text(encoding="utf-8").split())

    assert "composer textarea.ant-input" in stylesheet
    assert "box-sizing: border-box" in stylesheet


def test_composer_height_belongs_to_autosize_not_css():
    """输入区的高度只归 TSX 的 ``autoSize``，CSS 里不许再把它钉死。

    这条守卫原来是钉 `min-height/max-height: 104px !important` 的「锁高 + 内部滚动」
    两件套。#26（`2458a11e`）把输入区改成**单层卡片**后，边框/底色/阴影归卡片、输入框
    只负责文字，高度改由 `autoSize={{ minRows: 1, maxRows: 8 }}` 的行内样式给出——104px
    锁高是按设计删掉的，不是丢了。所以不变量换成"高度归属唯一"：

    1. 选择器仍**不许**串上 `.ant-input-textarea` 那层历史包装：antd 6 的 textarea 父节点
       就是 `.assistant-composer`，串上中间层整条规则会静默失效（这条规则曾因此死了很久）；
    2. CSS 里**不许**再给 textarea 写 `min-height` / `max-height`（不分是否 `!important`）：
       行内 `autoSize` 高与 CSS 高一起存在就是当初那种"两处争高"的 bug 形态，表现为
       长文本粘贴后输入框被重新撑开或钉死；
    3. 高度真源落在 `AssistantComposer.tsx` 的 `autoSize={{ minRows: 1, maxRows: 8 }}`。
    """
    stylesheet = " ".join(COMPOSER_CSS.read_text(encoding="utf-8").split())

    # 1) 输入框规则还在（删了就等于把外观交给 antd 默认值），且不串历史包装层。
    assert ".assistant-composer textarea.ant-input {" in stylesheet
    assert ".ant-input-textarea" not in stylesheet

    # 2) 任何落在 textarea 上的规则都不许抢高度：min/max-height 一处都不许有（含 !important）。
    height_locks = re.findall(r"textarea[^{}]*\{[^{}]*(?:min|max)-height[^{}]*\}", stylesheet)
    assert height_locks == [], f"CSS 不该再给输入框钉高度（归 autoSize）：{height_locks}"

    # 3) 高度真源：TSX 里必须是 1 行起、最多长到 8 行。
    composer = COMPOSER_TSX.read_text(encoding="utf-8")
    assert "autoSize={{ minRows: 1, maxRows: 8 }}" in composer


def test_peek_and_petted_presentations_stay_retrievable():
    """探头张望与被抚摸的展示层状态必须保持可检索（组件类名 ↔ 样式表动画成对出现）。

    这两个姿态各自由"JS 侧的类名"与"CSS 侧的关键帧"拼成：任何一半被改名或删除，
    球就会静静躺在边上毫无反应——jsdom 不加载 CSS，只能在这里钉住两半都还在。
    """
    component = ORB_TSX.read_text(encoding="utf-8")
    stylesheet = " ".join(_orb_css().split())

    # 被抚摸：组件叠 is-petted 类，样式表有对应的摇摆关键帧。
    assert '"is-petted"' in component
    assert "tt-pet-sway" in stylesheet
    # 探头张望：动画关键帧在样式表里（脸的选择在组件侧，由 TouTouOrb.test 钉住）。
    assert "tt-peek" in stylesheet
