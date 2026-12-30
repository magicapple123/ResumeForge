// SPDX-License-Identifier: Apache-2.0
/** Deterministic local job-text parser used before the user reviews the import form. */
export interface JobDraft {
  title: string;
  company: string;
  location: string;
  salary: string;
  job_type: string;
  description: string;
  requirements: string;
}

const TITLE_LABEL =
  /(?:\u5c97\u4f4d\u540d\u79f0|\u804c\u4f4d\u540d\u79f0|\u62db\u8058\u5c97\u4f4d|\u62db\u8058\u804c\u4f4d|\u5c97\u4f4d|\u804c\u4f4d)\s*[:\uFF1A]\s*(.+)/;
const COMPANY_LABEL =
  /(?:\u516c\u53f8\u540d\u79f0|\u62db\u8058\u4f01\u4e1a|\u4f01\u4e1a\u540d\u79f0|\u516c\u53f8|\u4f01\u4e1a)\s*[:\uFF1A]\s*(.+)/;
const LOCATION_LABEL =
  /(?:\u5de5\u4f5c\u5730\u70b9|\u5de5\u4f5c\u57ce\u5e02|\u57ce\u5e02|\u5730\u70b9|base)\s*[:\uFF1A]\s*(.+)/i;
const SALARY_LABEL =
  /(?:\u85aa\u8d44\u8303\u56f4|\u85aa\u916c\u8303\u56f4|\u85aa\u8d44\u5f85\u9047|\u85aa\u8d44|\u85aa\u916c|\u6708\u85aa|\u85aa\u6c34|salary)\s*[:\uFF1A]\s*(.+)/i;
const SALARY_ANY =
  /(\d+(?:\.\d+)?\s*[kKwW\u5343]?\s*[-\u2013~\u81f3]\s*\d+(?:\.\d+)?\s*[kKwW\u4e07\u5143\u5343]|\d+(?:\.\d+)?\s*[kK\u5343]|\u9762\u8bae|\d+\s*\u5143\/\u5929|\u65e5\u85aa|\u6708\u85aa)/;
const CITY =
  /(\u5317\u4eac|\u4e0a\u6d77|\u6df1\u5733|\u676d\u5dde|\u5e7f\u5dde|\u6210\u90fd|\u5929\u6d25|\u5357\u4eac|\u6b66\u6c49|\u897f\u5b89|\u82cf\u5dde|\u91cd\u5e86|\u53a6\u95e8|\u957f\u6c99|\u9752\u5c9b|\u90d1\u5dde|\u6d4e\u5357|\u5408\u80a5|\u798f\u5dde|\u5927\u8fde|\u6c88\u9633|\u54c8\u5c14\u6ee8|\u6606\u660e|\u8d35\u9633|\u5357\u5b81|\u6d77\u53e3|\u73e0\u6d77|\u4f5b\u5c71|\u4e1c\u839e|\u65e0\u9521|\u5b81\u6ce2|\u5e38\u5dde|\u77f3\u5bb6\u5e84|\u592a\u539f|\u957f\u6625|\u5170\u5dde|\u94f6\u5ddd|\u897f\u5b81|\u4e4c\u9c81\u6728\u9f50|\u547c\u548c\u6d69\u7279|\u5357\u660c|\u6e29\u5dde|\u5609\u5174|\u7ecd\u5174|\u60e0\u5dde|\u4e2d\u5c71|\u9999\u6e2f)/;
const COMPANY_HINT =
  /(\u6709\u9650\u516c\u53f8|\u79d1\u6280|\u96c6\u56e2|\u94f6\u884c|\u5de5\u4f5c\u5ba4|\u7f51\u7edc|\u4fe1\u606f|\u8f6f\u4ef6|\u4f20\u5a92|\u6559\u80b2|\u54a8\u8be2)/;
const TITLE_HINT =
  /(\u62db\u8058|\u5c97\u4f4d|\u5b9e\u4e60|\u5de5\u7a0b\u5e08|\u7ecf\u7406|\u4e13\u5458|\u8bbe\u8ba1\u5e08|\u4ea7\u54c1|\u8fd0\u8425|\u5f00\u53d1)/;
const DESC_HEAD =
  /^(\u5c97\u4f4d\u804c\u8d23|\u5de5\u4f5c\u804c\u8d23|\u804c\u4f4d\u63cf\u8ff0|\u5c97\u4f4d\u63cf\u8ff0|\u5de5\u4f5c\u5185\u5bb9|\u4f60\u5c06\u8d1f\u8d23)\s*[:\uFF1A]?/;
const REQ_HEAD =
  /^(\u4efb\u804c\u8981\u6c42|\u5c97\u4f4d\u8981\u6c42|\u4efb\u804c\u8d44\u683c|\u804c\u4f4d\u8981\u6c42|\u4efb\u804c\u6761\u4ef6|\u4f60\u9700\u8981\u5177\u5907)\s*[:\uFF1A]?/;
const REQ_HINT =
  /(\u8981\u6c42|\u4f18\u5148|\u719f\u7ec3|\u638c\u63e1|\u5177\u5907|\u7ecf\u9a8c|\u5b66\u5386|\u672c\u79d1|\u7855\u58eb|\u82f1\u8bed)/;
const INTERN = /\u5b9e\u4e60/;
const CAMPUS = /(\u6821\u62db|\u5e94\u5c4a|\u6821\u56ed)/;
const SOCIAL = /\u793e\u62db/;
const PART_TIME = /\u517c\u804c/;

function cleanText(input: string): string {
  return input
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    .replace(/([\u4e00-\u9fa5]) +(?=[\u4e00-\u9fa5])/g, "$1")
    .replace(/ +([\uff0c\u3002\uff1b\uff1a\uff01\uff1f\u3001])/g, "$1")
    .replace(/([\uff0c\u3002\uff1b\uff1a\uff01\uff1f\u3001]) +/g, "$1")
    .replace(/[ \u3000]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function fieldValue(lines: string[], pattern: RegExp): string {
  for (const line of lines) {
    const match = pattern.exec(line);
    if (match?.[1]) return match[1].trim().slice(0, 128);
  }
  return "";
}

function stripBullet(line: string): string {
  return line.replace(/^[\s\-*\u2022\u00b7\d.\u3001)\uFF09]+/, "").trim();
}

function detectJobType(text: string): string {
  if (INTERN.test(text)) return "\u5b9e\u4e60";
  if (CAMPUS.test(text)) return "\u6821\u62db";
  if (SOCIAL.test(text)) return "\u793e\u62db";
  if (PART_TIME.test(text)) return "\u517c\u804c";
  return "";
}

export function parseJobText(input: string): JobDraft {
  const text = cleanText(input);
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  let title = fieldValue(lines, TITLE_LABEL);
  if (!title) {
    const candidate = lines.find(
      (line) =>
        line.length <= 48 &&
        !DESC_HEAD.test(line) &&
        !REQ_HEAD.test(line) &&
        !COMPANY_HINT.test(line) &&
        TITLE_HINT.test(line),
    );
    if (candidate) title = stripBullet(candidate).slice(0, 128);
  }
  if (!title && lines.length > 0) title = stripBullet(lines[0]).slice(0, 128);

  let company = fieldValue(lines, COMPANY_LABEL);
  if (!company) {
    const candidate = lines.find(
      (line) => line.length <= 64 && COMPANY_HINT.test(line) && !TITLE_LABEL.test(line),
    );
    if (candidate) company = stripBullet(candidate).slice(0, 128);
  }

  let location = fieldValue(lines, LOCATION_LABEL);
  if (!location) {
    const cityMatch = CITY.exec(text);
    if (cityMatch) location = cityMatch[1];
  }
  location = location.slice(0, 64);

  let salary = fieldValue(lines, SALARY_LABEL);
  if (!salary) {
    const match = SALARY_ANY.exec(text);
    if (match) salary = match[1];
  }
  salary = salary.slice(0, 64);

  let descStart = -1;
  let reqStart = -1;
  for (let index = 0; index < lines.length; index += 1) {
    if (descStart < 0 && DESC_HEAD.test(lines[index])) descStart = index;
    if (reqStart < 0 && REQ_HEAD.test(lines[index])) reqStart = index;
  }
  let description: string;
  let requirements = "";
  if (descStart >= 0 || reqStart >= 0) {
    const start = descStart >= 0 ? descStart : reqStart;
    const end = reqStart > start ? reqStart : lines.length;
    description =
      descStart >= 0
        ? lines
            .slice(descStart + 1, end)
            .join("\n")
            .trim()
        : lines
            .slice(reqStart + 1)
            .join("\n")
            .trim();
    if (reqStart >= 0)
      requirements = lines
        .slice(reqStart + 1)
        .join("\n")
        .trim();
  } else {
    description = text.slice(0, 20000);
    const reqLines = lines.filter((line) => REQ_HINT.test(line));
    if (reqLines.length > 0 && reqLines.length < lines.length) {
      requirements = reqLines.map(stripBullet).join("\n").slice(0, 20000);
    }
  }

  return {
    title: title.slice(0, 128),
    company: company.slice(0, 128),
    location,
    salary,
    job_type: detectJobType(text),
    description: description.slice(0, 20000),
    requirements: requirements.slice(0, 20000),
  };
}

export function draftFromExtract(extract: {
  title: string;
  company: string;
  location: string;
  salary: string;
  job_type: string;
  description: string;
  requirements: string;
}): JobDraft {
  return {
    title: (extract.title || "").slice(0, 128),
    company: (extract.company || "").slice(0, 128),
    location: (extract.location || "").slice(0, 64),
    salary: (extract.salary || "").slice(0, 64),
    job_type: extract.job_type || "",
    description: (extract.description || "").slice(0, 20000),
    requirements: (extract.requirements || "").slice(0, 20000),
  };
}
