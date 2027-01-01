// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
/** Presentational primitives matching the prototype's shared helpers. */
import { MoreOutlined, SearchOutlined } from "@ant-design/icons";
import { Button, Dropdown, Input, Select, Tag, Tooltip } from "antd";
import type { ButtonProps, InputProps } from "antd";
import type { ReactNode } from "react";
import EmptyState from "../../../components/common/EmptyState";
import { useV3 } from "./context";

export function opts(values: readonly string[]): { label: string; value: string }[] {
  return values.map((x) => ({ label: x, value: x }));
}

interface PickProps {
  list: readonly string[];
  value?: string;
  onChange?: (value: string) => void;
  label?: string;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  "aria-label"?: string;
}

export function Pick({ list, value, onChange, label, ...rest }: PickProps) {
  return (
    <Select
      aria-label={label || value}
      value={value}
      onChange={onChange}
      options={opts(list)}
      popupMatchSelectWidth={false}
      {...rest}
    />
  );
}

export function Action({
  children,
  icon,
  type = "default",
  ...rest
}: ButtonProps & { children?: ReactNode }) {
  return (
    <Button icon={icon} type={type} {...rest}>
      {children}
    </Button>
  );
}

export function LinkBtn({ children, ...props }: ButtonProps & { children?: ReactNode }) {
  return (
    <Action
      type="link"
      className={`link${props.className ? ` ${props.className}` : ""}`}
      {...props}
    >
      {children}
    </Action>
  );
}

export function Ico({
  title,
  children,
  ...rest
}: Omit<ButtonProps, "children"> & { title: string; children: ReactNode }) {
  return (
    <Tooltip title={title}>
      <Button type="text" aria-label={title} icon={children} {...rest} />
    </Tooltip>
  );
}

export type MoreItem = [label: string, onClick: () => void, danger?: boolean];

export function More({ items }: { items: MoreItem[] }) {
  return (
    <Dropdown
      trigger={["click"]}
      menu={{
        items: items.map(([label, onClick, danger], i) => ({
          label,
          onClick,
          danger,
          key: String(i),
        })),
      }}
    >
      <Button type="text" aria-label={V3.s_77836d3a} icon={<MoreOutlined />} />
    </Dropdown>
  );
}

export function Panel({
  title,
  extra,
  icon,
  children,
  cls = "",
}: {
  title?: ReactNode;
  extra?: ReactNode;
  icon?: ReactNode;
  children?: ReactNode;
  cls?: string;
}) {
  return (
    <section className={`panel ${cls}`}>
      {title ? (
        <div className="ph">
          <h2>
            {icon}
            {title}
          </h2>
          {extra}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Query({
  hint = V3.s_f0409080,
  v,
  set,
  ...props
}: Omit<InputProps, "value" | "onChange" | "prefix"> & {
  hint?: string;
  v: string;
  set: (value: string) => void;
}) {
  return (
    <Input
      className="query"
      prefix={<SearchOutlined />}
      aria-label={hint}
      allowClear
      value={v}
      placeholder={hint}
      onChange={(e) => set(e.target.value)}
      {...props}
    />
  );
}

export function Blank({
  title,
  children,
  inline = false,
}: {
  title: string;
  children?: ReactNode;
  inline?: boolean;
}) {
  return (
    <EmptyState inline={inline} description={title}>
      {children}
    </EmptyState>
  );
}

export function Heading({
  title,
  children,
  extra,
}: {
  title: string;
  children?: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        {children}
      </div>
      {extra}
    </div>
  );
}

export const STATUS_COLORS: Record<string, string> = {
  [V3.s_505002a2]: "green",
  [V3.s_a6d18436]: "blue",
  [V3.s_f628761b]: "default",
  [V3.s_cd219d41]: "purple",
  [V3.s_32d8ce01]: "green",
  [V3.s_4b453811]: "orange",
  [V3.s_2217dcb0]: "cyan",
  [V3.s_20391328]: "default",
  [V3.s_4f1f8aa3]: "gold",
  [V3.s_b284de55]: "purple",
  [V3.s_5ec3d37b]: "green",
};

export function Status({ s }: { s: string }) {
  return (
    <Tag color={STATUS_COLORS[s] || "default"} bordered={false}>
      {s}
    </Tag>
  );
}

/** Current app context for pages that need navigation/messages. */
export function useApp() {
  return useV3();
}
