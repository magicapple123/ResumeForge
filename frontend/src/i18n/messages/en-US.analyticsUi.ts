// SPDX-License-Identifier: Apache-2.0
/**
 * Shared copy for the retired legacy analytics charts: data-gap notice and the funnel chart's
 * accessible name. The legacy charts were retired with the V5 analytics page, so these keys no
 * longer have a rendering consumer; they stay in the message pack for whole-pack checks and
 * baseline maintenance.
 *
 * The "N records in total" clause is conditional (rendered only when the caller passes
 * `available`), so it is a separate key; the two parts are concatenated with no extra separator,
 * which is why this one starts with a space.
 */
const analyticsUi = {
  /** First line of the data-gap notice: `{missing}` is the gap count, `{label}` is the already-translated noun phrase. */
  "analyticsUi.dataGap.notice": "Excluded from the chart: {missing} {label}",
  /** Parenthetical total: `{total}` counts both included and excluded records. */
  "analyticsUi.dataGap.total": " ({total} records in total)",

  /** Accessible name of the funnel chart (the legacy funnel chart is retired; key retained). */
  "analyticsUi.funnel.aria": "Application funnel",
} as const;

export default analyticsUi;
