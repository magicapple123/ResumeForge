// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Favorites page (S35): the jobs view restricted to starred jobs, plus resume shortcuts. */
import { useV3 } from "../../ui/context";
import { Heading, LinkBtn } from "../../ui/primitives";
import JobsView from "./JobsView";

export default function FavoritesView() {
  const { go } = useV3();
  return (
    <>
      <Heading
        title={V3.s_e6f497d8}
        extra={
          <div className="row">
            <LinkBtn onClick={() => go(V3.s_214df520)}>{V3.s_7415e567}</LinkBtn>
            <LinkBtn onClick={() => go("/jobs")}>{V3.s_b90b19a8}</LinkBtn>
          </div>
        }
      />
      <JobsView variant="favorites" />
    </>
  );
}
