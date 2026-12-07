// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import MailRecognitionConfirmModal from "./MailRecognitionConfirmModal";
import { makeDetail } from "../../test/mailFixtures";

function renderModal(detail = makeDetail()) {
  const onSubmit = vi.fn();
  render(
    <AntdApp>
      <MailRecognitionConfirmModal
        detail={detail}
        submitting={false}
        error=""
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />
    </AntdApp>,
  );
  return { onSubmit };
}

describe("MailRecognitionConfirmModal", () => {
  it("can create a progress record from the mail when no track is linked yet", () => {
    const base = makeDetail();
    const withoutTrack = makeDetail({
      context: { ...base.context, track: null },
    });
    const { onSubmit } = renderModal(withoutTrack);
    const applyCheckbox = screen.getAllByRole("checkbox")[0];
    expect(applyCheckbox).not.toBeDisabled();
    fireEvent.click(applyCheckbox);
    fireEvent.click(
      screen.getByRole("button", { name: t("mail.recognition.submit", { count: 1 }) }),
    );
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ apply_track: true, track_id: null, job_id: 7 }),
    );
  });

  it("requires a reminder time before writing a reminder", () => {
    const { onSubmit } = renderModal();
    fireEvent.click(screen.getAllByRole("checkbox")[1]);
    fireEvent.click(
      screen.getByRole("button", { name: t("mail.recognition.submit", { count: 1 }) }),
    );
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(t("mail.recognition.reminderTimeRequired"))).toBeInTheDocument();
  });

  it("starts with every checkbox unchecked (nothing is written by default)", () => {
    renderModal();
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes).toHaveLength(2);
    for (const checkbox of checkboxes) expect(checkbox).not.toBeChecked();
  });

  it("records confirmation only when nothing is ticked", () => {
    const { onSubmit } = renderModal();
    expect(
      screen.getByRole("button", { name: t("mail.recognition.submitConfirmOnly") }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t("mail.recognition.submitConfirmOnly") }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        apply_track: false,
        create_reminder: false,
        reminder: null,
      }),
    );
  });

  it("writes only the ticked target when progress is selected", () => {
    const { onSubmit } = renderModal();
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    const submit = screen.getByRole("button", {
      name: t("mail.recognition.submit", { count: 1 }),
    });
    fireEvent.click(submit);
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ apply_track: true, create_reminder: false }),
    );
  });
});
