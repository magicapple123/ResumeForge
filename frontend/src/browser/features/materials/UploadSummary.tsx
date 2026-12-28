// SPDX-License-Identifier: Apache-2.0
/** Batch upload summary: counts and one explicit line per selected file. */
import { Alert } from "antd";
import { uploadResultText, type Translate, type UploadResultLine } from "./display";

export default function UploadSummary({ lines, t }: { lines: UploadResultLine[]; t: Translate }) {
  const uploaded = lines.filter((line) => line.status === "uploaded").length;
  const duplicate = lines.filter((line) => line.status === "duplicate").length;
  const failed = lines.filter((line) => line.status === "failed").length;
  return (
    <div data-testid="materials-upload-summary" role="status">
      <Alert
        type={failed > 0 ? "warning" : "success"}
        showIcon
        title={t("browserMaterials.upload.summaryTitle")}
        description={
          <div>
            <div>{t("browserMaterials.upload.summaryCounts", { uploaded, duplicate, failed })}</div>
            <ul className="browser-materials-result-list">
              {lines.map((line, index) => (
                <li key={line.key} data-testid={`materials-upload-result-${index}`}>
                  {uploadResultText(t, line)}
                </li>
              ))}
            </ul>
          </div>
        }
      />
    </div>
  );
}
