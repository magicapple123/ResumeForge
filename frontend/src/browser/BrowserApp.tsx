// SPDX-License-Identifier: Apache-2.0
import {
  createBrowserRouter,
  createRoutesFromElements,
  Route,
  RouterProvider,
} from "react-router-dom";
import { lazy, Suspense, useState, type ReactNode } from "react";
import { V3 } from "../i18n/messages/browser/v3/browserV3";
import OnlyDesktopPage from "./v3/pages/only/OnlyDesktopPage";
import V3Shell from "./v3/shell/V3Shell";

// R20: every module is a route-level chunk. The workbench chunk carries pdf-lib /
// fontkit / pdfjs, the AI chunk carries its runners, and neither is fetched until
// the user actually opens that route (the initial bundle only holds the shell).
const HomePage = lazy(() => import("./v3/pages/home/HomePage"));
const JobsPage = lazy(() => import("./v3/pages/jobs/JobsPage"));
const ResumesPage = lazy(() => import("./v3/pages/resumes/ResumesPage"));
const ResumeWorkbenchPage = lazy(() => import("./v3/pages/resumes/ResumeWorkbenchPage"));
const ProfilePage = lazy(() => import("./v3/pages/profile/ProfilePage"));
const InterviewPage = lazy(() => import("./v3/pages/interview/InterviewPage"));
const AiPage = lazy(() => import("./v3/pages/ai/AiPage"));
const SettingsPage = lazy(() => import("./v3/pages/settings/SettingsPage"));

function page(node: ReactNode) {
  return <Suspense fallback={<div className="v3-loading">{V3.s_300ee3de}</div>}>{node}</Suspense>;
}

/** Lite keeps exactly seven modules; every other URL shows the moved-to-desktop notice. */
function routeTree() {
  return (
    <Route element={<V3Shell />}>
      <Route index element={page(<HomePage />)} />
      <Route path="jobs" element={page(<JobsPage />)} />
      <Route path="resumes" element={page(<ResumesPage />)} />
      <Route path="resumes/edit" element={page(<ResumeWorkbenchPage />)} />
      <Route path="resumes/preview" element={page(<ResumeWorkbenchPage />)} />
      <Route path="profile" element={page(<ProfilePage />)} />
      <Route path="interview" element={page(<InterviewPage />)} />
      <Route path="ai" element={page(<AiPage />)} />
      <Route path="settings" element={page(<SettingsPage />)} />
      <Route path="*" element={<OnlyDesktopPage />} />
    </Route>
  );
}

export default function BrowserApp() {
  const [router] = useState(() => {
    const rawBase = import.meta.env.BASE_URL || "/";
    const basename = rawBase.replace(/\/+$/, "") || undefined;
    return createBrowserRouter(createRoutesFromElements(routeTree()), { basename });
  });
  return <RouterProvider router={router} />;
}
