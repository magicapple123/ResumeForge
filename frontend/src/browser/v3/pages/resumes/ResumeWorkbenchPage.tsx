// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Resume workbench page: renders the frame, toolbar, columns and dialogs from useWorkbench(). */
import { CloseOutlined, MoreOutlined, RedoOutlined, UndoOutlined } from "@ant-design/icons";
import { Button, Dropdown, Modal, Segmented } from "antd";
import WorkbenchColumnsBody from "../../../../features/resume/editor/WorkbenchColumnsBody";
import WorkbenchModalFrame from "../../../../features/resume/editor/WorkbenchModalFrame";
import { Ico } from "../../ui/primitives";
import ConflictModal from "./ConflictModal";
import LegacyResumeEditor from "./LegacyResumeEditor";
import ResumeCanvas from "./ResumeCanvas";
import WorkbenchContent from "./WorkbenchContent";
import WorkbenchParams from "./WorkbenchParams";
import WorkbenchSheets from "./WorkbenchSheets";
import { contactText, headerText } from "./workbenchDoc";
import { useWorkbench } from "./useWorkbench";

export default function ResumeWorkbenchPage() {
  const {
    platform,
    db,
    message,
    navigate,
    preview,
    tabParam,
    wide,
    dual,
    small,
    columns,
    loading,
    loadError,
    legacy,
    work,
    saved,
    recordId,
    jobId,
    selected,
    pane,
    sheet,
    full,
    past,
    future,
    saving,
    printSignal,
    versions,
    versionChoice,
    setVersionChoice,
    fillIds,
    setFillIds,
    custom,
    setCustom,
    pendingDraft,
    setPendingDraft,
    conflict,
    setConflict,
    dirty,
    draftKey,
    profileChecked,
    setRecordIdState,
    setRevisionState,
    setSavedState,
    setWorkState,
    setPast,
    setFuture,
    setPages,
    setSheet,
    setPane,
    setFull,
    setLegacy,
    recordIdRef,
    savedRef,
    revisionRef,
    loadedIdRef,
    allowNavRef,
    applyWork,
    undo,
    redo,
    save,
    navigateAway,
    leave,
    discard,
    cancelEdits,
    restoreVersion,
    openAddCustom,
    fillSource,
    fillItems,
    applyFill,
    doExport,
    checks,
    api,
    choose,
    blocker,
  } = useWorkbench();
  void setVersionChoice;

  if (loadError) {
    return (
      <div className="v3-loading" style={{ flexDirection: "column", gap: 12 }}>
        <span>{V3.s_888d6709}</span>
        <Button onClick={() => navigateAway("/resumes")}>{V3.s_98477939}</Button>
      </div>
    );
  }
  if (loading || !work || !api) return <div className="v3-loading">{V3.s_300ee3de}</div>;
  if (legacy)
    return <LegacyResumeEditor record={legacy} onClose={() => navigateAway("/resumes")} />;

  const exists = saved != null;
  const menu = [
    V3.s_40ffb348,
    V3.s_989d1aff,
    V3.s_3da664ff,
    V3.s_d929ad84,
    V3.s_248e5b0d,
    V3.s_11eecf50,
  ].filter(
    (item) =>
      !(item === V3.s_11eecf50 && !dirty) &&
      !(item === V3.s_248e5b0d && !wide) &&
      (!(item === V3.s_40ffb348 || item === V3.s_989d1aff) || small),
  );
  const canvas = full || dual || pane === V3.s_de61aa8e;
  const inspect = !full && (wide || pane === V3.s_d90faa95);
  const content = !full && (wide || pane === V3.s_163aec91);

  const toolbar = (
    <div className="resume-wb-actionbar workactions">
      <b tabIndex={-1} className="resume-wb-actionbar-title">
        {preview ? V3.s_0e608d74 : V3.s_87534181}
      </b>
      {!small ? <span className="resume-wb-actionbar-name">{work.title}</span> : null}
      <div className="stretch" />
      {!preview ? (
        <>
          {wide ? (
            <Button
              type="text"
              onClick={() => {
                setFull(!full);
                setPane(!full ? V3.s_de61aa8e : V3.s_163aec91);
              }}
            >
              {full ? V3.s_40c16624 : V3.s_38cac2da}
            </Button>
          ) : null}
          {dirty ? (
            <span className="changehint">{small ? V3.s_f6f46d6c : V3.s_4123f1fa}</span>
          ) : null}
          <Ico title={V3.s_9fcefd8d} disabled={!past.length || undefined} onClick={undo}>
            <UndoOutlined />
          </Ico>
          <Ico title={V3.s_1238f0d3} disabled={!future.length || undefined} onClick={redo}>
            <RedoOutlined />
          </Ico>
          {!small ? (
            <>
              <Button onClick={() => setSheet(V3.s_40ffb348)}>{V3.s_40ffb348}</Button>
              <Button onClick={() => setSheet(V3.s_989d1aff)}>{V3.s_989d1aff}</Button>
            </>
          ) : null}
          <Dropdown
            trigger={["click"]}
            menu={{
              items: menu.map((key) => ({ key, label: key })),
              onClick: ({ key }) => {
                if (key === V3.s_248e5b0d) columns.reset();
                else if (key === V3.s_3da664ff) {
                  setFillIds([]);
                  setSheet(key);
                } else setSheet(key);
              },
            }}
          >
            <Button aria-label={V3.s_ea952761} type="text" icon={<MoreOutlined />} />
          </Dropdown>
          <Button
            type="primary"
            disabled={(exists && !dirty) || saving || undefined}
            loading={saving || undefined}
            onClick={() => void save(false)}
          >
            {small ? V3.s_fadf24db : exists ? V3.s_60b4ae90 : V3.s_8ddb77b3}
          </Button>
        </>
      ) : (
        <Button
          type="primary"
          onClick={() =>
            navigate(recordId ? `/resumes/edit?resume_id=${recordId}` : "/resumes/edit?new=1")
          }
        >
          {small ? V3.s_a7f814c0 : V3.s_87534181}
        </Button>
      )}
      <Button onClick={() => setSheet(V3.s_18889679)}>{V3.s_18889679}</Button>
      <Ico title={V3.s_6c14bd7f} onClick={leave}>
        <CloseOutlined />
      </Ico>
    </div>
  );

  return (
    <WorkbenchModalFrame open title={toolbar} onCancel={leave}>
      <div className={"wbsurface " + (wide ? "triple" : dual ? "pair" : "solo")}>
        {!preview && !wide ? (
          <div className="wbswitch">
            <Segmented
              block
              options={[V3.s_163aec91, V3.s_d90faa95, V3.s_de61aa8e]}
              value={full ? V3.s_de61aa8e : pane}
              onChange={(value) => {
                const v = String(value);
                setFull(v === V3.s_de61aa8e);
                setPane(v);
              }}
            />
          </div>
        ) : null}
        <WorkbenchColumnsBody
          bodyRef={columns.containerRef}
          columns={columns}
          hasSettings
          editorEnabled
          showParamsColumn={inspect}
          showEditorColumn={content}
          paramsColumn={<WorkbenchParams api={api} />}
          editorColumn={<WorkbenchContent api={api} />}
        >
          {canvas ? (
            <ResumeCanvas
              work={work}
              selected={preview ? null : selected}
              choose={choose}
              initiallyReading={tabParam === V3.s_3eac2277}
              onCount={setPages}
              printSignal={printSignal}
            />
          ) : null}
        </WorkbenchColumnsBody>
      </div>
      <WorkbenchSheets
        sheet={sheet}
        api={api}
        checks={checks}
        versions={versions}
        versionChoice={versionChoice}
        setVersionChoice={setVersionChoice}
        fillIds={fillIds}
        setFillIds={setFillIds}
        custom={custom}
        setCustom={setCustom}
        fillSourceEmpty={!profileChecked}
        fillSourceHead={
          fillSource
            ? V3.t_2ed4881c(headerText(fillSource.doc, "name"), contactText(fillSource.doc))
            : ""
        }
        fillSourceItems={fillItems}
        onClose={() => {
          if (blocker.state === "blocked") blocker.reset();
          setSheet("");
        }}
        onDiscard={discard}
        onCancelEdits={cancelEdits}
        onSaveExit={() => void save(true)}
        onAddCustom={openAddCustom}
        onApplyFill={applyFill}
        onRestoreVersion={restoreVersion}
        onExport={doExport}
      />
      {pendingDraft ? (
        <Modal
          open
          title={V3.s_3f72cfab}
          onCancel={() => {
            void platform.prefs.remove(draftKey);
            setPendingDraft(null);
          }}
          footer={[
            <Button
              key="drop"
              danger
              onClick={() => {
                void platform.prefs.remove(draftKey);
                setPendingDraft(null);
              }}
            >
              {V3.s_c3fa3179}
            </Button>,
            <Button
              key="restore"
              type="primary"
              onClick={() => {
                const draft = pendingDraft;
                setPendingDraft(null);
                applyWork(draft.work, V3.s_fb05c260);
                if (draft.baseRevision !== revisionRef.current) {
                  message.warning(V3.s_86b6190e);
                } else {
                  message.info(V3.s_d08e5da1);
                }
              }}
            >
              {V3.s_1e3a90de}
            </Button>,
          ]}
        >
          <div className="stack">
            <p>
              {V3.s_e0d6757e}
              {pendingDraft.savedAt.slice(0, 19).replace(V3.s_t_sep, " ")}
              {V3.s_91cbd837}
            </p>
            <p>{V3.s_7d7ec873}</p>
          </div>
        </Modal>
      ) : null}
      {conflict ? (
        <ConflictModal
          db={db}
          recordId={recordId}
          jobId={jobId}
          work={work}
          message={message}
          onReloaded={async (loaded) => {
            if (loaded.legacyRaw != null && recordIdRef.current) {
              setLegacy({
                id: recordIdRef.current,
                raw: loaded.legacyRaw,
                title: loaded.work.title,
                revision: loaded.revision,
              });
            } else {
              setWorkState(loaded.work);
              setSavedState(loaded.work);
              setRevisionState(loaded.revision);
              setPast([]);
              setFuture([]);
            }
            await platform.prefs.remove(draftKey);
            setConflict(false);
            setSheet("");
          }}
          onSavedCopy={async (id, copy, rev) => {
            setSavedState(copy);
            savedRef.current = copy;
            setRevisionState(rev);
            revisionRef.current = rev;
            setRecordIdState(id);
            recordIdRef.current = id;
            loadedIdRef.current = id;
            setConflict(false);
            setPast([]);
            setFuture([]);
            await platform.prefs.remove(draftKey);
            allowNavRef.current = true;
            navigate(`/resumes/edit?resume_id=${id}`, { replace: true });
          }}
          onClose={() => setConflict(false)}
        />
      ) : null}
    </WorkbenchModalFrame>
  );
}
