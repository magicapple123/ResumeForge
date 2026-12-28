// SPDX-License-Identifier: Apache-2.0
import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { t } from "../../../i18n";
import { MAX_PROFILE_PHOTO_BYTES } from "./photo";
import ProfilePhotoField from "./ProfilePhotoField";

function Harness({ initial = "" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <div>
      <ProfilePhotoField
        inputId="profile-photo-dom"
        fieldLabel="Photo"
        value={value}
        onChange={setValue}
      />
      <output data-testid="photo-value">{value}</output>
    </div>
  );
}

describe("ProfilePhotoField", () => {
  it("renders a file input with the required accept list and no text field for the data URL", () => {
    const { container } = render(<Harness />);
    const input = screen.getByTestId("profile-photo-input");
    expect(input).toHaveAttribute("type", "file");
    expect(input).toHaveAttribute("accept", "image/png,image/jpeg,image/webp");
    expect(screen.getByTestId("profile-photo-choose")).toHaveTextContent(
      t("browserProfile.photo.choose"),
    );
    expect(screen.getByText(t("browserProfile.photo.hint", { size: "2MB" }))).toBeInTheDocument();
    expect(container.querySelector('input[type="text"], textarea')).toBeNull();
    expect(screen.queryByTestId("profile-photo-preview")).not.toBeInTheDocument();
  });

  it("reads a valid photo into a local data-URL preview and removes it", async () => {
    render(<Harness />);
    const file = new File(["png-bytes"], "avatar.png", { type: "image/png" });
    fireEvent.change(screen.getByTestId("profile-photo-input"), { target: { files: [file] } });
    const preview = await screen.findByTestId("profile-photo-preview");
    expect(preview.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
    expect(screen.getByTestId("photo-value").textContent).toMatch(/^data:image\/png;base64,/);
    expect(screen.getByTestId("profile-photo-choose")).toHaveTextContent(
      t("browserProfile.photo.replace"),
    );
    expect(screen.getByTestId("profile-photo-remove")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("profile-photo-remove"));
    await waitFor(() =>
      expect(screen.queryByTestId("profile-photo-preview")).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId("photo-value").textContent).toBe("");
    expect(screen.getByTestId("profile-photo-choose")).toHaveTextContent(
      t("browserProfile.photo.choose"),
    );
  });

  it("rejects unsupported types, empty files and files over 2MB without touching the current photo", async () => {
    const existing = "data:image/png;base64,iVBORw0KGgo=";
    render(<Harness initial={existing} />);
    const input = screen.getByTestId("profile-photo-input");

    fireEvent.change(input, {
      target: { files: [new File(["gif"], "a.gif", { type: "image/gif" })] },
    });
    expect(await screen.findByTestId("profile-photo-error")).toHaveTextContent(
      t("browserProfile.photo.errorType"),
    );
    expect(screen.getByTestId("photo-value").textContent).toBe(existing);
    expect(screen.getByTestId("profile-photo-preview")).toBeInTheDocument();

    fireEvent.change(input, {
      target: { files: [new File([], "empty.png", { type: "image/png" })] },
    });
    await waitFor(() =>
      expect(screen.getByTestId("profile-photo-error")).toHaveTextContent(
        t("browserProfile.photo.errorEmpty"),
      ),
    );

    const oversized = new Uint8Array(MAX_PROFILE_PHOTO_BYTES + 1);
    fireEvent.change(input, {
      target: { files: [new File([oversized], "big.png", { type: "image/png" })] },
    });
    await waitFor(() =>
      expect(screen.getByTestId("profile-photo-error")).toHaveTextContent(
        t("browserProfile.photo.errorSize", { size: "2MB" }),
      ),
    );
    expect(screen.getByTestId("photo-value").textContent).toBe(existing);
  });

  it("shows desktop photo references as non-previewable and lets a new upload replace them", async () => {
    render(<Harness initial="profile_photo:12" />);
    expect(screen.queryByTestId("profile-photo-preview")).not.toBeInTheDocument();
    expect(screen.getByTestId("profile-photo-reference")).toHaveTextContent(
      t("browserProfile.photo.referenceOnly"),
    );
    expect(screen.getByTestId("profile-photo-choose")).toHaveTextContent(
      t("browserProfile.photo.replace"),
    );

    fireEvent.change(screen.getByTestId("profile-photo-input"), {
      target: { files: [new File(["jpeg-bytes"], "new.jpg", { type: "image/jpeg" })] },
    });
    const preview = await screen.findByTestId("profile-photo-preview");
    expect(preview.getAttribute("src")).toMatch(/^data:image\/jpeg;base64,/);
    await waitFor(() =>
      expect(screen.queryByTestId("profile-photo-reference")).not.toBeInTheDocument(),
    );
  });
});
