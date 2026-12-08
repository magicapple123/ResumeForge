// SPDX-License-Identifier: Apache-2.0
/**
 * App-wide file drop (`features/shell/GlobalFileDrop.tsx`): the drop overlay, the
 * `.zip` backup import confirmation, `.json` resume creation, the `.csv`
 * hand-off to the Jobs page, and the prompts for several files or unsupported types.
 *
 * Cancel reuses `common.action.cancel`.
 */
const globalFileDrop = {
  "globalFileDrop.dragOverlay.title": "Drop to import",
  "globalFileDrop.dragOverlay.hint":
    "Supports resume formats (.pdf / .docx / images, several at once), plus .zip dataset backups, .csv job tables and .json resume content",

  "globalFileDrop.zipImport.title": "Import this backup as a new dataset?",
  "globalFileDrop.zipImport.content":
    "{name} will be added as a new dataset. The data you are using now stays untouched, and you can switch to it at any time.",
  "globalFileDrop.zipImport.confirm": "Import",
  "globalFileDrop.zipImport.success": "Imported dataset “{name}”",

  "globalFileDrop.jsonImport.title": "Create a resume from this JSON?",
  "globalFileDrop.jsonImport.content":
    "{name} will be saved as a new manual resume, with its body filled in from the file.",
  "globalFileDrop.jsonImport.confirm": "Create resume",
  "globalFileDrop.jsonImport.parseError":
    "This JSON could not be parsed; check that the file is not damaged",
  "globalFileDrop.jsonImport.shapeError":
    "The JSON must be a single resume object with fields such as name and experience",
  "globalFileDrop.jsonImport.success": "Created resume “{name}”",

  "globalFileDrop.csvImport.title": "Import CSV from the Jobs page",
  "globalFileDrop.csvImport.content":
    "Import CSV on the Jobs page accepts several files at once, lets you paste table content directly, and previews each row before importing.",
  "globalFileDrop.csvImport.confirm": "Go to Jobs",

  "globalFileDrop.fileInfo.multiple":
    "Drop one file at a time. To select several job CSVs, use Import CSV on the Jobs page",
  "globalFileDrop.fileInfo.unsupported": "Unsupported file type “{extension}”. You can drop {formats}",
  "globalFileDrop.fileInfo.formats":
    "resume formats (.pdf / .docx / images) and dataset backups (.zip / .csv / .json)",
  "globalFileDrop.fileInfo.mixed":
    "This drop mixes dataset backups with resumes. Please drop one kind at a time",
  "globalFileDrop.fileInfo.tooMany": "You can drop up to {max} files at once. Please split the batch",

  "globalFileDrop.external.batchDone": "Uploaded {count} external resumes",
  "globalFileDrop.external.batchPartial": "Uploaded {count} external resumes; failed: {names}",
  "globalFileDrop.external.nameSeparator": ", ",
  "globalFileDrop.external.imageBatchNote":
    "{count} of them are images saved as external resumes without text; open them to view the original",
  "globalFileDrop.external.imageTitle": "How should this image be used?",
  "globalFileDrop.external.imageContent":
    "“{name}” can be saved as an external resume (images have no text layer, so only the original can be previewed). To use it as a resume photo, open a resume and upload it under Layout → Photo in the workbench.",
  "globalFileDrop.external.imageAsResume": "Save as external resume",
  "globalFileDrop.external.imageAsPhoto": "Use as resume photo",

  "globalFileDrop.resume.defaultTitle": "Imported resume",
} as const;

export default globalFileDrop;
