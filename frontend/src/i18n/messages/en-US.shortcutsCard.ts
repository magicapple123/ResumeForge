// SPDX-License-Identifier: Apache-2.0
/**
 * Home page · quick links card and its "Customize quick links" dialog: card title,
 * edit entry, selection hint and the dialog footer actions.
 *
 * Link names (Job board, Resume center, …) come from `MENU_ITEMS` in
 * `features/shell/navigationConfig.ts` and belong to the navigation namespace,
 * so they are not duplicated here. The Save button reuses `common.action.save`.
 */
const shortcutsCard = {
  "shortcutsCard.card.title": "Quick links",
  "shortcutsCard.action.edit": "Edit",
  "shortcutsCard.action.editAria": "Edit quick links",

  "shortcutsCard.modal.title": "Customize quick links",
  "shortcutsCard.modal.hint":
    "Choose the built-in links to show on the home page (keep at least one), or add your own website links.",

  "shortcutsCard.action.restoreDefault": "Restore defaults",

  "shortcutsCard.custom.section": "Website links",
  "shortcutsCard.custom.add": "Add website link",
  "shortcutsCard.custom.labelPlaceholder": "Name",
  "shortcutsCard.custom.urlPlaceholder": "URL, e.g. https://…",
  "shortcutsCard.custom.deleteAria": "Delete this link",
  "shortcutsCard.custom.errorLabel": "Name is required and up to 20 characters",
  "shortcutsCard.custom.errorUrl": "URL must start with http:// or https://",
  "shortcutsCard.custom.errorDupUrl": "This URL has already been added",
  "shortcutsCard.custom.limit": "Up to 12 links",
} as const;

export default shortcutsCard;
