// SPDX-License-Identifier: Apache-2.0
/**
 * Presentational shell shared by the desktop and browser editions.
 *
 * The desktop AppShell and the browser BrowserShell inject their own platform data and
 * handlers (header actions, banners, navigation labels), while brand, sider, menu, header,
 * mobile drawer and the single scroll owner stay one implementation.
 */
import {
  MenuFoldOutlined,
  MenuOutlined,
  MenuUnfoldOutlined,
  QuestionCircleOutlined,
} from "@ant-design/icons";
import { Button, Layout, Menu, Tooltip, Typography } from "antd";
import type { MenuProps } from "antd";
import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { APP_NAME_KEY, APP_VERSION } from "../../config";
import { t, type MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import ThemeLogo from "../theme/ThemeLogo";
import MobileNavigation from "./MobileNavigation";
import RouteAccessibility from "./RouteAccessibility";
import { navigationPageLabelKey } from "./navigationConfig";

const { Sider, Header, Content } = Layout;

export interface AppShellScaffoldProps {
  menuItems: MenuProps["items"];
  selectedKey: string;
  onNavigate: (key: string) => void;
  /** Browser-only extra routes override the page title; desktop derives it from the path. */
  pageLabelKey?: MessageKey;
  /** Optional literal mobile page title (browser edition keeps prototype copy). */
  pageTitle?: string;
  /** Optional edition-specific overrides; desktop leaves them unset and keeps its catalog copy. */
  shellTitle?: string;
  brandCaption?: string;
  guideLabel?: string;
  headerActions: ReactNode;
  onBrandClick: () => void;
  brandTestId?: string;
  siderCollapsed: boolean;
  canToggleSider: boolean;
  onToggleSider: () => void;
  mobileNavigationOpen: boolean;
  onOpenMobileNavigation: () => void;
  onCloseMobileNavigation: () => void;
  onOpenGuide: () => void;
  /** Desktop announcement/task bars sit between the header and the single scroll pane. */
  afterHeader?: ReactNode;
  /** Browser offline/update/save notices live at the top of the scroll pane. */
  contentPrefix?: ReactNode;
  contentTestId?: string;
  menuButtonTestId?: string;
  mobileDrawerTestId?: string;
  guideTestId?: string;
  shellClassName?: string;
  children: ReactNode;
}

export default function AppShellScaffold({
  menuItems,
  selectedKey,
  onNavigate,
  pageLabelKey,
  pageTitle,
  shellTitle,
  brandCaption,
  guideLabel,
  headerActions,
  onBrandClick,
  brandTestId,
  siderCollapsed,
  canToggleSider,
  onToggleSider,
  mobileNavigationOpen,
  onOpenMobileNavigation,
  onCloseMobileNavigation,
  onOpenGuide,
  afterHeader,
  contentPrefix,
  contentTestId,
  menuButtonTestId,
  mobileDrawerTestId,
  guideTestId,
  shellClassName,
  children,
}: AppShellScaffoldProps) {
  useLocale();
  const location = useLocation();
  const resolvedPageLabelKey = pageLabelKey ?? navigationPageLabelKey(location.pathname);
  const shellClass = `app-shell${siderCollapsed ? " is-sider-collapsed" : ""}${shellClassName ? ` ${shellClassName}` : ""}`;

  return (
    <>
      <RouteAccessibility pageLabelKey={resolvedPageLabelKey} mainId="main-content" />
      <Layout className={shellClass}>
        <Sider
          className="app-sider"
          theme="light"
          width="var(--rf-sider-width)"
          collapsedWidth="var(--rf-sider-width)"
          collapsed={siderCollapsed}
        >
          <div className="app-brand-button">
            <button
              type="button"
              className="app-brand-mark app-brand-mark-button"
              onClick={onBrandClick}
              aria-label={t("navigation.shell.scrollTop")}
              data-testid={brandTestId}
            >
              <ThemeLogo />
            </button>
            <span className="app-brand-copy">
              <span className="app-brand-name">
                {t(APP_NAME_KEY)}
                <Tooltip title={t("navigation.shell.versionTooltip")}>
                  <span className="app-brand-version">
                    {/* "v" is the version protocol prefix, matching the desktop brand; not UI copy. */}
                    {String.fromCharCode(118) + APP_VERSION}
                  </span>
                </Tooltip>
              </span>
              <span className="app-brand-caption">
                {brandCaption ?? t("navigation.shell.brandCaption")}
              </span>
            </span>
            {canToggleSider && !siderCollapsed ? (
              <Tooltip title={t("navigation.shell.collapse")}>
                <Button
                  type="text"
                  size="small"
                  className="app-sider-toggle"
                  icon={<MenuFoldOutlined />}
                  aria-label={t("navigation.shell.collapse")}
                  onClick={onToggleSider}
                />
              </Tooltip>
            ) : null}
          </div>
          <Menu
            className="app-nav-menu"
            theme="light"
            mode="inline"
            inlineCollapsed={siderCollapsed}
            selectedKeys={[selectedKey]}
            items={menuItems}
            onClick={({ key }) => onNavigate(String(key))}
          />
          <div className="app-sider-footer">
            <div className="app-sider-footer-row">
              <Button
                className="app-guide-button"
                type="text"
                icon={<QuestionCircleOutlined />}
                onClick={onOpenGuide}
                aria-label={guideLabel ?? t("navigation.guide.open")}
                data-testid={guideTestId}
              >
                <span className="app-guide-label">{guideLabel ?? t("navigation.guide.open")}</span>
              </Button>
            </div>
          </div>
        </Sider>
        <Layout className="app-main">
          <Header className="app-header">
            <Button
              type="text"
              className="app-mobile-menu-button"
              id="mobile-navigation-trigger"
              icon={<MenuOutlined />}
              aria-label={t("navigation.shell.openMenu")}
              aria-expanded={mobileNavigationOpen}
              aria-controls={mobileNavigationOpen ? "mobile-navigation" : undefined}
              onClick={onOpenMobileNavigation}
              data-testid={menuButtonTestId}
            />
            {canToggleSider && siderCollapsed ? (
              <Tooltip title={t("navigation.shell.expand")}>
                <Button
                  type="text"
                  className="app-sider-expand"
                  icon={<MenuUnfoldOutlined />}
                  aria-label={t("navigation.shell.expand")}
                  onClick={onToggleSider}
                />
              </Tooltip>
            ) : null}
            <Typography.Text strong className="app-header-title">
              {shellTitle ?? t("navigation.shell.title")}
              <span className="app-header-page-label">{pageTitle ?? t(resolvedPageLabelKey)}</span>
            </Typography.Text>
            {headerActions}
          </Header>
          {afterHeader}
          <Content
            className="app-content"
            id="main-content"
            role="main"
            tabIndex={-1}
            data-testid={contentTestId}
          >
            {contentPrefix}
            {children}
          </Content>
        </Layout>
      </Layout>
      <MobileNavigation
        open={mobileNavigationOpen}
        items={menuItems}
        selectedKey={selectedKey}
        onClose={onCloseMobileNavigation}
        onNavigate={onNavigate}
        onOpenGuide={onOpenGuide}
        drawerTestId={mobileDrawerTestId}
      />
    </>
  );
}
