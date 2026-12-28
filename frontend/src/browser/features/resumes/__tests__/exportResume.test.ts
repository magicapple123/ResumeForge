// SPDX-License-Identifier: Apache-2.0
// @ts-expect-error Node built-ins: @types/node is not installed; this file runs in Vitest.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type {
  BrowserResumeDocument,
  BrowserResumeEntry,
  BrowserResumeItem,
  ResumeFieldItem,
  ResumeHeaderItem,
  ResumeListItem,
  ResumeTextItem,
} from "../../../domain/resumeDocument";
import {
  escapeHtml,
  renderResumeHtml,
  renderResumeJson,
  renderResumeMarkdown,
  resumeExportFileName,
  sanitizeFileBase,
  serializeRawResumeJson,
} from "../exportResume";
import { RESUME_TEMPLATES, templateClassName } from "../resumeTemplates";

declare const process: { cwd(): string };

function headerField(
  id: string,
  key: string,
  label: string,
  value: string,
  placement: ResumeHeaderItem["placement"],
  showLabel = false,
): ResumeHeaderItem {
  return {
    kind: "field",
    id,
    key,
    label,
    value,
    placement,
    format: "text",
    show_label: showLabel,
    label_mode: "auto",
    hidden_from: null,
  };
}

function fieldItem(
  id: string,
  key: string,
  label: string,
  value: string,
  placement: ResumeFieldItem["placement"],
  options: {
    showLabel?: boolean;
    wrap?: "none" | "paren";
    bodyStyle?: "bullet" | "paragraph";
  } = {},
): ResumeFieldItem {
  return {
    kind: "field",
    id,
    key,
    label,
    value,
    placement,
    format: "text",
    wrap: options.wrap ?? "none",
    body_style: options.bodyStyle ?? "bullet",
    show_label: options.showLabel ?? false,
    solo: false,
    source: null,
  };
}

function textItem(
  id: string,
  text: string,
  style: "bullet" | "paragraph" = "bullet",
  hidden = false,
): ResumeTextItem {
  return { kind: "text", id, style, text, hidden };
}

function listItem(
  id: string,
  key: string,
  label: string,
  values: string[],
  placement: ResumeListItem["placement"],
  join: ResumeListItem["join"],
): ResumeListItem {
  return {
    kind: "list",
    id,
    key,
    label,
    values,
    join,
    body_style: "paragraph",
    placement,
    show_label: false,
    solo: false,
    hidden_from: null,
  };
}

function entry(id: string, items: BrowserResumeItem[], hidden = false): BrowserResumeEntry {
  return { id, hidden, lock_content: false, lock_layout: false, layout: {}, items };
}

function sampleDoc(): BrowserResumeDocument {
  return {
    version: 2,
    language: "zh-CN",
    header: {
      contact_breaks: [],
      items: [
        headerField("h1", "name", "Name", "Ada <Lovelace> & Sons", "name"),
        headerField(
          "h2",
          "job_intention",
          "Objective",
          'Engineer "&" <script>alert(1)</script>',
          "subtitle",
        ),
        headerField("h3", "email", "Email & <Work>", "ada@example.com", "contact", true),
        headerField("h4", "photo", "Photo", "data:image/png;base64,AAAA", "photo"),
        headerField("h5", "phone", "Phone", "000-secret", "hidden"),
      ],
    },
    sections: [
      {
        key: "summary",
        title: "Profile & <Summary>",
        kind: "text",
        layout: {},
        entries: [entry("e1", [textItem("t1", "Line <b>one</b>\nLine two", "paragraph")])],
      },
      {
        key: "empty",
        title: "Empty section",
        kind: "entries",
        layout: {},
        entries: [
          entry("e2", [textItem("t2", "Hidden entry", "bullet")], true),
          entry("e3", [
            fieldItem("f0", "hidden", "Hidden field", "secret-field", "hidden"),
            textItem("t3", "   ", "bullet"),
          ]),
        ],
      },
      {
        key: "experiences",
        title: "Experience",
        kind: "entries",
        layout: {},
        entries: [
          entry("e4", [
            fieldItem("f1", "company", "Company", "Acme & <Sons>", "title", {
              showLabel: true,
            }),
            fieldItem("f2", "period", "Period", "2022 - 2024", "meta"),
            fieldItem("f3", "secret", "Hidden", "secret-value", "hidden"),
            fieldItem("f4", "summary", "Field label", "Field body", "body", {
              showLabel: true,
            }),
            textItem("t4", "Built <script>alert(1)</script> & more", "bullet"),
            textItem("t5", "A paragraph <ok>", "paragraph"),
            listItem("l1", "stack", "Stack", ["One", "Two"], "body", "dot"),
          ]),
        ],
      },
      {
        key: "skills",
        title: "Skills",
        kind: "inline",
        layout: {},
        entries: [
          entry("e5", [
            fieldItem("s1", "name", "Skill", "TypeScript", "body"),
            fieldItem("s2", "level", "Level", "Advanced", "trail", {
              wrap: "paren",
            }),
          ]),
        ],
      },
      {
        key: "empty-inline",
        title: "Empty inline",
        kind: "inline",
        layout: {},
        entries: [entry("e6", [textItem("t6", "", "bullet")])],
      },
      {
        key: "no-title",
        title: "Hidden heading",
        kind: "entries",
        layout: { hide_title: true },
        entries: [entry("e7", [textItem("t7", "Only body", "bullet")])],
      },
      {
        key: "override",
        title: "Original heading",
        kind: "entries",
        layout: { title_override: "Overridden <Title>" },
        entries: [entry("e8", [textItem("t8", "Override body", "bullet")])],
      },
    ],
  };
}

function templateCss(): string {
  return ["resumeTemplate.css", "resumeTemplateThemes.css"]
    .map((file) =>
      readFileSync(
        [process.cwd(), "src", "browser", "features", "resumes", file].join("/"),
        "utf8",
      ),
    )
    .join("\n");
}

describe("escapeHtml", () => {
  it("escapes element and attribute metacharacters", () => {
    expect(escapeHtml("<a href=\"x\" title='y'>&</a>")).toBe(
      "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
    );
  });
});

describe("renderResumeHtml", () => {
  it("renders a complete self-contained document and escapes every user value", () => {
    const html = renderResumeHtml(sampleDoc(), {
      template: "classic",
      title: 'Ada <Resume> "2026"',
      templateCss: templateCss(),
    });
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain('<html lang="zh-CN">');
    expect(html).toContain("<title>Ada &lt;Resume&gt; &quot;2026&quot;</title>");
    expect(html).toContain(
      '<article class="rf-resume-paper rf-tpl-classic" data-template="classic">',
    );
    expect(html).toContain("<style>");
    expect(html).toContain(".rf-tpl-classic");
    expect(html).toContain(".rf-tpl-scholar");
    expect(html).toContain("Ada &lt;Lovelace&gt; &amp; Sons");
    expect(html).toContain("Engineer &quot;&amp;&quot; &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain('<span class="rf-item-label">Email &amp; &lt;Work&gt;</span>');
    expect(html).toContain("Built &lt;script&gt;alert(1)&lt;/script&gt; &amp; more");
    expect(html).toContain("A paragraph &lt;ok&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).not.toContain("Hidden entry");
    expect(html).not.toContain("secret-value");
    expect(html).not.toContain("000-secret");
    expect(html).not.toContain("Empty section");
    expect(html).not.toContain("Empty inline");
    expect(html).toContain('<img class="rf-resume-photo" src="data:image/png;base64,AAAA"');
  });

  it("keeps document structure: header, entries, bullets, paragraphs, inline grid and label flags", () => {
    const html = renderResumeHtml(sampleDoc(), {
      template: "modern",
      title: "Ada",
      templateCss: templateCss(),
    });
    expect(html).toContain('<header class="rf-resume-header">');
    expect(html).toContain('<h1 class="rf-resume-name">Ada &lt;Lovelace&gt; &amp; Sons</h1>');
    expect(html).toContain('<div class="rf-resume-contacts">');
    expect(html).toContain('<section class="rf-resume-section rf-section--entries">');
    expect(html).toContain('<section class="rf-resume-section rf-section--inline">');
    expect(html).toContain(
      '<h2 class="rf-resume-section-title">Profile &amp; &lt;Summary&gt;</h2>',
    );
    expect(html).toContain('<div class="rf-entry-head">');
    expect(html).toContain(
      '<span class="rf-item rf-item--title"><span class="rf-item-label">Company</span> <span class="rf-item-value">Acme &amp; &lt;Sons&gt;</span></span>',
    );
    expect(html).toContain(
      '<span class="rf-item rf-item--meta"><span class="rf-item-value">2022 - 2024</span></span>',
    );
    expect(html).toContain(
      '<div class="rf-bullet"><span class="rf-item-label">Field label</span> <span class="rf-item-value">Field body</span></div>',
    );
    expect(html).toContain(
      '<p class="rf-paragraph"><span class="rf-item-value">A paragraph &lt;ok&gt;</span></p>',
    );
    expect(html).toContain(
      '<p class="rf-paragraph"><span class="rf-item-value">One · Two</span></p>',
    );
    expect(html).toContain('<div class="rf-inline-grid">');
    expect(html).toContain(
      '<div class="rf-inline-entry"><span class="rf-item rf-item--body"><span class="rf-item-value">TypeScript</span></span><span class="rf-item rf-item--trail"><span class="rf-item-value">(Advanced)</span></span></div>',
    );
    expect(html).toContain("Only body");
    expect(html).not.toContain("Hidden heading");
    expect(html).toContain('<h2 class="rf-resume-section-title">Overridden &lt;Title&gt;</h2>');
    expect(html).not.toContain("Original heading");
    expect(html).toContain("Override body");
  });

  it("skips empty sections and counts only renderable sections", () => {
    const html = renderResumeHtml(sampleDoc(), {
      template: "classic",
      templateCss: templateCss(),
    });
    expect(html.match(/class="rf-resume-section /g)).toHaveLength(5);
    expect(html).not.toContain("Empty section");
    expect(html).not.toContain("Empty inline");
  });

  it("uses a distinct template class for each of the six built-in templates", () => {
    const css = templateCss();
    for (const template of RESUME_TEMPLATES) {
      const cls = templateClassName(template);
      expect(cls).toBe(`rf-tpl-${template}`);
      const html = renderResumeHtml(sampleDoc(), {
        template,
        title: "Ada",
        templateCss: css,
      });
      expect(html).toContain(`class="rf-resume-paper ${cls}"`);
      expect(html).toContain(`data-template="${template}"`);
      expect(css).toContain(`.${cls}`);
    }
    expect(RESUME_TEMPLATES).toEqual([
      "classic",
      "modern",
      "compact",
      "elegant",
      "minimal",
      "scholar",
    ]);
    // Distinct layout ingredients in the stylesheet: serif templates, 3-column grids, rules.
    expect(css).toContain("Georgia");
    expect(css).toContain("grid-template-columns: repeat(3");
    expect(css).toContain("border-left: 4px solid");
    expect(css).toContain("@page");
    expect(css).toContain("@media print");
  });

  it("falls back to the classic class for legacy template names without losing the stored name", () => {
    expect(templateClassName("technical")).toBe("rf-tpl-classic");
    const html = renderResumeHtml(sampleDoc(), {
      template: 'technical" onload="x',
      title: "Ada",
      templateCss: templateCss(),
    });
    expect(html).toContain('class="rf-resume-paper rf-tpl-classic"');
    expect(html).toContain('data-template="technical&quot; onload=&quot;x"');
    expect(html).not.toContain('onload="x"');
  });

  it("inlines the bundled stylesheet into the style tag even when no custom css is passed", () => {
    const html = renderResumeHtml(sampleDoc(), { template: "classic", title: "Ada" });
    expect(html).toContain("<style>");
    expect(html).toContain("</style>");
    expect(html).toContain(
      '<article class="rf-resume-paper rf-tpl-classic" data-template="classic">',
    );
  });
});

describe("renderResumeMarkdown", () => {
  it("renders structured headings, entry lines, bullets, paragraphs and inline skills", () => {
    const md = renderResumeMarkdown(sampleDoc());
    expect(md.startsWith("# Ada <Lovelace> & Sons\n")).toBe(true);
    expect(md).toContain('Engineer "&" <script>alert(1)</script>');
    expect(md).toContain("Email & <Work>: ada@example.com");
    expect(md).toContain("## Profile & <Summary>");
    expect(md).toContain("## Experience");
    expect(md).toContain("### Company: Acme & <Sons> · 2022 - 2024");
    expect(md).toContain("- Field label: Field body");
    expect(md).toContain("- Built <script>alert(1)</script> & more");
    expect(md).toContain("A paragraph <ok>");
    expect(md).toContain("One · Two");
    expect(md).toContain("## Skills");
    expect(md).toContain("- TypeScript · (Advanced)");
    expect(md).toContain("Only body");
    expect(md).toContain("## Overridden <Title>");
    expect(md).not.toContain("Hidden heading");
    expect(md).not.toContain("Empty section");
    expect(md).not.toContain("Empty inline");
    expect(md).not.toContain("Hidden entry");
    expect(md).not.toContain("secret-value");
    expect(md).not.toContain("000-secret");
    expect(md.endsWith("\n")).toBe(true);
    expect(md).not.toMatch(/\n{3,}/);
  });
});

describe("JSON exports", () => {
  it("pretty-prints the current v2 document as valid JSON", () => {
    const doc = sampleDoc();
    const json = renderResumeJson(doc);
    expect(json.endsWith("\n")).toBe(true);
    expect(json).toContain('"version": 2');
    expect(JSON.parse(json)).toEqual(doc);
  });

  it("pretty-prints legacy JSON and keeps unparseable raw text untouched", () => {
    expect(serializeRawResumeJson('{"version":1,"name":"Legacy"}')).toBe(
      '{\n  "version": 1,\n  "name": "Legacy"\n}\n',
    );
    expect(serializeRawResumeJson("not valid json")).toBe("not valid json\n");
    expect(serializeRawResumeJson({ version: 1 })).toBe('{\n  "version": 1\n}\n');
  });
});

describe("export file names", () => {
  it("strips path separators, control characters and traversal sequences", () => {
    const name = resumeExportFileName("../../etc/passwd", "classic", "html");
    expect(name).toBe("etc passwd-classic.html");
    expect(name).not.toContain("/");
    expect(name).not.toContain("\\");
    expect(
      [...name].every((char) => {
        const code = char.codePointAt(0) ?? 0;
        return code >= 32 && code !== 127;
      }),
    ).toBe(true);
    expect(name).not.toContain("..");
    expect(name.endsWith(".html")).toBe(true);
  });

  it("sanitises the template part and keeps unicode titles readable", () => {
    expect(resumeExportFileName("Ada Resume", "../evil", "md")).toBe("Ada Resume-evil.md");
    const name = resumeExportFileName('Ada: Resume? *|<>"R&D"', "modern", "json");
    expect(name).toBe("Ada Resume R&D-modern.json");
    expect(name).not.toMatch(/[<>:"/\\|?*]/);
  });

  it("falls back for empty or reserved names and limits length", () => {
    expect(sanitizeFileBase("   ")).toBe("resume");
    expect(sanitizeFileBase("...")).toBe("resume");
    expect(sanitizeFileBase("CON")).toBe("_CON");
    expect(sanitizeFileBase("a".repeat(200))).toHaveLength(64);
    expect(resumeExportFileName("", "classic", "json")).toBe("resume-classic.json");
    expect(resumeExportFileName("...", "classic", "md")).toBe("resume-classic.md");
    expect(resumeExportFileName("Ada\u0000\u0007 Resume", "classic", "html")).toBe(
      "Ada Resume-classic.html",
    );
  });
});
