// SPDX-License-Identifier: Apache-2.0
import {
  createBrowserRouter,
  createRoutesFromElements,
  Route,
  RouterProvider,
} from "react-router-dom";
import { useState } from "react";
import AiPage from "./v3/pages/ai/AiPage";
import HomePage from "./v3/pages/home/HomePage";
import InterviewPage from "./v3/pages/interview/InterviewPage";
import JobsPage from "./v3/pages/jobs/JobsPage";
import OnlyDesktopPage from "./v3/pages/only/OnlyDesktopPage";
import ProfilePage from "./v3/pages/profile/ProfilePage";
import ResumeWorkbenchPage from "./v3/pages/resumes/ResumeWorkbenchPage";
import ResumesPage from "./v3/pages/resumes/ResumesPage";
import SettingsPage from "./v3/pages/settings/SettingsPage";
import V3Shell from "./v3/shell/V3Shell";

/** Lite keeps exactly seven modules; every other URL shows the moved-to-desktop notice. */
function routeTree() {
  return (
    <Route element={<V3Shell />}>
      <Route index element={<HomePage />} />
      <Route path="jobs" element={<JobsPage />} />
      <Route path="resumes" element={<ResumesPage />} />
      <Route path="resumes/edit" element={<ResumeWorkbenchPage />} />
      <Route path="resumes/preview" element={<ResumeWorkbenchPage />} />
      <Route path="profile" element={<ProfilePage />} />
      <Route path="interview" element={<InterviewPage />} />
      <Route path="ai" element={<AiPage />} />
      <Route path="settings" element={<SettingsPage />} />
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
