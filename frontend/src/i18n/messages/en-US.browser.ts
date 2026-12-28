// SPDX-License-Identifier: Apache-2.0
/** Browser-edition namespaces; individual files live under ./browser/. */
import common from "./browser/en-US.common";
import home from "./browser/en-US.home";
import data from "./browser/en-US.data";
import profile from "./browser/en-US.profile";
import jobs from "./browser/en-US.jobs";
import resumes from "./browser/en-US.resumes";
import tracker from "./browser/en-US.tracker";
import interview from "./browser/en-US.interview";
import ai from "./browser/en-US.ai";
import materials from "./browser/en-US.materials";
import search from "./browser/en-US.search";
import pwa from "./browser/en-US.pwa";

const browserMessages = {
  ...common,
  ...home,
  ...data,
  ...profile,
  ...jobs,
  ...resumes,
  ...tracker,
  ...interview,
  ...ai,
  ...materials,
  ...search,
  ...pwa,
} as const;

export default browserMessages;
