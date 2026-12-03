// SPDX-License-Identifier: Apache-2.0
/**
 * The two display blocks inside the job form: the note block (`JobNoteField`,
 * text and images in one place) and recognition (`RecognitionSourceSection`) -
 * labels, placeholders, hints and accessible names.
 */
const jobsForm = {
  "jobsForm.noteImages.add": "Add image",
  "jobsForm.noteImages.imageAlt": "Note image {index}",
  "jobsForm.noteImages.remove": "Remove note image {index}",
  "jobsForm.note.hint":
    "Type a note, or pick/press Ctrl+V to paste a screenshot - up to {count} images, 2 MB each",
  "jobsForm.note.reading": "Reading {count} images",
  "jobsForm.recognition.label": "Full job posting",
  "jobsForm.recognition.placeholder":
    "Paste the full posting - job title, location, description, requirements - or press Ctrl+V to paste a screenshot (you can also upload a pdf/docx posting)",
  "jobsForm.recognition.submit": "Recognize and fill",
  "jobsForm.recognition.warningSeparator": "; ",
} as const;

export default jobsForm;
