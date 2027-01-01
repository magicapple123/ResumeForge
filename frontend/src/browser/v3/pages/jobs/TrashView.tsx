// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Trash page (S37): soft-deleted jobs can be restored, with a shortcut to deleted resumes. */
import { useV3 } from "../../ui/context";
import { Heading, LinkBtn } from "../../ui/primitives";
import JobsView from "./JobsView";

export default function TrashView() {
  const { go } = useV3();
  return (
    <>
      <Heading
        title={V3.s_64ea8751}
        extra={
          <div className="row">
            <LinkBtn onClick={() => go(V3.s_28a59c76)}>{V3.s_f4c96e48}</LinkBtn>
            <LinkBtn onClick={() => go("/jobs")}>{V3.s_b90b19a8}</LinkBtn>
          </div>
        }
      />
      <JobsView variant="trash" />
    </>
  );
}
