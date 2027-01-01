// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 资料箱 (S36/S63): real attachment rows — bytes, name, type and size are stored by the repository. */
import {
  DownloadOutlined,
  FileExcelOutlined,
  FileImageOutlined,
  FilePdfOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  RightOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { App, Button, Drawer, Upload } from "antd";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { MaterialFileError, materialErrorText } from "../../../features/materials/errors";
import { formatFileSize } from "../../../features/materials/format";
import { checkUploadSize } from "../../../features/materials/naming";
import {
  deleteMaterialRecord,
  loadMaterials,
  readMaterialBytes,
  removeMaterialAsset,
  uploadMaterialFile,
  type MaterialLoadResult,
  type MaterialRecord,
} from "../../../features/materials/repository";
import { useBrowserPlatform } from "../../../platform/context";
import { downloadBlob } from "../../../ui/download";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import { shortTime, useAsyncData } from "../../ui/data";
import { Blank, Heading, Panel, Pick, Query } from "../../ui/primitives";

const ALL_FILES = V3.s_5bb6c29d;

type FileKind = string;

const KIND_ORDER: readonly FileKind[] = [V3.s_pdf, V3.s_be8da62e, V3.s_1a26edf9];
const IMAGE_NAME = /\.(png|jpe?g|webp|gif|bmp|svg|heic)$/i;
const SHEET_NAME = /\.(xlsx?|csv)$/i;

function fileKind(record: MaterialRecord): FileKind {
  if (record.mime === "application/pdf" || /\.pdf$/i.test(record.originalName)) return V3.s_pdf;
  if (record.mime.startsWith("image/") || IMAGE_NAME.test(record.originalName))
    return V3.s_be8da62e;
  return V3.s_1a26edf9;
}

function kindTone(kind: FileKind): string {
  if (kind === V3.s_pdf) return "red";
  return kind === V3.s_be8da62e ? "blue" : "green";
}

function kindIcon(record: MaterialRecord) {
  const kind = fileKind(record);
  if (kind === V3.s_pdf) return <FilePdfOutlined />;
  if (kind === V3.s_be8da62e) return <FileImageOutlined />;
  return SHEET_NAME.test(record.originalName) ? <FileExcelOutlined /> : <FileTextOutlined />;
}

/** "添加于 12-28": the list only shows the month and day the row was stored. */
function addedOn(value: string): string {
  return shortTime(value).split(" ")[0] || "—";
}

export default function MaterialsPage() {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { refresh, message, small } = useV3();
  const { modal } = App.useApp();
  const [v, setV] = useState("");
  const [type, pickType] = useState(ALL_FILES);
  const [active, setActive] = useState<MaterialRecord | null>(null);
  const [lastActive, setLastActive] = useState<MaterialRecord | null>(null);
  const [downloading, setDownloading] = useState(false);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (active) setLastActive(active);
  }, [active]);
  // Keep the opened row on screen while the drawer slides out.
  const shown = active ?? lastActive;

  const datasetId = platform.datasets.activeId();
  const state = useAsyncData<MaterialLoadResult>(
    () => loadMaterials(platform, platform.datasets.activeId()),
    [platform, datasetId],
  );

  const records = state.data?.records ?? [];
  const kindList: string[] = [
    ALL_FILES,
    ...KIND_ORDER.filter((kind) => records.some((record) => fileKind(record) === kind)),
  ];
  // A kind filter whose last record was deleted falls back to "all files".
  const activeType = kindList.includes(type) ? type : ALL_FILES;
  const keyword = v.trim().toLowerCase();
  const list = records
    .filter((record) => !keyword || record.originalName.toLowerCase().includes(keyword))
    .filter((record) => activeType === ALL_FILES || fileKind(record) === activeType);

  /** Files are stored one after another so two uploads never race on the same row. */
  const queueUpload = (file: File) => {
    queueRef.current = queueRef.current.then(async () => {
      const fallback = file.name || V3.s_460d54d3;
      try {
        const problem = checkUploadSize(file.size);
        if (problem) throw new MaterialFileError(problem, fallback);
        const bytes = new Uint8Array(await file.arrayBuffer());
        const outcome = await uploadMaterialFile(platform, {
          name: file.name,
          mime: file.type || "",
          bytes,
        });
        const name = outcome.record.originalName || fallback;
        if (outcome.status === "duplicate") {
          message.info(V3.t_7a9121bd(name));
        } else {
          message.success(V3.t_b7f0bcd7(name));
          refresh();
        }
      } catch (error) {
        message.error(materialErrorText(t, error));
      }
    });
  };

  const download = async (record: MaterialRecord) => {
    if (downloading) return;
    setDownloading(true);
    try {
      const bytes = await readMaterialBytes(platform, datasetId, record.diskName);
      if (!bytes) throw new MaterialFileError("missing", record.originalName || record.diskName);
      const blob = new Blob([new Uint8Array(bytes)], {
        type: record.mime || "application/octet-stream",
      });
      downloadBlob(blob, record.originalName || record.diskName);
    } catch (error) {
      message.error(materialErrorText(t, error));
    } finally {
      setDownloading(false);
    }
  };

  const remove = (record: MaterialRecord) => {
    modal.confirm({
      title: V3.s_a6ee2e63,
      content: V3.t_adcbfc5f(record.originalName),
      okText: V3.s_3755f56f,
      okButtonProps: { danger: true },
      cancelText: V3.s_4d0b4688,
      onOk: async () => {
        try {
          const outcome = await deleteMaterialRecord(platform, record.id);
          if (!outcome.removed) {
            message.info(V3.s_951df2db);
          } else if (outcome.referencesRemaining > 0) {
            message.success(V3.s_84394611);
          } else {
            try {
              await removeMaterialAsset(platform, datasetId, outcome.diskName);
              message.success(V3.s_67f35d50);
            } catch {
              message.warning(V3.s_e2318c13);
            }
          }
          setActive(null);
          refresh();
        } catch (error) {
          message.error(errorText(t, error));
          throw error;
        }
      },
    });
  };

  const loading = state.loading && !state.data;

  return (
    <>
      <Heading
        title={V3.s_dbf558f7}
        extra={
          <Upload
            multiple
            showUploadList={false}
            beforeUpload={(file) => {
              queueUpload(file);
              return false;
            }}
          >
            <Button type="primary" icon={<UploadOutlined />}>
              {V3.s_a2607113}
            </Button>
          </Upload>
        }
      />
      <div className="row">
        <Query hint={V3.s_594412ff} v={v} set={setV} />
        <Pick label={V3.s_a5998b46} list={kindList} value={activeType} onChange={pickType} />
      </div>

      {loading ? (
        <div className="v3-loading">{V3.s_300ee3de}</div>
      ) : state.error && !state.data ? (
        <Panel>
          <div className="v3-loading" role="alert">
            {V3.s_aee98285}
          </div>
        </Panel>
      ) : (
        <Panel title={V3.t_cced69c8(list.length)} icon={<FolderOpenOutlined />}>
          <div className="lines">
            {list.length === 0 ? (
              <Blank title={records.length === 0 ? V3.s_0b6cee5d : V3.s_218399ca} />
            ) : (
              list.map((record) => (
                <a
                  key={record.id}
                  className="line"
                  href="#/materials"
                  onClick={(event) => {
                    event.preventDefault();
                    setActive(record);
                  }}
                >
                  <span className={`symbol ${kindTone(fileKind(record))}`}>{kindIcon(record)}</span>
                  <div className="grow">
                    <b>{record.originalName}</b>
                    <small>
                      {formatFileSize(record.size)} {V3.s_b1f3e4ba}
                      {addedOn(record.createdAt)}
                    </small>
                  </div>
                  <RightOutlined />
                </a>
              ))
            )}
          </div>
        </Panel>
      )}

      <Drawer
        open={active !== null}
        title={V3.s_9944bdd5}
        onClose={() => setActive(null)}
        size={small ? "100%" : 490}
        destroyOnHidden
        footer={
          shown ? (
            <div className="row end">
              <Button danger onClick={() => remove(shown)}>
                {V3.s_b0228f55}
              </Button>
              <Button
                type="primary"
                icon={<DownloadOutlined />}
                loading={downloading || undefined}
                onClick={() => void download(shown)}
              >
                {V3.s_3f10b573}
              </Button>
            </div>
          ) : null
        }
      >
        {shown ? (
          <div className="stack">
            <h2>{shown.originalName}</h2>
            <p>
              {fileKind(shown)} · {formatFileSize(shown.size)} {V3.s_fddcf017}{" "}
              {addedOn(shown.createdAt)}
            </p>
            <p>{V3.s_f9a51dbd}</p>
          </div>
        ) : null}
      </Drawer>
    </>
  );
}
