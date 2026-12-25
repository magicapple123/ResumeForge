// SPDX-License-Identifier: Apache-2.0
/** Shared ASCII fixtures for SourceChainPanelV2 tests. */
export const LINK = {
  link_id: 1,
  source_id: 5,
  object_id: null,
  point_id: null,
  path: "education.ob_edu000001.it_item00001",
  field: "achievements",
  source_fingerprint: "fp",
  status: "linked" as const,
};
export const SOURCE_TEXT = String.fromCharCode(26469, 28304, 37324, 30340, 26032, 20869, 23481);
export const DATA = {
  resume_id: 7,
  revision: 3,
  sources: [
    {
      id: 5,
      kind: "claim",
      external_ref: null,
      title: "Interview source sample",
      current_fingerprint: "abcdef0123456789",
      latest_revision_no: 1,
      revisions: [
        { revision_no: 1, fingerprint: "fp", summary: "Revision summary", captured_at: null },
      ],
      blocks: [LINK],
    },
  ],
  objects: [
    {
      path: LINK.path,
      field: "achievements",
      object_id: null,
      point_id: null,
      label: "Campus experience",
      link: LINK,
    },
  ],
  unresolved_links: [],
  coverage: { total: 2, linked: 1, unlinked: 1 },
};
export const STALE = {
  ...DATA,
  sources: [{ ...DATA.sources[0], blocks: [{ ...LINK, status: "stale" as const }] }],
  objects: [{ ...DATA.objects[0], link: { ...LINK, status: "stale" as const } }],
};
export const UNRESOLVED = {
  link_id: 77,
  source_id: 5,
  source_title: "Interview source sample",
  source_kind: "claim",
  object_id: null,
  point_id: null,
  path: "experience.9.description.0",
  field: "experience",
  reason: "target_missing",
};
