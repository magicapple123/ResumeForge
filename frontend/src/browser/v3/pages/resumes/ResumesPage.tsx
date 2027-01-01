// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Lite resume center: real covers, template creation, search/sort, duplicate, rename, hard delete. */
import { PlusOutlined } from "@ant-design/icons";
import { App, Button, Input, Modal } from "antd";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useNavigate } from "react-router-dom";
import { useBrowserPlatform } from "../../../platform/context";
import { Blank, Heading, LinkBtn, More, Panel, Pick, Query } from "../../ui/primitives";
import { shortTime } from "../../ui/data";
import { TEMPLATE_KEYS, TEMPLATE_NAMES, templateName } from "../../ui/resumeLabels";
import { useV3 } from "../../ui/context";
import { buildBlocks, paperStyleOf, templateClass } from "./paperBlocks";
import { createResume, fetchResumeRow, workFromRow } from "./resumeStore";
import {
  TEMPLATE_COLOR,
  TEMPLATE_ORDER,
  clone,
  emptyWork,
  type TemplateKey,
  type Work,
} from "./workbenchTypes";

interface Row {
  id: number;
  title: string;
  template: string;
  updated_at: string;
}

/**
 * Resume cover: the prototype renders the real paginated document sheet inside
 * `.cover > div` (scaled 0.23), so the card shows the first page and the top of
 * page two exactly like the workbench preview.
 */
function CoverPaper({ work }: { work: Work }) {
  const measureRef = useRef<HTMLElement>(null);
  const blocks = useMemo(() => buildBlocks(work, null, null), [work]);
  const styleProps = useMemo(() => paperStyleOf(work), [work]);
  const tpl = templateClass(work);
  const [starts, setStarts] = useState<number[]>([0]);

  useLayoutEffect(() => {
    const root = measureRef.current;
    if (!root) return;
    const limit = 1122 - (work.style.top + work.style.bottom) * 3.78;
    let used = 0;
    const next: number[] = [0];
    Array.from(root.children).forEach((el, i) => {
      const h = (el as HTMLElement).offsetHeight;
      if (i > 0 && (used + h > limit || blocks[i].breakBefore)) {
        next.push(i);
        used = 0;
      }
      used += h;
    });
    setStarts(next);
  }, [blocks, work.style.top, work.style.bottom]);

  return (
    <>
      <article className={`rfpaper ${tpl} measure`} style={styleProps} ref={measureRef} aria-hidden>
        {blocks.map((block) => (
          <Fragment key={block.id}>{block.node}</Fragment>
        ))}
      </article>
      {starts.map((start, i) => (
        <article key={i} className={`rfpaper ${tpl}`} style={styleProps}>
          {blocks.slice(start, starts[i + 1]).map((block) => (
            <Fragment key={block.id}>{block.node}</Fragment>
          ))}
        </article>
      ))}
    </>
  );
}

export default function ResumesPage() {
  const platform = useBrowserPlatform();
  const { message, modal } = App.useApp();
  const { refreshKey, refresh } = useV3();
  const navigate = useNavigate();
  const [rows, setRows] = useState<Row[]>([]);
  const [works, setWorks] = useState<Record<number, Work>>({});
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState(V3.lite_all_templates);
  const [sort, setSort] = useState(V3.lite_sort_updated);
  const [creating, setCreating] = useState(
    () => new URLSearchParams(window.location.search).get("new") === "1",
  );
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<Row | null>(null);
  const [renameText, setRenameText] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await platform.db.all<Row>(
        "SELECT id, title, template, updated_at FROM resume_record WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
      );
      setRows(list);
      const previews: Record<number, Work> = {};
      for (const row of list.slice(0, 60)) {
        const full = await fetchResumeRow(platform.db, row.id);
        if (full) previews[row.id] = workFromRow(full).work;
      }
      setWorks(previews);
    } catch {
      message.error(V3.lite_load_failed);
    } finally {
      setLoading(false);
    }
  }, [platform, message]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = rows.filter(
      (row) =>
        (!needle || row.title.toLowerCase().includes(needle)) &&
        (kind === V3.lite_all_templates ||
          row.template === kind ||
          TEMPLATE_NAMES[row.template] === kind),
    );
    if (sort === V3.lite_sort_title_label) list.sort((a, b) => a.title.localeCompare(b.title));
    return list;
  }, [rows, q, kind, sort]);

  const openNew = async (template: TemplateKey | null, title?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const work = emptyWork(V3.lite_resume_title_default);
      const name = (title ?? "").trim();
      if (name) work.title = name;
      if (template) work.template = template;
      const saved = await createResume(platform.db, work, null, {});
      setCreating(false);
      refresh();
      navigate(`/resumes/edit?resume_id=${saved.id}`);
    } catch {
      message.error(V3.lite_create_failed);
    } finally {
      setBusy(false);
    }
  };

  const duplicate = async (row: Row) => {
    try {
      const full = await fetchResumeRow(platform.db, row.id);
      if (!full) return;
      const loaded = workFromRow(full);
      const copy = clone(loaded.work);
      copy.title = `${row.title} ${V3.lite_duplicate}`.trim();
      await createResume(platform.db, copy, full.job_id, loaded.formatConfig);
      message.success(V3.lite_resume_duplicated);
      await load();
    } catch {
      message.error(V3.lite_duplicate_failed);
    }
  };

  const commitRename = async () => {
    if (!renaming) return;
    const title = renameText.trim();
    if (!title) return;
    try {
      await platform.db.mutate(async (tx) => {
        await tx.run(
          "UPDATE resume_record SET title = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
          [title, new Date().toISOString().slice(0, 19).replace("T", " "), renaming.id],
        );
      });
      setRenaming(null);
      message.success(V3.lite_resume_renamed);
      await load();
    } catch {
      message.error(V3.lite_rename_failed);
    }
  };

  const remove = async (row: Row) => {
    try {
      await platform.db.mutate(async (tx) => {
        await tx.run("DELETE FROM resume_version WHERE resume_id = ?", [row.id]);
        await tx.run("DELETE FROM resume_record WHERE id = ?", [row.id]);
      });
      message.success(V3.lite_resume_deleted);
      await load();
    } catch {
      message.error(V3.lite_delete_failed);
    }
  };

  const templates = TEMPLATE_KEYS.map((key) => templateName(key));
  const openCreate = () => {
    setNewName("");
    setCreating(true);
  };
  const confirmRemove = (row: Row) =>
    modal.confirm({
      title: V3.lite_delete_resume_title,
      content: V3.lite_delete_resume_body,
      okText: V3.lite_confirm_delete_resume,
      cancelText: V3.lite_cancel,
      okButtonProps: { danger: true },
      onOk: () => remove(row),
    });

  return (
    <>
      <Heading
        title={V3.s_1106f0c7}
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            {V3.lite_new_resume_title}
          </Button>
        }
      />
      <div className="row wrap cvfilters">
        <Query v={q} set={setQ} hint={V3.lite_search_resume_ph} />
        <Pick list={[V3.lite_all_templates, ...templates]} value={kind} onChange={setKind} />
        <Pick
          list={[V3.lite_sort_updated, V3.lite_sort_title_label]}
          value={sort}
          onChange={setSort}
        />
      </div>
      {loading ? (
        <div className="v3-loading">{V3.s_300ee3de}</div>
      ) : visible.length === 0 ? (
        <Blank title={V3.lite_resumes_blank}>
          <Button onClick={openCreate}>{V3.lite_new_resume}</Button>
        </Blank>
      ) : (
        <div className="cvgrid">
          {visible.map((row) => {
            const work = works[row.id];
            return (
              <Panel cls="cvtile" key={row.id}>
                <div
                  className="cover"
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(`/resumes/preview?resume_id=${row.id}`)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") navigate(`/resumes/preview?resume_id=${row.id}`);
                  }}
                >
                  <div>{work ? <CoverPaper work={work} /> : null}</div>
                </div>
                <div className="lp">
                  <b>{row.title}</b>
                  <small>
                    {templateName(row.template)} · {shortTime(row.updated_at)}
                  </small>
                  <div className="row wrap">
                    <LinkBtn onClick={() => navigate(`/resumes/edit?resume_id=${row.id}`)}>
                      {V3.lite_edit}
                    </LinkBtn>
                    <LinkBtn onClick={() => navigate(`/resumes/preview?resume_id=${row.id}`)}>
                      {V3.lite_preview}
                    </LinkBtn>
                    <More
                      items={[
                        [
                          V3.lite_rename,
                          () => {
                            setRenaming(row);
                            setRenameText(row.title);
                          },
                        ],
                        [V3.lite_duplicate_resume, () => void duplicate(row)],
                      ]}
                    />
                    <div className="stretch" />
                    <LinkBtn danger onClick={() => confirmRemove(row)}>
                      {V3.lite_delete}
                    </LinkBtn>
                  </div>
                </div>
              </Panel>
            );
          })}
        </div>
      )}

      <Modal
        open={creating}
        title={V3.lite_new_resume_title}
        onCancel={() => setCreating(false)}
        mask={{ closable: false }}
        width={680}
        footer={
          <Button
            type="primary"
            loading={busy || undefined}
            onClick={() => void openNew(null, newName)}
          >
            {V3.lite_create_blank_resume}
          </Button>
        }
      >
        <div className="stack compact">
          <Input
            aria-label={V3.s_95b3e453}
            placeholder={V3.s_95b3e453}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <div className="tpls">
            {TEMPLATE_KEYS.map((key) => (
              <Button
                key={key}
                onClick={() => void openNew(key, newName)}
                disabled={busy || undefined}
              >
                <div
                  className="mini"
                  style={
                    {
                      "--t": TEMPLATE_COLOR[Math.max(0, TEMPLATE_ORDER.indexOf(key))],
                    } as CSSProperties
                  }
                >
                  <b>{V3.s_be4c2616}</b>
                  <i />
                  <i />
                  <i />
                </div>
                {templateName(key)}
              </Button>
            ))}
          </div>
        </div>
      </Modal>

      <Modal
        open={renaming != null}
        title={V3.lite_rename}
        onCancel={() => setRenaming(null)}
        onOk={() => void commitRename()}
        okText={V3.lite_rename}
        cancelText={V3.lite_cancel}
        okButtonProps={{ disabled: !renameText.trim() || undefined }}
      >
        <Input
          aria-label={V3.lite_rename}
          placeholder={V3.lite_rename_ph}
          value={renameText}
          onChange={(e) => setRenameText(e.target.value)}
          onPressEnter={() => void commitRename()}
        />
      </Modal>
    </>
  );
}
