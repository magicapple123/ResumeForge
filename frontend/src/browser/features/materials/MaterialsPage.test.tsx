import { App as AntdApp } from "antd";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import { BrowserError } from "../../core/errors";
import type { SqlParam } from "../../core/sqlite";
import type { BrowserPlatform, DbSession } from "../../platform/contracts";
import { BrowserPlatformProvider } from "../../platform/context";
import { downloadBlob } from "../../ui/download";
import { MATERIAL_SOURCES_JSON } from "./naming";
import MaterialsPage from "./MaterialsPage";

vi.mock("../../ui/download", () => ({ downloadBlob: vi.fn() }));

interface Row {
  id: number;
  sha256: string;
  disk_name: string;
  original_name: string;
  mime: string;
  size: number;
  source_type: string;
  source_ref: string;
  sources_json: string;
  created_at: string;
}

const SHA = "a".repeat(64);
const BASE_ROW: Row = {
  id: 1,
  sha256: "0123456789abcdef" + "0".repeat(48),
  disk_name: "0123456789abcdef-作品集.pdf",
  original_name: "作品集.pdf",
  mime: "application/pdf",
  size: 2048,
  source_type: "job_note",
  source_ref: "job:note",
  sources_json: "[]",
  created_at: "2026-12-28 13:42:30",
};

function makePlatform(initialRows: Row[] = [], initialFiles: Record<string, Uint8Array> = {}) {
  let rows = initialRows.map((row) => ({ ...row }));
  const files = new Map<string, Uint8Array>(Object.entries(initialFiles));
  let nextId = Math.max(0, ...rows.map((row) => row.id)) + 1;

  const db = {
    all: vi.fn(async () => rows.map((row) => ({ ...row }))),
    get: vi.fn(async (sql: string, params: SqlParam[] = []) => {
      if (sql.includes("sha256 = ?")) return rows.find((row) => row.sha256 === params[0]);
      if (sql.includes("disk_name = ?")) return rows.find((row) => row.disk_name === params[0]);
      return undefined;
    }),
    mutate: vi.fn(async (work: (tx: DbSession) => Promise<unknown> | unknown) => {
      const tx: DbSession = {
        all: async <T,>() => rows.map((row) => ({ ...row })) as unknown as T[],
        get: async (sql: string, params: SqlParam[] = []) => {
          if (sql.includes("COUNT(*)")) {
            return { count: rows.filter((row) => row.disk_name === params[0]).length } as never;
          }
          if (sql.includes("WHERE id = ?")) {
            return rows.find((row) => row.id === Number(params[0])) as never;
          }
          if (sql.includes("sha256 = ?")) {
            return rows.find((row) => row.sha256 === params[0]) as never;
          }
          return undefined as never;
        },
        run: async (sql: string, params: SqlParam[] = []) => {
          if (sql.startsWith("INSERT INTO user_file")) {
            const id = nextId;
            nextId += 1;
            rows.push({
              id,
              sha256: String(params[0]),
              disk_name: String(params[1]),
              original_name: String(params[2]),
              mime: String(params[3]),
              size: Number(params[4]),
              source_type: String(params[5]),
              source_ref: String(params[6]),
              sources_json: String(params[7]),
              created_at: String(params[8]),
            });
            return { changes: 1, lastInsertRowid: id };
          }
          if (sql.startsWith("DELETE FROM user_file")) {
            const before = rows.length;
            rows = rows.filter((row) => row.id !== Number(params[0]));
            return { changes: before - rows.length, lastInsertRowid: 0 };
          }
          return { changes: 0, lastInsertRowid: 0 };
        },
        exec: async () => undefined,
      };
      return work(tx);
    }),
  };
  const filesPort = {
    sha256: vi.fn(async () => SHA),
    put: vi.fn(async (_datasetId: string, _category: string, name: string, bytes: Uint8Array) => {
      files.set(name, bytes);
      return { name, size: bytes.byteLength, sha256: SHA };
    }),
    read: vi.fn(
      async (_datasetId: string, _category: string, name: string) => files.get(name) ?? null,
    ),
    list: vi.fn(async () =>
      [...files.entries()].map(([name, bytes]) => ({
        category: "user_files",
        name,
        size: bytes.byteLength,
        sha256: SHA,
      })),
    ),
    delete: vi.fn(async (_datasetId: string, _category: string, name: string) => {
      files.delete(name);
    }),
  };
  const platform = {
    datasets: { activeId: () => "ds-1" },
    db,
    files: filesPort,
  } as unknown as BrowserPlatform;
  return { platform, db, filesPort, files, getRows: () => rows };
}

function makeFile(name: string, content: string, type = "text/plain"): File {
  const bytes = new TextEncoder().encode(content);
  const file = new File([bytes], name, { type });
  if (typeof file.arrayBuffer !== "function") {
    Object.defineProperty(file, "arrayBuffer", { value: async () => bytes.buffer });
  }
  return file;
}

function selectFiles(input: HTMLElement, files: File[]) {
  Object.defineProperty(input, "files", { value: files, configurable: true });
  fireEvent.change(input);
}

function renderPage(platform: BrowserPlatform, entry = "/materials") {
  return render(
    <BrowserPlatformProvider platform={platform}>
      <AntdApp>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/materials" element={<MaterialsPage />} />
          </Routes>
        </MemoryRouter>
      </AntdApp>
    </BrowserPlatformProvider>,
  );
}

describe("MaterialsPage", () => {
  it("renders all required metadata and filters rows by file name", async () => {
    const { platform } = makePlatform([BASE_ROW]);
    renderPage(platform);
    const row = await screen.findByTestId("materials-row-1");
    expect(row).toHaveTextContent("作品集.pdf");
    expect(within(row).getByText(/application\/pdf/)).toBeInTheDocument();
    expect(within(row).getByText(/2 KB/)).toBeInTheDocument();
    expect(within(row).getByText("job_note")).toBeInTheDocument();
    expect(within(row).getByText("0123456789ab")).toBeInTheDocument();
    expect(within(row).getByTitle("2026-12-28 13:42:30")).toBeInTheDocument();
    expect(screen.getByTestId("materials-count")).toHaveTextContent("1");

    fireEvent.change(screen.getByTestId("materials-search"), { target: { value: "不存在" } });
    const empty = await screen.findByTestId("materials-empty");
    expect(empty).toHaveTextContent(
      t("browserMaterials.emptyFiltered.description", { term: "不存在" }),
    );
    fireEvent.change(screen.getByTestId("materials-search"), { target: { value: "作品" } });
    expect(await screen.findByTestId("materials-row-1")).toBeInTheDocument();
  });

  it("shows the empty state with the upload control when there are no rows", async () => {
    const { platform } = makePlatform();
    renderPage(platform);
    expect(await screen.findByTestId("materials-empty")).toHaveTextContent(
      t("browserMaterials.empty.description"),
    );
    expect(screen.getByTestId("materials-upload-input")).toBeInTheDocument();
    expect(screen.getByTestId("materials-upload-button")).toBeInTheDocument();
    expect(screen.queryByTestId("materials-error")).not.toBeInTheDocument();
  });

  it("shows an error with retry and recovers after loading again", async () => {
    const { platform, db } = makePlatform([BASE_ROW]);
    db.all.mockRejectedValueOnce(new BrowserError("storage.readFailed"));
    renderPage(platform);
    const error = await screen.findByTestId("materials-error");
    expect(error).toHaveTextContent(t("browserCommon.error.storageReadFailed"));
    fireEvent.click(within(error).getByRole("button"));
    expect(await screen.findByTestId("materials-row-1")).toBeInTheDocument();
    expect(screen.queryByTestId("materials-error")).not.toBeInTheDocument();
  });

  it("reports a visible error when stored bytes are missing on download", async () => {
    const { platform, filesPort } = makePlatform([BASE_ROW]);
    renderPage(platform);
    fireEvent.click(await screen.findByTestId("materials-download-1"));
    const alert = await screen.findByTestId("materials-action-error");
    expect(alert).toHaveTextContent(
      t("browserMaterials.actionError.downloadTitle", { name: "作品集.pdf" }),
    );
    expect(alert).toHaveTextContent(
      t("browserMaterials.error.missingFile", { name: "作品集.pdf" }),
    );
    expect(filesPort.read).toHaveBeenCalledWith("ds-1", "user_files", BASE_ROW.disk_name);
  });

  it("downloads stored bytes as a Blob typed with the stored mime and original name", async () => {
    const bytes = new TextEncoder().encode("hello");
    const { platform } = makePlatform([BASE_ROW], { [BASE_ROW.disk_name]: bytes });
    renderPage(platform);
    fireEvent.click(await screen.findByTestId("materials-download-1"));
    await waitFor(() => {
      expect(downloadBlob).toHaveBeenCalledTimes(1);
    });
    const [blob, filename] = vi.mocked(downloadBlob).mock.calls[0];
    expect(filename).toBe("作品集.pdf");
    expect(blob.type).toBe("application/pdf");
    expect(blob.size).toBe(5);
  });

  it("starts filtered from the q query parameter used by search deep links", async () => {
    const { platform } = makePlatform([BASE_ROW]);
    renderPage(platform, "/materials?q=" + encodeURIComponent("作品"));
    expect(await screen.findByTestId("materials-row-1")).toBeInTheDocument();
    expect(screen.getByTestId("materials-count")).toHaveTextContent(
      t("browserMaterials.countFiltered", { shown: 1, total: 1 }),
    );
  });

  it("uploads a batch, reports a duplicate, and stores desktop-shaped rows", async () => {
    const { platform, db, files, filesPort } = makePlatform();
    renderPage(platform);
    await screen.findByTestId("materials-empty");
    const input = screen.getByTestId("materials-upload-input");
    selectFiles(input, [
      makeFile("新附件.txt", "hello", "text/plain"),
      makeFile("副本.txt", "hello", "text/plain"),
    ]);
    const summary = await screen.findByTestId("materials-upload-summary");
    expect(summary).toHaveTextContent(
      t("browserMaterials.upload.summaryCounts", { uploaded: 1, duplicate: 1, failed: 0 }),
    );
    expect(screen.getByTestId("materials-upload-result-0")).toHaveTextContent(
      t("browserMaterials.upload.resultUploaded", { name: "新附件.txt" }),
    );
    expect(screen.getByTestId("materials-upload-result-1")).toHaveTextContent(
      t("browserMaterials.upload.resultDuplicate", { name: "新附件.txt" }),
    );
    const row = await screen.findByTestId("materials-row-1");
    expect(row).toHaveTextContent("新附件.txt");
    expect(filesPort.put).toHaveBeenCalledTimes(1);
    expect(files.has("aaaaaaaaaaaaaaaa-新附件.txt")).toBe(true);
    expect(db.mutate).toHaveBeenCalledTimes(1);
    const stored = db.mutate.mock.calls[0][0] as unknown;
    expect(stored).toBeTypeOf("function");
    expect(await screen.findByTestId("materials-count")).toHaveTextContent("1");
    const inserted = await db.all();
    expect(inserted).toHaveLength(1);
    const raw = inserted[0] as unknown as Row;
    expect(raw).toMatchObject({
      sha256: SHA,
      disk_name: "aaaaaaaaaaaaaaaa-新附件.txt",
      original_name: "新附件.txt",
      mime: "text/plain",
      size: 5,
      source_type: "material",
      source_ref: "material:attachment",
      sources_json: MATERIAL_SOURCES_JSON,
    });
    expect(raw.created_at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  it("rejects an oversized file in the per-file batch summary without writing", async () => {
    const { platform, filesPort } = makePlatform();
    renderPage(platform);
    await screen.findByTestId("materials-empty");
    const big = makeFile("大文件.bin", "x", "application/octet-stream");
    Object.defineProperty(big, "size", { value: 25 * 1024 * 1024 + 1 });
    selectFiles(screen.getByTestId("materials-upload-input"), [big]);
    const summary = await screen.findByTestId("materials-upload-summary");
    expect(summary).toHaveTextContent(
      t("browserMaterials.upload.summaryCounts", { uploaded: 0, duplicate: 0, failed: 1 }),
    );
    expect(screen.getByTestId("materials-upload-result-0")).toHaveTextContent(
      t("browserMaterials.upload.resultFailed", {
        name: "大文件.bin",
        reason: t("browserMaterials.error.uploadTooLarge", { name: "大文件.bin" }),
      }),
    );
    expect(filesPort.put).not.toHaveBeenCalled();
  });

  it("confirms a shared-asset delete with scope copy and keeps bytes while another row uses them", async () => {
    const shared: Row = {
      ...BASE_ROW,
      id: 2,
      original_name: "作品集-副本.pdf",
      created_at: "2026-12-28 13:43:30",
    };
    const { platform, filesPort, files, getRows } = makePlatform([BASE_ROW, shared], {
      [BASE_ROW.disk_name]: new Uint8Array([1, 2, 3]),
    });
    renderPage(platform);
    fireEvent.click(await screen.findByTestId("materials-delete-1"));
    const dialog = await screen.findByTestId("materials-delete-dialog");
    expect(dialog).toHaveTextContent(t("browserMaterials.delete.scope"));
    expect(dialog).toHaveTextContent(t("browserMaterials.delete.shared", { count: 1 }));
    expect(dialog).toHaveTextContent(t("browserMaterials.delete.desktopWarning"));
    const confirm = screen.getByTestId("materials-delete-confirm");
    expect(confirm).toHaveTextContent(t("browserMaterials.delete.confirmShared"));
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(screen.queryByTestId("materials-row-1")).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("materials-row-2")).toBeInTheDocument();
    expect(getRows().map((row) => row.id)).toEqual([2]);
    expect(filesPort.delete).not.toHaveBeenCalled();
    expect(files.has(BASE_ROW.disk_name)).toBe(true);
  });

  it("deletes the record first, then flags failed byte cleanup and marks the orphan for retry", async () => {
    const { platform, filesPort, files, getRows } = makePlatform([BASE_ROW], {
      [BASE_ROW.disk_name]: new Uint8Array([1, 2, 3]),
    });
    filesPort.delete.mockRejectedValueOnce(new Error("disk busy"));
    renderPage(platform);
    fireEvent.click(await screen.findByTestId("materials-delete-1"));
    const dialog = await screen.findByTestId("materials-delete-dialog");
    expect(dialog).toHaveTextContent(t("browserMaterials.delete.scope"));
    expect(dialog).not.toHaveTextContent(t("browserMaterials.delete.shared", { count: 1 }));
    expect(screen.getByTestId("materials-delete-confirm")).toHaveTextContent(
      t("browserMaterials.delete.confirm"),
    );
    fireEvent.click(screen.getByTestId("materials-delete-confirm"));
    const alert = await screen.findByTestId("materials-action-error");
    expect(alert).toHaveTextContent(
      t("browserMaterials.actionError.bytesTitle", { name: "作品集.pdf" }),
    );
    expect(alert).toHaveTextContent(
      t("browserMaterials.actionError.bytesBody", { name: "作品集.pdf" }),
    );
    expect(getRows()).toHaveLength(0);
    expect(filesPort.delete).toHaveBeenCalledWith("ds-1", "user_files", BASE_ROW.disk_name);
    const orphan = await screen.findByTestId("materials-orphan-0");
    expect(orphan).toHaveTextContent(BASE_ROW.disk_name);
    expect(files.has(BASE_ROW.disk_name)).toBe(true);

    fireEvent.click(screen.getByTestId("materials-orphan-clean-0"));
    await waitFor(() => {
      expect(screen.queryByTestId("materials-orphan-0")).not.toBeInTheDocument();
    });
    expect(files.has(BASE_ROW.disk_name)).toBe(false);
    expect(filesPort.delete).toHaveBeenCalledTimes(2);
    expect(await screen.findByTestId("materials-empty")).toBeInTheDocument();
  });
});
