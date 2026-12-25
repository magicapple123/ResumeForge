// SPDX-License-Identifier: Apache-2.0
/** 来源核对页签的纯展示块：覆盖数头部、当前选中、唯一状态卡。 */
import { ReloadOutlined } from "@ant-design/icons";
import { Alert, Button, Popconfirm, Select, Space, Tooltip, Typography } from "antd";
import type { SelectProps } from "antd";
import { pt } from "./i18n";

export function SourceCoverageHeader({
  linked,
  total,
  onRefresh,
}: {
  linked: number;
  total: number;
  onRefresh: () => void;
}) {
  return (
    <div className="provenance-card__head">
      <Typography.Text strong>{pt("provenance.coverage", { linked, total })}</Typography.Text>
      <Tooltip title={pt("provenance.chain.refresh")}>
        <Button
          size="small"
          type="text"
          icon={<ReloadOutlined />}
          aria-label={pt("provenance.chain.refresh")}
          onClick={onRefresh}
        />
      </Tooltip>
    </div>
  );
}

export function SourceSelectionSection({
  value,
  options,
  hasSelection,
  onChange,
}: {
  value: string | null;
  options: SelectProps["options"];
  hasSelection: boolean;
  onChange: (key: string | null) => void;
}) {
  return (
    <section className="provenance-card provenance-selection" data-provenance-selection="1">
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {pt("provenance.selection.current")}
      </Typography.Text>
      <Select
        className="provenance-selection__select"
        showSearch
        allowClear
        style={{ width: "100%" }}
        value={value ?? undefined}
        placeholder={pt("provenance.selection.placeholder")}
        notFoundContent={pt("provenance.selection.empty")}
        options={options}
        optionFilterProp="label"
        aria-label={pt("provenance.selection.current")}
        onChange={(next?: string) => onChange(next ?? null)}
      />
      {hasSelection ? null : (
        <div className="provenance-selection__note">{pt("provenance.selection.needSelect")}</div>
      )}
    </section>
  );
}

interface StateProps {
  state: "unlinked" | "stale" | "linked";
  dirty: boolean;
  sourceTitle?: string;
  sourceKind?: string;
  onLink: () => void;
  onRelink: () => void;
  onUnlink: () => void;
}

export function SourceStateCard({
  state,
  dirty,
  sourceTitle = "-",
  sourceKind = "",
  onLink,
  onRelink,
  onUnlink,
}: StateProps) {
  const disabled = dirty ? true : undefined;
  const dirtyAlert = dirty ? (
    <Alert type="warning" showIcon title={pt("provenance.adopt.dirty")} />
  ) : null;
  return (
    <div className="provenance-card provenance-state" data-provenance-state={state}>
      {state === "unlinked" ? (
        <>
          <Typography.Text>{pt("provenance.chain.empty")}</Typography.Text>
          {dirtyAlert}
          <Space wrap>
            <Button type="primary" disabled={disabled} onClick={onLink}>
              {pt("provenance.chain.link")}
            </Button>
          </Space>
        </>
      ) : state === "stale" ? (
        <>
          <Alert type="warning" showIcon title={pt("provenance.chain.staleTitle")} />
          {dirtyAlert}
          <Space wrap>
            <Button type="primary" disabled={disabled} onClick={onRelink}>
              {pt("provenance.chain.relink")}
            </Button>
          </Space>
        </>
      ) : (
        <>
          <Typography.Text strong>
            {pt("provenance.chain.from", { title: sourceTitle, kind: sourceKind })}
          </Typography.Text>
          <Typography.Text type="secondary">{pt("provenance.chain.matches")}</Typography.Text>
          <Space wrap>
            <Popconfirm
              title={pt("provenance.chain.unlinkTitle")}
              description={pt("provenance.unlinkConfirmBody")}
              okText={pt("provenance.chain.unlink")}
              cancelText={pt("provenance.link.cancel")}
              onConfirm={onUnlink}
            >
              <Button>{pt("provenance.chain.unlink")}</Button>
            </Popconfirm>
          </Space>
        </>
      )}
    </div>
  );
}
