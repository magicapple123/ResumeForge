// SPDX-License-Identifier: Apache-2.0
import {
  createBrowserRouter,
  createRoutesFromElements,
  Navigate,
  Route,
  RouterProvider,
} from "react-router-dom";
import { useState } from "react";
import AiPage from "./v3/pages/ai/AiPage";
import AnalyticsPage from "./v3/pages/local/AnalyticsPage";
import ClaimsDrillPage from "./v3/pages/local/ClaimsDrillPage";
import ClaimsPage from "./v3/pages/local/ClaimsPage";
import ExternalResumePage from "./v3/pages/local/ExternalResumePage";
import FavoritesPage from "./v3/pages/favorites/FavoritesPage";
import HomePage from "./v3/pages/home/HomePage";
import InterviewPage from "./v3/pages/interview/InterviewPage";
import JobsPage from "./v3/pages/jobs/JobsPage";
import KnowledgePage from "./v3/pages/local/KnowledgePage";
import MaterialsPage from "./v3/pages/materials/MaterialsPage";
import OnlyDesktopPage from "./v3/pages/only/OnlyDesktopPage";
import ProfilePage from "./v3/pages/profile/ProfilePage";
import ResearchPage from "./v3/pages/local/ResearchPage";
import ResumeWorkbenchPage from "./v3/pages/resumes/ResumeWorkbenchPage";
import ResumesPage from "./v3/pages/resumes/ResumesPage";
import SearchPage from "./v3/pages/search/SearchPage";
import SettingsPage from "./v3/pages/settings/SettingsPage";
import TrashPage from "./v3/pages/trash/TrashPage";
import TrackerPage from "./v3/pages/tracker/TrackerPage";
import V3Shell from "./v3/shell/V3Shell";
import V3Standalone from "./v3/shell/V3Standalone";

const DESKTOP_ONLY_ROUTES = ["apply", "webform", "mail", "assistant", "skills"];

function routeTree() {
  return (
    <>
      <Route
        path="resumes/edit"
        element={
          <V3Standalone>
            <ResumeWorkbenchPage />
          </V3Standalone>
        }
      />
      <Route
        path="resumes/preview"
        element={
          <V3Standalone>
            <ResumeWorkbenchPage />
          </V3Standalone>
        }
      />
      <Route element={<V3Shell />}>
        <Route index element={<HomePage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="jobs" element={<JobsPage />} />
        <Route path="resumes" element={<ResumesPage />} />
        <Route path="resumes/external" element={<ExternalResumePage />} />
        <Route path="favorites" element={<FavoritesPage />} />
        <Route path="trash" element={<TrashPage />} />
        <Route path="tracker" element={<TrackerPage />} />
        <Route path="interview" element={<InterviewPage />} />
        <Route path="ai" element={<AiPage />} />
        <Route path="materials" element={<MaterialsPage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="knowledge" element={<KnowledgePage />} />
        <Route path="research" element={<ResearchPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="claims" element={<ClaimsPage />} />
        <Route path="claims/drill" element={<ClaimsDrillPage />} />
        {DESKTOP_ONLY_ROUTES.map((path) => (
          <Route key={path} path={path} element={<OnlyDesktopPage route={path} />} />
        ))}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </>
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
