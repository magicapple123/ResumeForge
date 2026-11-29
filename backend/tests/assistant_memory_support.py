# SPDX-License-Identifier: Apache-2.0
"""助手「长期记忆」注入块标题的测试侧唯一一份字面量。

为什么单独一个模块：这个标题被三条守卫钉着（``test_assistant_memory`` /
``test_assistant_memory_inject_setting`` / ``test_assistant_memory_off``）。以前三处各写
一遍字面量，``bd2d747b``（"记忆块优先级写明最高"）给标题加上「（优先级最高）」时就只
改了其中一处，另外两处继续拿旧标题断言——测试一直绿，行为其实早就变了。

标题的**真源**是 ``app/services/assistant/memory_injection.render_memory_block``：那里是
列表第一行的内联字面量（该模块没有导出常量，所以不能 import）。这里逐字复制一份作为
"钉住措辞"的守卫——实现改标题时必须同时改这里，三条用例才会被一起重新审视。

注意别和 ``NO_MEMORY_HINT_BLOCK``（**没命中**记忆时的说明块，标题没有「（优先级最高）」）
混用：两个块是不同分支，用错标题会让用例在错误的分支上通过。
"""

#: 命中记忆时注入块的标题（与 ``memory_injection.render_memory_block`` 第一行逐字一致）。
MEMORY_BLOCK_HEADER = "【关于用户的长期记忆（优先级最高）】"

__all__ = ["MEMORY_BLOCK_HEADER"]
