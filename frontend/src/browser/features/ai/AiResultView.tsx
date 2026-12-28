// SPDX-License-Identifier: Apache-2.0
/** Read-only structured renderer for the five workflow results (main panel and history detail). */
import { Space, Tag, Typography } from "antd";
import type { ReactNode } from "react";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/i18nContext";
import type {
  AiWorkflowId,
  AiWorkflowResult,
  InterviewPrepResult,
  JdAnalysisResult,
  JobMatchResult,
  ResumeGenerationResult,
  ResumePolishResult,
} from "../../core/ai/types";
import { interviewTypeText } from "./aiCopy";

const STACK: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 10 };

function Section({ titleKey, children }: { titleKey: MessageKey; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <Typography.Text strong>{t(titleKey)}</Typography.Text>
      <div>{children}</div>
    </section>
  );
}

function Paragraph({ text }: { text: string }) {
  return (
    <Typography.Paragraph style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
      {text}
    </Typography.Paragraph>
  );
}

function EmptyList() {
  const { t } = useI18n();
  return <Typography.Text type="secondary">{t("browserAi.result.emptyList")}</Typography.Text>;
}

function ItemList({ items }: { items: readonly string[] }) {
  if (items.length === 0) return <EmptyList />;
  return (
    <ul
      style={{
        margin: 0,
        paddingInlineStart: 18,
        display: "flex",
        flexDirection: "column",
        gap: 2,
      }}
    >
      {items.map((item, index) => (
        <li key={index} style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
          {item}
        </li>
      ))}
    </ul>
  );
}

function TagList({ items }: { items: readonly string[] }) {
  if (items.length === 0) return <EmptyList />;
  return (
    <Space size={[4, 4]} wrap>
      {items.map((item, index) => (
        <Tag key={`${item}-${index}`}>{item}</Tag>
      ))}
    </Space>
  );
}

function JdAnalysisView({ value }: { value: JdAnalysisResult }) {
  return (
    <div style={STACK}>
      <Section titleKey="browserAi.result.jd.summary">
        <Paragraph text={value.summary} />
      </Section>
      <Section titleKey="browserAi.result.jd.responsibilities">
        <ItemList items={value.responsibilities} />
      </Section>
      <Section titleKey="browserAi.result.jd.requirements">
        <ItemList items={value.requirements} />
      </Section>
      <Section titleKey="browserAi.result.jd.keywords">
        <TagList items={value.keywords} />
      </Section>
      <Section titleKey="browserAi.result.jd.risks">
        <ItemList items={value.risks} />
      </Section>
      <Section titleKey="browserAi.result.jd.questions">
        <ItemList items={value.questions} />
      </Section>
    </div>
  );
}

function JobMatchView({ value }: { value: JobMatchResult }) {
  return (
    <div style={STACK}>
      <Section titleKey="browserAi.result.match.overall">
        <Paragraph text={value.overall} />
      </Section>
      <Section titleKey="browserAi.result.match.matched">
        <ItemList items={value.matched} />
      </Section>
      <Section titleKey="browserAi.result.match.gaps">
        <ItemList items={value.gaps} />
      </Section>
      <Section titleKey="browserAi.result.match.suggestions">
        <ItemList items={value.suggestions} />
      </Section>
      <Section titleKey="browserAi.result.match.keywords">
        <TagList items={value.keywords} />
      </Section>
    </div>
  );
}

function ResumeGenerationView({ value }: { value: ResumeGenerationResult }) {
  return (
    <div style={STACK}>
      <Section titleKey="browserAi.result.gen.title">
        <Paragraph text={value.title || "—"} />
      </Section>
      <Section titleKey="browserAi.result.gen.summary">
        <Paragraph text={value.summary || "—"} />
      </Section>
      <Section titleKey="browserAi.result.gen.experience">
        {value.experience.length === 0 ? (
          <EmptyList />
        ) : (
          <div style={STACK}>
            {value.experience.map((item, index) => (
              <div key={index} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <Typography.Text strong>{item.company || "—"}</Typography.Text>
                {item.role ? <span className="bp-muted">{item.role}</span> : null}
                {item.bullets.length === 0 ? <EmptyList /> : <ItemList items={item.bullets} />}
              </div>
            ))}
          </div>
        )}
      </Section>
      <Section titleKey="browserAi.result.gen.projects">
        {value.projects.length === 0 ? (
          <EmptyList />
        ) : (
          <div style={STACK}>
            {value.projects.map((item, index) => (
              <div key={index} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <Typography.Text strong>{item.name || "—"}</Typography.Text>
                {item.bullets.length === 0 ? <EmptyList /> : <ItemList items={item.bullets} />}
              </div>
            ))}
          </div>
        )}
      </Section>
      <Section titleKey="browserAi.result.gen.skills">
        <TagList items={value.skills} />
      </Section>
    </div>
  );
}

function ResumePolishView({ value }: { value: ResumePolishResult }) {
  return (
    <div style={STACK}>
      <Section titleKey="browserAi.result.polish.polished">
        <Typography.Paragraph
          copyable={{ text: value.polished }}
          style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word" }}
        >
          {value.polished}
        </Typography.Paragraph>
      </Section>
      <Section titleKey="browserAi.result.polish.notes">
        <ItemList items={value.notes} />
      </Section>
    </div>
  );
}

function InterviewPrepView({ value }: { value: InterviewPrepResult }) {
  const { t } = useI18n();
  return (
    <div style={STACK}>
      <Section titleKey="browserAi.result.interview.groups">
        {value.groups.length === 0 ? (
          <EmptyList />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {value.groups.map((group) => (
              <div key={group.type} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div>
                  <Tag color="blue">{interviewTypeText(group.type, t)}</Tag>
                </div>
                <ul
                  style={{
                    listStyle: "none",
                    margin: 0,
                    padding: 0,
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  {group.questions.map((question, index) => (
                    <li key={`${group.type}-${index}`}>
                      <Typography.Text strong style={{ wordBreak: "break-word" }}>
                        {question.question}
                      </Typography.Text>
                      <div
                        className="bp-muted"
                        style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 2 }}
                      >
                        <span>{t("browserAi.result.interview.purpose")}</span>
                        <span>{question.purpose || "—"}</span>
                      </div>
                      <div
                        className="bp-muted"
                        style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
                      >
                        <span>{t("browserAi.result.interview.hint")}</span>
                        <span style={{ wordBreak: "break-word" }}>
                          {question.answerHint || "—"}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Section>
      <Section titleKey="browserAi.result.interview.checklist">
        <ItemList items={value.checklist} />
      </Section>
    </div>
  );
}

export default function AiResultView({
  workflow,
  result,
  testId = "ai-result-view",
}: {
  workflow: AiWorkflowId;
  result: AiWorkflowResult;
  testId?: string;
}) {
  return (
    <div data-testid={testId}>
      {workflow === "jd_analysis" ? <JdAnalysisView value={result as JdAnalysisResult} /> : null}
      {workflow === "job_match" ? <JobMatchView value={result as JobMatchResult} /> : null}
      {workflow === "resume_generate" ? (
        <ResumeGenerationView value={result as ResumeGenerationResult} />
      ) : null}
      {workflow === "resume_polish" ? (
        <ResumePolishView value={result as ResumePolishResult} />
      ) : null}
      {workflow === "interview_prep" ? (
        <InterviewPrepView value={result as InterviewPrepResult} />
      ) : null}
    </div>
  );
}
