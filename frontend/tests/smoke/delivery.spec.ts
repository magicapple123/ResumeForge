import { createHash } from "node:crypto";
import { expect } from "@playwright/test";
import { BACKEND_URL, dismissGuide, listResumes, test } from "./helpers";

/**
 * 交付存档的真实浏览器验收（RR-04 / RR-09）。
 *
 * jsdom 用例能证明组件会调接口，证明不了"点下去真的下载到了什么"——这条在真实
 * Chromium 里走完整链路：经 API 造一条**进度关联**的交付快照 → 在简历详情里看到
 * 「下载存档」→ 点它 → 抓下载流与响应头 → 断言 `sha256(实际字节) == X-Content-Sha256`。
 *
 * 哈希口径是 RR-04 的核心修复：以前那个头放的是存档里的旧产物哈希，用户核对不上。
 * 这里用真实下载的字节重算一遍，把"头永远指向本次返回的字节"变成浏览器级证据。
 *
 * **数据自造**（Q-19 之后）：示例数据集已随「载入示例数据体验」一起删除，这条用例
 * 不能再指望库里已有简历。`scopedDataset` 先切到一份全新空库，然后经
 * `POST /api/resumes/manual` 自己建一份（手写保存不需要模型）。于是「空库 → 造数 →
 * 走完整下载链路」每次都会真跑，不会因为环境里没数据而静默跳过。
 */
const SEED_RESUME_CONTENT = {
  name: "张示例",
  job_intent: "后端工程师",
  education: [
    { school: "示例大学", major: "计算机科学与技术", degree: "本科", gpa: "3.8/4.0" },
  ],
  experience: [
    {
      company: "示例科技",
      role: "后端工程师",
      start_date: "2022.07",
      end_date: "至今",
      description: ["主导投递平台重构，把吞吐从每分钟 120 提升到 900。"],
    },
  ],
  projects: [
    { name: "简历工作台", role: "独立开发", description: ["负责文档模型与导出链路。"] },
  ],
  skills: [{ name: "Python", level: "熟练" }],
};

test.describe.serial("交付存档", () => {
  test("空库里自造简历后能下载投递存档，且响应头哈希与实际字节一致", async ({
    page,
    api,
    scopedDataset,
  }) => {
    // 请求这个 fixture 就等于"切到一份全新空库"；teardown 会切回主数据集并删掉它。
    expect(scopedDataset.length).toBeGreaterThan(0);
    const empty = await listResumes(api);
    expect(empty.total).toBe(0);

    const createdResume = await api.post(`${BACKEND_URL}/api/resumes/manual`, {
      data: {
        title: `交付验收-${Date.now()}`,
        content: SEED_RESUME_CONTENT,
        job_id: null,
      },
    });
    expect(createdResume.status()).toBe(201);
    const resume = (await createdResume.json()) as { id: number; title: string };

    // 造一条进度并关联这份简历：track 路径会冻结一份交付快照（不需要模型）。
    const created = await api.post(`${BACKEND_URL}/api/tracker`, {
      data: { company: "示例科技", title: `交付验收-${Date.now()}`, resume_id: resume.id },
    });
    expect(created.ok()).toBeTruthy();

    const deliveries = (await (
      await api.get(`${BACKEND_URL}/api/resumes/${resume.id}/deliveries`)
    ).json()) as { id: number }[];
    expect(deliveries.length).toBeGreaterThan(0);

    await page.goto("/resumes");
    await dismissGuide(page);
    await page.getByText(resume.title, { exact: false }).first().click();

    const downloadButton = page.getByRole("button", { name: "下载存档" }).first();
    await expect(downloadButton).toBeVisible();

    const [download, response] = await Promise.all([
      page.waitForEvent("download"),
      page.waitForResponse((item) => /\/deliveries\/\d+\/download$/.test(item.url())),
      downloadButton.click(),
    ]);

    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    const bytes = Buffer.concat(chunks);
    expect(bytes.length).toBeGreaterThan(0);

    const headerHash = response.headers()["x-content-sha256"];
    expect(headerHash).toBeTruthy();
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(headerHash);
    // apply/track 快照还会带上"存档里那份内容"的规范化哈希（与本响应字节不同）。
    expect(response.headers()["x-source-content-sha256"]).toMatch(/^[0-9a-f]{64}$/);
  });
});
