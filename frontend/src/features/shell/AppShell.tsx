// SPDX-License-Identifier: Apache-2.0
import AppHeaderActions from "./AppHeaderActions";
import AppShellScaffold from "./AppShellScaffold";
import DesktopTitleBar from "../desktop/DesktopTitleBar";
import { OPEN_USER_GUIDE_EVENT } from "../desktop/desktopShellBridge";
import AnnouncementBar from "../../components/common/AnnouncementBar";
import BackgroundTaskBar from "./BackgroundTaskBar";
import BackgroundTaskProgress from "./BackgroundTaskProgress";
import BulkAiFloatingBar from "./BulkAiFloatingBar";
import { useUpdateAnnouncement } from "../announcements/useUpdateAnnouncement";
import StartupUpdatePrompt from "../updates/StartupUpdatePrompt";
import UpdateInstalledToast from "../updates/UpdateInstalledToast";
import StarPromptModal from "./StarPromptModal";
import PageSkeleton from "../../components/common/PageSkeleton";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { registerTaskNavigate } from "../../utils/taskNotify";
import {
  NAVIGATION_ITEMS,
  PRIMARY_NAVIGATION_ITEMS,
  filterNavigationItems,
  pathMatchesNavigationItem,
} from "./navigationConfig";
import { buildShellMenuItems } from "./shellNavigation";
import TaskCompletionNotifier from "./TaskCompletionNotifier";
import { useLocale } from "../../i18n/i18nContext";
import GlobalOverlays from "./GlobalOverlays";
import AiPolishLayer from "../ai-polish/AiPolishLayer";
import { ContextMenuHost } from "../context-menu/ContextMenuHost";
import ShortcutProvider from "../shortcuts/ShortcutProvider";
import { useShortcut } from "../shortcuts/useShortcutKeymap";
import HelpModeBadge from "../help-mode/HelpModeBadge";
import { toggleHelpMode } from "../help-mode/helpModeStore";
import { triggerJobCreate } from "../shortcuts/runtimeTargets";
import { useAppShortcuts } from "../shortcuts/useAppShortcuts";
import FloatingAssistantHost from "./FloatingAssistantHost";
import TouTouClipboardCard from "../tou-tou/TouTouClipboardCard";
import TouTouOrb from "../tou-tou/TouTouOrb";
import { TouTouProvider } from "../tou-tou/TouTouProvider";
import { installTouTouCardGuards } from "../tou-tou/touTouCardGuards";
import { useNavigationVisibility } from "../../hooks/useNavigationVisibility";
import { useSiderCollapse } from "../../hooks/useSiderCollapse";
import { useResponsiveShell } from "../../hooks/useResponsiveShell";
import { resolveResumeCenterEntry } from "../../utils/resumeCenterDefaultView";
import { useBrandMarkGesture } from "./useBrandMarkGesture";
import {
  AnalyticsPage,
  ApplyPage,
  AssistantPage,
  ClaimsPage,
  DrillPage,
  ExternalResumesPage,
  FavoritesPage,
  HomePage,
  InterviewPage,
  JobsPage,
  KnowledgePage,
  MailPage,
  MaterialsPage,
  ProfilePage,
  ResumesPage,
  SettingsPage,
  SkillsPage,
  TrackerPage,
  TrashPage,
  WebFormPage,
} from "../../pages/registry";
import { UserGuideModal } from "../../pages/modals";
import { consumeFirstVisitGuide, setUserGuideVisible } from "../../utils/userGuide";
// 投投宣传图（透明底抠图）：GitHub Star 提示弹窗用。

/** 首屏预热：起始延迟、每批 chunk 数与空闲调度参数。 */
const PRELOAD_START_DELAY_MS = 800;
const PRELOAD_BATCH_SIZE = 3;
const PRELOAD_IDLE_TIMEOUT_MS = 3_000;
const PRELOAD_IDLE_FALLBACK_MS = 200;

/**
 * 侧栏导航按「找岗位 → 做简历 → 投递跟进 → 面试准备 → 我的数据 → 系统」的顺序分组。
 *
 * 分组依据是用户真实的使用顺序，而不是功能上线时间：收藏夹紧跟岗位广场（同属"找岗位"），
 * 「我的资料」排在资料箱/工作台之前（它是后面几项的数据来源），「事实台账」靠近设置
 * （属于数据核对一类的低频入口）。**顺序即分组，不额外加分隔标题**——侧栏只有 200px，
 * 加分组标题会把 13 项挤成两屏。
 */
export default function AppShell() {
  const locale = useLocale();
  const shell = useResponsiveShell();
  const navigate = useNavigate();
  const location = useLocation();
  // 全局完成通知的动作按钮（如"查看结果"）跳页面用：Router 内注册，Router 外静默。
  useEffect(() => {
    registerTaskNavigate(navigate);
    return () => registerTaskNavigate(null);
  }, [navigate]);
  const [guideOpen, setGuideOpen] = useState(false);
  // 本次会话是否由「首次访问」自动弹出的：只有这一种打开先给「快速开始」首屏；
  // 关闭后归位，侧栏「使用指南」重开一律直接进完整 8 步视图。
  const [guideOpenedAutomatically, setGuideOpenedAutomatically] = useState(false);
  // GitHub Star 提示：点页头 GitHub 图标时随直跳弹一次轻提示（不做持久化，用户要求每次都提醒）。
  const [starModalOpen, setStarModalOpen] = useState(false);
  const [floatingAssistantOpen, setFloatingAssistantOpen] = useState(false);
  const [clipboardOpen, setClipboardOpen] = useState(false);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const closeMobileNavigation = useCallback(() => setMobileNavigationOpen(false), []);
  // 投投卡片的焦点豁免守卫：**必须在应用启动时装**（不能等卡片打开 —— React 子组件的
  // effect 先于父组件执行，晚装会让自动聚焦先被 antd 的焦点陷阱抢走）。函数幂等
  // （模块级标志），StrictMode 双挂载与 HMR 都不会重复注册，所以这里不需要清理函数。
  // 细节与失效条件见 `tou-tou/touTouCardGuards.ts` 文件头。
  useEffect(() => {
    installTouTouCardGuards();
  }, []);
  // 品牌图标三联手势（1=回顶部 / 2=刷新当前页 / 3=回首页）+ Alt+R、Alt+Home 键盘兜底。
  // 逻辑在 `features/shell/useBrandMarkGesture.ts`：本文件贴着 500 行硬预算。
  const brandMark = useBrandMarkGesture();
  // R5 快捷键的三个全局落点，全部接在既有实现上（不新造入口）：
  // 搜索 = 跳首页 + 聚焦首页那个全站搜索框；助手 = 复用悬浮助手卡的开关；
  // 新建岗位 = 岗位页自己登记的"打开新建弹窗"（不在岗位页就什么都不做）。
  useShortcut("assistant", () => setFloatingAssistantOpen((open) => !open));
  // I-18：提示模式开关。落点是全局单例，所以挂在外壳而不是各页面。
  useShortcut("showHints", () => toggleHelpMode());
  useShortcut("newJob", () => location.pathname === "/jobs" && triggerJobCreate());
  useAppShortcuts(() => setFloatingAssistantOpen(true));
  // 公告条唯一的真实来源（更新可用 / 安装包已下载）；失败静默，不留痕。
  useUpdateAnnouncement();
  const { hiddenKeys } = useNavigationVisibility();
  // 侧栏折叠：窄档由断点强制（shell.collapsed）；宽档才允许用户手动收起，偏好本地持久化。
  const sider = useSiderCollapse();
  const siderCollapsed = shell.collapsed || sider.collapsed;
  // 窄档展开也放不下文字（宽度由 CSS 断点给成 64），所以那里不给切换按钮。
  const canToggleSider = !shell.collapsed;
  // 条目 16：mod+b 折叠侧栏。必须注册在这里——`useSiderCollapse` 是组件局部 state，
  // 在 `GlobalShortcuts` 里再调一次只会拿到第二份 state（只改 localStorage，侧栏不动）。
  useShortcut("toggleSider", () => sider.toggle(), canToggleSider);
  const visiblePrimaryItems = useMemo(
    () => filterNavigationItems(PRIMARY_NAVIGATION_ITEMS, hiddenKeys, location.pathname),
    [hiddenKeys, location.pathname],
  );
  const preloaders = useMemo<Record<string, () => Promise<unknown>>>(
    () => ({
      "/": HomePage.preload,
      "/jobs": JobsPage.preload,
      "/profile": ProfilePage.preload,
      "/claims": ClaimsPage.preload,
      "/claims/drill": DrillPage.preload,
      "/resumes": ResumesPage.preload,
      "/resumes/external": ExternalResumesPage.preload,
      "/apply": ApplyPage.preload,
      "/webform": WebFormPage.preload,
      "/mail": MailPage.preload,
      "/tracker": TrackerPage.preload,
      "/favorites": FavoritesPage.preload,
      "/assistant": AssistantPage.preload,
      "/materials": MaterialsPage.preload,
      "/knowledge": KnowledgePage.preload,
      "/skills": SkillsPage.preload,
      "/interview": InterviewPage.preload,
      "/analytics": AnalyticsPage.preload,
      "/settings": SettingsPage.preload,
      "/trash": TrashPage.preload,
    }),
    [],
  );
  /**
   * 预热只影响"快不快"，不影响"能不能"：真导航时 `lazy()` 会自己再取一次（失败缓存已在
   * `pages/registry.ts` 里清掉），错误由 `AppErrorBoundary` 按"页面代码没能加载完整"报。
   * 这里必须吞掉——空闲分批预热失败时没人 await，不吞就是一条没人处理的 rejection。
   */
  const preloadPage = useCallback(
    (path: string) => {
      void preloaders[path]?.().catch(() => {});
    },
    [preloaders],
  );
  /** 侧栏入口统一出口：只有「简历中心」按用户偏好改写目标（Q2），其余原样。 */
  const navigateFromNav = (key: string) => {
    const target = resolveResumeCenterEntry(key);
    void preloadPage(target);
    navigate(target);
  };
  const menuItems = useMemo(() => {
    // t() 是模块级函数，不会自己触发重算；语言变了要重新生成侧栏文案。
    void locale;
    return buildShellMenuItems(visiblePrimaryItems, {
      onHover: (key) => void preloadPage(key),
    });
  }, [locale, preloadPage, visiblePrimaryItems]);
  const selectedKey =
    NAVIGATION_ITEMS.find((item) => pathMatchesNavigationItem(location.pathname, item))?.key ?? "/";

  useEffect(() => {
    // 首屏稳定后预热页面代码块，但不触发页面数据请求；首次点击侧栏时只需挂载组件。
    // 18 个 chunk 一次性发起会挤占带宽并触发一串编译，改为空闲时分批（每批 3 个）。
    // jsdom / 旧环境没有 requestIdleCallback：特性检测后回退 setTimeout。
    const requestIdle =
      typeof window.requestIdleCallback === "function"
        ? (task: () => void) =>
            window.requestIdleCallback(() => task(), { timeout: PRELOAD_IDLE_TIMEOUT_MS })
        : (task: () => void) => window.setTimeout(task, PRELOAD_IDLE_FALLBACK_MS);
    const cancelIdle =
      typeof window.cancelIdleCallback === "function"
        ? (handle: number) => window.cancelIdleCallback(handle)
        : (handle: number) => window.clearTimeout(handle);

    let cancelled = false;
    let idleHandle: number | null = null;
    const paths = Object.keys(preloaders);
    let index = 0;
    const runNextBatch = () => {
      if (cancelled) return;
      const end = Math.min(index + PRELOAD_BATCH_SIZE, paths.length);
      for (; index < end; index += 1) {
        const preload = preloaders[paths[index]];
        // 预热失败不得产生未处理的 rejection：这条路径没有任何人 await。
        if (typeof preload === "function") void preload().catch(() => {});
      }
      if (index < paths.length) {
        idleHandle = requestIdle(runNextBatch);
      }
    };

    const timer = window.setTimeout(() => {
      idleHandle = requestIdle(runNextBatch);
    }, PRELOAD_START_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (idleHandle !== null) cancelIdle(idleHandle);
    };
  }, [preloaders]);

  // StrictMode 下 consume 会写两次 localStorage 标记，因此必须在 effect 中原子
  // 消费而不是渲染期求值（渲染期求值会被双调用打断原子性）。按书面理由豁免。
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (consumeFirstVisitGuide()) {
      setGuideOpenedAutomatically(true);
      setGuideOpen(true);
    }
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  // 引导开关状态同步给首页的「近期提醒」启动弹窗：欢迎在前、提醒在后，两个不叠。
  useEffect(() => {
    setUserGuideVisible(guideOpen);
  }, [guideOpen]);

  // 桌面标题栏「帮助 → 使用指南」：标题栏与引导弹窗分属两棵组件树，用窗口事件对接；
  // 浏览器版没有标题栏，事件永远不会来（监听成本为零）。
  useEffect(() => {
    const openGuide = () => setGuideOpen(true);
    window.addEventListener(OPEN_USER_GUIDE_EVENT, openGuide);
    return () => window.removeEventListener(OPEN_USER_GUIDE_EVENT, openGuide);
  }, []);

  /**
   * 在线体验模式：接收官网 iframe 发来的切页指令。
   *
   * 动态 import 是刻意的——静态引入会让 `src/demo/*` 进入主发行包的依赖图。
   * 演示构建里这一段会真正跑起来；普通构建里 `import.meta.env.VITE_DEMO_MODE`
   * 恒为 undefined，条件永假，打包器把整块摇掉。
   */
  useEffect(() => {
    if (import.meta.env.VITE_DEMO_MODE !== "1") return;
    let uninstall: (() => void) | undefined;
    void import("../../demo/demoBridge").then(({ installDemoBridge }) => {
      uninstall = installDemoBridge(navigate);
    });
    return () => uninstall?.();
  }, [navigate]);

  const navigateFromGuide = (path: string) => {
    navigate(path);
  };

  return (
    <TouTouProvider>
      <>
        {/* 桌面自绘标题栏（§19）：浏览器版组件自身返回 null，不占位、不挂监听。 */}
        <DesktopTitleBar />
        {/* 批次完成全局通知：挂在布局层，投递/采集跑完时无论用户在哪个页面都能收到。 */}
        <TaskCompletionNotifier />
        {/* 全局 AI 润色：文档级监听，任何输入框里选中一段文字都能就地改写。 */}
        <AiPolishLayer />
        {/* 全局**唯一**右键浮层宿主（问题 25）：只订阅模块级 store，不需要 children，
            也不向下提供任何 context。全站只此一处，多放一份就会叠出两张菜单。 */}
        <ContextMenuHost />
        <HelpModeBadge />
        {/* 快捷键：唯一的 keydown 监听挂载点；动作由各页面用 useShortcut 自己认领。 */}
        <ShortcutProvider />
        <GlobalOverlays />
        {/* 悬浮球等浮层放在 AppShellScaffold 之后：跳过链接（.app-skip-link）必须排在
            所有可聚焦元素之前，否则第一次 Tab 会先落到悬浮球按钮而绕过跳转正文。 */}
        <AppShellScaffold
          menuItems={menuItems}
          selectedKey={selectedKey}
          onNavigate={navigateFromNav}
          headerActions={
            <AppHeaderActions hiddenKeys={hiddenKeys} onStarClick={() => setStarModalOpen(true)} />
          }
          onBrandClick={brandMark.onClick}
          siderCollapsed={siderCollapsed}
          canToggleSider={canToggleSider}
          onToggleSider={sider.toggle}
          mobileNavigationOpen={mobileNavigationOpen}
          onOpenMobileNavigation={() => setMobileNavigationOpen(true)}
          onCloseMobileNavigation={closeMobileNavigation}
          onOpenGuide={() => setGuideOpen(true)}
          afterHeader={
            <>
              {/* 顶部公告条：常驻、手关、不自动消失。无公告时自身 return null。 */}
              <AnnouncementBar />
              {/* 常驻任务条：无任务时组件自身 return null，不占位。 */}
              <BackgroundTaskBar />
              {/* 批量生成/解读的跨页浮条：与任务条同级；只在非岗位页出现。 */}
              <BulkAiFloatingBar />
            </>
          }
        >
          <Suspense fallback={<PageSkeleton rows={8} />}>
            <Outlet />
            <BackgroundTaskProgress />
          </Suspense>
        </AppShellScaffold>
        <TouTouOrb
          isWebform={location.pathname === "/webform"}
          onOpen={() => {
            // 同上：悬浮助手卡自己在 Suspense 里取模块，这里只是提前热一下，失败不该冒泡。
            void AssistantPage.preload().catch(() => {});
            setFloatingAssistantOpen(true);
          }}
          onOpenClipboard={() => setClipboardOpen(true)}
        />
        {/* 悬浮球助手宿主：外壳 + 浮窗里的助手页 + 接住划词「问助手」的请求（#12）。 */}
        <FloatingAssistantHost
          open={floatingAssistantOpen}
          onClose={() => setFloatingAssistantOpen(false)}
        />
        <TouTouClipboardCard open={clipboardOpen} onClose={() => setClipboardOpen(false)} />
        {guideOpen && (
          <Suspense fallback={null}>
            <UserGuideModal
              open
              // 首次自动弹出先给「快速开始」首屏；侧栏「使用指南」重开时不带该 prop，
              // 直接进完整 8 步视图。
              initialQuickStart={guideOpenedAutomatically}
              onClose={() => {
                setGuideOpen(false);
                setGuideOpenedAutomatically(false);
              }}
              onNavigate={navigateFromGuide}
            />
          </Suspense>
        )}
        <StarPromptModal open={starModalOpen} onClose={() => setStarModalOpen(false)} />
        {/* 启动更新弹窗（UP-01）：自己判断延迟、稍后/跳过与首访指南排队，外壳只挂一次。 */}
        <StartupUpdatePrompt />
        {/* 更新装成之后的那一句（S4-2）：非桌面环境自身返回 null，不占位、不挂监听。 */}
        <UpdateInstalledToast />
      </>
    </TouTouProvider>
  );
}
