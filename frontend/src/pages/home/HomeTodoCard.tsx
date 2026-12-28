// SPDX-License-Identifier: Apache-2.0
/** Shared "接下来做什么" card: desktop maps API todos, browser maps local-data todos. */
import { ThunderboltOutlined } from "@ant-design/icons";
import { Card, Space, Typography } from "antd";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

export interface HomeTodoItem {
  key: string;
  icon: ReactNode;
  text: string;
  hint: string;
  path: string;
}

export function HomeTodoCard({
  loading,
  todos,
  emptyText,
}: {
  loading: boolean;
  todos: readonly HomeTodoItem[];
  emptyText?: string;
}) {
  useLocale();
  return (
    <Card
      data-testid="home-todos"
      style={{ marginTop: 16 }}
      title={
        <Space size={8}>
          <ThunderboltOutlined />
          <span>{t("pagesMisc.homePage.section.todos")}</span>
        </Space>
      }
    >
      {loading ? (
        <Typography.Text type="secondary">{t("pagesMisc.homePage.loading")}</Typography.Text>
      ) : todos.length > 0 ? (
        <ul className="home-todo-list">
          {todos.map((todo) => (
            <li key={todo.key} className="home-todo-item">
              <span className="home-todo-icon">{todo.icon}</span>
              <span className="home-todo-copy">
                <Link to={todo.path} className="home-todo-text">
                  {todo.text}
                </Link>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {todo.hint}
                </Typography.Text>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Typography.Text type="secondary">
          {emptyText ?? t("pagesMisc.homePage.todos.empty")}
        </Typography.Text>
      )}
    </Card>
  );
}
