// SPDX-License-Identifier: Apache-2.0
/** Browser-edition namespaces; individual files live under ./browser/. */
import common from "./browser/zh-CN.common";
import home from "./browser/zh-CN.home";
import data from "./browser/zh-CN.data";
import profile from "./browser/zh-CN.profile";
import jobs from "./browser/zh-CN.jobs";
import resumes from "./browser/zh-CN.resumes";
import tracker from "./browser/zh-CN.tracker";
import interview from "./browser/zh-CN.interview";
import ai from "./browser/zh-CN.ai";
import materials from "./browser/zh-CN.materials";
import search from "./browser/zh-CN.search";
import pwa from "./browser/zh-CN.pwa";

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
