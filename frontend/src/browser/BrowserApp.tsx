// SPDX-License-Identifier: Apache-2.0
import { useState } from "react";
import {
  createBrowserRouter,
  createRoutesFromElements,
  Navigate,
  Route,
  RouterProvider,
} from "react-router-dom";
import AiPage from "./features/ai/AiPage";
import SettingsPage from "./features/data/SettingsPage";
import HomePage from "./features/home/HomePage";
import InterviewPage from "./features/interview/InterviewPage";
import JobsPage from "./features/jobs/JobsPage";
import MaterialsPage from "./features/materials/MaterialsPage";
import ProfilePage from "./features/profile/ProfilePage";
import ResumesPage from "./features/resumes/ResumesPage";
import SearchPage from "./features/search/SearchPage";
import TrackerPage from "./features/tracker/TrackerPage";
import BrowserShell from "./ui/BrowserShell";
import UnavailablePage from "./ui/UnavailablePage";

const TRIMMED_ROUTES = [
  "apply",
  "webform",
  "mail",
  "analytics",
  "research",
  "assistant",
  "knowledge",
  "skills",
  "claims",
  "claims/drill",
  "resumes/external",
];

function routeTree() {
  return (
    <Route element={<BrowserShell />}>
      <Route index element={<HomePage />} />
      <Route path="profile" element={<ProfilePage />} />
      <Route path="jobs" element={<JobsPage />} />
      <Route path="resumes" element={<ResumesPage />} />
      <Route path="tracker" element={<TrackerPage />} />
      <Route path="interview" element={<InterviewPage />} />
      <Route path="ai" element={<AiPage />} />
      <Route path="materials" element={<MaterialsPage />} />
      <Route path="search" element={<SearchPage />} />
      <Route path="settings" element={<SettingsPage />} />
      <Route path="favorites" element={<Navigate to="/jobs?favorite=1" replace />} />
      <Route path="trash" element={<Navigate to="/jobs?view=trash" replace />} />
      {TRIMMED_ROUTES.map((path) => (
        <Route key={path} path={path} element={<UnavailablePage />} />
      ))}
      <Route path="*" element={<Navigate to="/" replace />} />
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
