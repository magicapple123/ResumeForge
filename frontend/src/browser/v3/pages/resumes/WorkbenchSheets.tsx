// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Workbench sheet modal (check, fill from profile, add section, export, discard). */
import { CheckCircleOutlined, ExclamationCircleOutlined } from "@ant-design/icons";
import { Alert, Button, Checkbox, Input, Modal } from "antd";
import type { ReactNode } from "react";
import { Blank, LinkBtn } from "../../ui/primitives";
import type { WorkbenchApi } from "./workbenchApi";
import { SECTION_PRESETS } from "./workbenchTypes";
import type { CheckItem } from "./workbenchChecks";

export interface SheetProps {
  sheet: string;
  api: WorkbenchApi;
  checks: CheckItem[];
  fillIds: string[];
  setFillIds: (ids: string[]) => void;
  custom: string;
  setCustom: (value: string) => void;
  fillSourceEmpty: boolean;
  fillSourceHead: string;
  fillSourceItems: { id: string; title: string; preview: string }[];
  onClose: () => void;
  onDiscard: () => void;
  onCancelEdits: () => void;
  onSaveExit: () => void;
  onAddCustom: () => void;
  onApplyFill: () => void;
  onExport: (key: "print" | "pdf") => void;
}

export default function WorkbenchSheets(props: SheetProps) {
  const { sheet, api, checks } = props;
  if (!sheet) return null;
  const discard = sheet === V3.s_00d597c1 || sheet === V3.s_11eecf50;
  const caption = sheet === V3.s_00d597c1 ? V3.s_0434ad77 : sheet;
  const allOk = checks.every((c) => c.ok);
  const failed = checks.filter((c) => !c.ok);

  let footer: ReactNode = null;
  if (discard) {
    footer = (
      <>
        <Button danger onClick={sheet === V3.s_00d597c1 ? props.onDiscard : props.onCancelEdits}>
          {V3.s_abf2c2b9}
        </Button>
        {sheet === V3.s_00d597c1 ? (
          <Button type="primary" onClick={props.onSaveExit}>
            {V3.s_02f9b83c}
          </Button>
        ) : null}
      </>
    );
  } else if (sheet === V3.s_d929ad84) {
    footer = (
      <Button
        type="primary"
        disabled={!props.custom.trim() || undefined}
        onClick={props.onAddCustom}
      >
        {V3.s_e36a0ad5}
      </Button>
    );
  } else if (sheet === V3.s_3da664ff) {
    footer = (
      <Button
        type="primary"
        disabled={!props.fillIds.length || undefined}
        onClick={props.onApplyFill}
      >
        {V3.s_56011cb0}
      </Button>
    );
  }

  return (
    <Modal
      open
      title={caption}
      onCancel={props.onClose}
      footer={footer}
      destroyOnHidden
      width={500}
    >
      <div className="stack">
        {discard ? <p>{V3.s_951b1143}</p> : null}
        {sheet === V3.s_3da664ff ? (
          <>
            <div className="muted">{V3.s_bd36bde2}</div>
            {props.fillSourceEmpty ? (
              <Blank inline title={V3.s_c587e132} />
            ) : (
              <>
                <Checkbox
                  checked={props.fillIds.includes("head")}
                  onChange={(e) =>
                    props.setFillIds(
                      e.target.checked
                        ? [...props.fillIds, "head"]
                        : props.fillIds.filter((id) => id !== "head"),
                    )
                  }
                >
                  {V3.s_5355f1a2}
                  {props.fillSourceHead}
                </Checkbox>
                {props.fillSourceItems.map((item) => (
                  <Checkbox
                    key={item.id}
                    checked={props.fillIds.includes(item.id)}
                    onChange={(e) =>
                      props.setFillIds(
                        e.target.checked
                          ? [...props.fillIds, item.id]
                          : props.fillIds.filter((id) => id !== item.id),
                      )
                    }
                  >
                    {item.title}
                    {V3.s_ideospace}
                    {item.preview}
                  </Checkbox>
                ))}
              </>
            )}
          </>
        ) : null}
        {sheet === V3.s_d929ad84 ? (
          <>
            <div className="row wrap">
              {SECTION_PRESETS.slice(1).map((label) => (
                <Button key={label} onClick={() => props.setCustom(label)}>
                  {label}
                </Button>
              ))}
            </div>
            <Input
              aria-label={V3.s_4d78d3d3}
              value={props.custom}
              onChange={(e) => props.setCustom(e.target.value)}
              placeholder={V3.s_e4a288df}
              onPressEnter={props.onAddCustom}
            />
          </>
        ) : null}
        {sheet === V3.s_40ffb348 ? (
          <>
            <Alert
              type={allOk ? "success" : "warning"}
              showIcon
              title={allOk ? V3.s_da535254 : V3.s_e2698ec3 + failed.length + V3.s_9980bc03}
            />
            {checks.map((check, index) => (
              <div className="row" key={index}>
                {check.ok ? (
                  <CheckCircleOutlined className="v3-ok" />
                ) : (
                  <ExclamationCircleOutlined className="v3-warn" />
                )}
                <span className="grow">{check.label}</span>
                <LinkBtn
                  onClick={() => {
                    api.goEdit(check.target);
                    props.onClose();
                  }}
                >
                  {check.ok ? V3.s_f7acefd2 : V3.s_a1a766b3}
                </LinkBtn>
              </div>
            ))}
            <div className="muted">{V3.s_c69b01bd}</div>
          </>
        ) : null}
        {sheet === V3.s_18889679 ? (
          <>
            <p>{V3.lite_export_desc}</p>
            <div className="stack">
              <Button type="primary" block onClick={() => props.onExport("pdf")}>
                {V3.lite_preview_pdf}
              </Button>
              <Button block onClick={() => props.onExport("print")}>
                {V3.lite_system_print}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
