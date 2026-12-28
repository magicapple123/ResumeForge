// SPDX-License-Identifier: Apache-2.0
/** Profile library: edits the 13 built-in sections and saves only the changed entries of a section. */
import { Alert, App, Select, Tag } from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useI18n } from "../../../i18n/i18nContext";
import {
  PROFILE_SECTION_BY_KEY,
  PROFILE_SECTIONS,
  type ProfileSectionContract,
} from "../../core/contract";
import { useBrowserPlatform } from "../../platform/context";
import { errorText } from "../../ui/errorText";
import PageHeader from "../../ui/PageHeader";
import ProfileSectionCard from "./ProfileSectionCard";
import {
  buildSectionDrafts,
  countDirtyDrafts,
  isDraftDirty,
  newDraft,
  profileDeepLink,
  sectionFromHash,
  totalFilledFields,
  withoutKey,
  type EntryDraft,
  type SectionFailure,
} from "./profileModel";
import {
  deleteProfileEntry,
  listProfileEntries,
  saveProfileEntries,
  type ProfileEntryRecord,
} from "./repository";
import "./profile.css";

type LoadState = { status: "loading" } | { status: "ready" } | { status: "error"; error: unknown };

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function revealSection(sectionKey: string, focusHeading = false): void {
  if (typeof document === "undefined") return;
  const section = document.getElementById(`profile-section-${sectionKey}`);
  if (!section) return;
  if (typeof section.scrollIntoView === "function") {
    section.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "start",
    });
  }
  if (focusHeading)
    document.getElementById(`profile-section-title-${sectionKey}`)?.focus({ preventScroll: true });
}

function replaceSectionHash(sectionKey: string): void {
  if (typeof window === "undefined" || typeof window.history?.replaceState !== "function") return;
  try {
    const { pathname, search } = window.location;
    // Manual navigation drops a search-result deep link so a refresh does not jump back to it.
    const params = new URLSearchParams(search);
    params.delete("section");
    params.delete("entry");
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${pathname}${query ? `?${query}` : ""}#profile-section-${sectionKey}`,
    );
  } catch {
    // Updating the hash is a convenience; scrolling and editing still work without it.
  }
}

function findEntryElement(entryId: string, sectionKey?: string): HTMLElement | null {
  if (typeof document === "undefined") return null;
  for (const element of document.querySelectorAll<HTMLElement>("[data-entry-id]")) {
    if (element.dataset.entryId !== entryId) continue;
    if (sectionKey && element.dataset.section !== sectionKey) continue;
    return element;
  }
  return null;
}

/** Search links may carry an entry id: land on that entry card; otherwise land on the section heading. */
function revealTarget(sectionKey: string, entryId: string | null): void {
  if (entryId) {
    const entry = findEntryElement(entryId, sectionKey);
    if (entry) {
      if (typeof entry.scrollIntoView === "function") {
        entry.scrollIntoView({
          behavior: prefersReducedMotion() ? "auto" : "smooth",
          block: "start",
        });
      }
      entry.focus({ preventScroll: true });
      return;
    }
  }
  revealSection(sectionKey, true);
}

function sectionName(sectionKey: string): string {
  return PROFILE_SECTION_BY_KEY.get(sectionKey)?.name ?? sectionKey;
}

export default function ProfilePage() {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message } = App.useApp();
  const draftCounter = useRef(0);
  const operationRef = useRef(false);
  const saveToken = useRef(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [loadState, setLoadState] = useState<LoadState>({ status: "loading" });
  const [draftsBySection, setDraftsBySection] = useState<Record<string, EntryDraft[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [failures, setFailures] = useState<Record<string, SectionFailure>>({});
  const [lastSaved, setLastSaved] = useState<{ sectionKey: string; token: number } | null>(null);
  const [activeSection, setActiveSection] = useState("");
  const [focusDraftKey, setFocusDraftKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadState({ status: "loading" });
    setFailures({});
    setLastSaved(null);
    void (async () => {
      try {
        const records = await listProfileEntries(platform.db);
        if (cancelled) return;
        draftCounter.current = 0;
        setDraftsBySection(buildSectionDrafts(records, () => `draft-${++draftCounter.current}`));
        setLoadState({ status: "ready" });
      } catch (error) {
        if (!cancelled) setLoadState({ status: "error", error });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform.db, reloadKey]);

  // Deep link: /profile#profile-section-<sectionKey>. Sections mount after the async load, so the
  // browser's own hash jump may run too early; scroll/focus once the records are rendered.
  useEffect(() => {
    if (loadState.status !== "ready") return;
    let timer: number | undefined;
    const link = profileDeepLink(window.location.search, window.location.hash);
    const fallbackEntry = link.sectionKey
      ? null
      : link.entryId
        ? findEntryElement(link.entryId)
        : null;
    const targetSection = link.sectionKey ?? fallbackEntry?.dataset.section ?? null;
    if (targetSection) {
      setActiveSection(targetSection);
      timer = window.setTimeout(() => revealTarget(targetSection, link.entryId), 0);
    }
    const onHashChange = () => {
      const key = sectionFromHash(window.location.hash);
      if (!key) return;
      setActiveSection(key);
      revealSection(key, false);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener("hashchange", onHashChange);
    };
  }, [loadState.status]);

  // After adding a new entry, move keyboard focus into its first field (the add button may unmount).
  useEffect(() => {
    if (!focusDraftKey) return;
    const entry = document.querySelector<HTMLElement>(`[data-entry-key="${focusDraftKey}"]`);
    entry
      ?.querySelector<HTMLElement>("input:not([type='file']), textarea, [role='combobox']")
      ?.focus();
  }, [focusDraftKey]);

  const totalFilled = useMemo(() => totalFilledFields(draftsBySection), [draftsBySection]);
  const dirtyCount = useMemo(() => countDirtyDrafts(draftsBySection), [draftsBySection]);

  const handleUpdateField = (
    sectionKey: string,
    draftKey: string,
    fieldId: string,
    value: string,
  ) => {
    setLastSaved(null);
    setDraftsBySection((previous) => ({
      ...previous,
      [sectionKey]: (previous[sectionKey] ?? []).map((draft) =>
        draft.key === draftKey
          ? { ...draft, values: { ...draft.values, [fieldId]: value } }
          : draft,
      ),
    }));
  };

  const handleAdd = (sectionKey: string) => {
    if (!PROFILE_SECTION_BY_KEY.has(sectionKey)) return;
    setLastSaved(null);
    const key = `draft-${++draftCounter.current}`;
    setDraftsBySection((previous) => ({
      ...previous,
      [sectionKey]: [...(previous[sectionKey] ?? []), newDraft(sectionKey, key)],
    }));
    setFocusDraftKey(key);
  };

  const handleRemoveDraft = (sectionKey: string, draftKey: string) => {
    setLastSaved(null);
    setFailures((previous) => withoutKey(previous, sectionKey));
    setDraftsBySection((previous) => ({
      ...previous,
      [sectionKey]: (previous[sectionKey] ?? []).filter((draft) => draft.key !== draftKey),
    }));
  };

  const handleSave = async (sectionKey: string) => {
    const section = PROFILE_SECTION_BY_KEY.get(sectionKey);
    if (!section || operationRef.current) return;
    const changed = (draftsBySection[sectionKey] ?? []).filter(isDraftDirty);
    if (changed.length === 0) {
      // Reverting every edit leaves nothing to retry; drop a stale failure instead of keeping it forever.
      setFailures((previous) => withoutKey(previous, sectionKey));
      return;
    }
    operationRef.current = true;
    setBusy(`save:${sectionKey}`);
    setLastSaved(null);
    setFailures((previous) => withoutKey(previous, sectionKey));
    try {
      const saved = await saveProfileEntries(
        platform.db,
        sectionKey,
        changed.map((draft) => ({ entryId: draft.entryId, values: draft.values })),
      );
      const savedByKey = new Map<string, ProfileEntryRecord>();
      changed.forEach((draft, index) => {
        const record = saved[index];
        if (record) savedByKey.set(draft.key, record);
      });
      setDraftsBySection((previous) => ({
        ...previous,
        [sectionKey]: (previous[sectionKey] ?? []).map((draft) => {
          const record = savedByKey.get(draft.key);
          if (!record) return draft;
          return {
            ...draft,
            entryId: record.entryId,
            sortOrder: record.sortOrder,
            values: record.values,
            baseline: { ...record.values },
            updatedAt: record.updatedAt,
          };
        }),
      }));
      setLastSaved({ sectionKey, token: ++saveToken.current });
      message.success(t("browserProfile.toast.saved", { section: section.name }));
    } catch (error) {
      // Drafts stay dirty and the success banner stays hidden; only a resolved save counts.
      setFailures((previous) => ({ ...previous, [sectionKey]: { kind: "save", error } }));
      message.error(t("browserProfile.error.saveTitle", { section: section.name }));
      revealSection(sectionKey);
    } finally {
      operationRef.current = false;
      setBusy(null);
    }
  };

  const handleDelete = async (sectionKey: string, entryId: string) => {
    const section = PROFILE_SECTION_BY_KEY.get(sectionKey);
    if (!section || operationRef.current) return;
    operationRef.current = true;
    setBusy(`delete:${entryId}`);
    setLastSaved(null);
    setFailures((previous) => withoutKey(previous, sectionKey));
    try {
      await deleteProfileEntry(platform.db, sectionKey, entryId);
      setDraftsBySection((previous) => ({
        ...previous,
        [sectionKey]: (previous[sectionKey] ?? []).filter((draft) => draft.entryId !== entryId),
      }));
      message.success(t("browserProfile.toast.deleted", { section: section.name }));
      revealSection(sectionKey, true);
    } catch (error) {
      setFailures((previous) => ({
        ...previous,
        [sectionKey]: { kind: "delete", entryId, error },
      }));
      message.error(t("browserProfile.error.deleteTitle", { section: section.name }));
      revealSection(sectionKey);
    } finally {
      operationRef.current = false;
      setBusy(null);
    }
  };

  const handleRetry = (sectionKey: string) => {
    const failure = failures[sectionKey];
    if (!failure) return;
    if (failure.kind === "delete" && failure.entryId)
      void handleDelete(sectionKey, failure.entryId);
    else void handleSave(sectionKey);
  };

  const handleNavJump = (sectionKey: string) => {
    if (!PROFILE_SECTION_BY_KEY.has(sectionKey)) return;
    setActiveSection(sectionKey);
    replaceSectionHash(sectionKey);
    revealSection(sectionKey, true);
  };

  if (loadState.status === "loading") {
    return (
      <div className="bp-page profile-page" data-testid="profile-page">
        <PageHeader
          title={t("browserProfile.title")}
          description={t("browserProfile.description")}
        />
        <div data-testid="profile-loading">
          <LoadingBlock tip={t("browserProfile.loading")} minHeight={240} />
        </div>
      </div>
    );
  }

  if (loadState.status === "error") {
    return (
      <div className="bp-page profile-page" data-testid="profile-page">
        <PageHeader
          title={t("browserProfile.title")}
          description={t("browserProfile.description")}
        />
        <div data-testid="profile-error">
          <ErrorState
            description={
              <div className="profile-error-body">
                <p className="profile-error-title">{t("browserProfile.error.loadTitle")}</p>
                <p className="profile-error-detail">{errorText(t, loadState.error)}</p>
              </div>
            }
            onRetry={() => setReloadKey((value) => value + 1)}
            retryLabel={t("browserProfile.error.retryLoad")}
          />
        </div>
      </div>
    );
  }

  const deletingEntryId = busy?.startsWith("delete:") ? busy.slice("delete:".length) : null;
  const mobileOptions = PROFILE_SECTIONS.map((section) => ({
    value: section.key,
    label: section.name,
  }));

  return (
    <div className="bp-page profile-page" data-testid="profile-page">
      <PageHeader
        title={t("browserProfile.title")}
        description={t("browserProfile.description")}
        extra={
          <div className="profile-head-meta">
            <Tag color="blue" data-testid="profile-filled-count">
              {t("browserProfile.header.filled", { count: totalFilled })}
            </Tag>
            {dirtyCount > 0 ? (
              <Tag color="gold" data-testid="profile-unsaved-count">
                {t("browserProfile.header.unsaved", { count: dirtyCount })}
              </Tag>
            ) : null}
          </div>
        }
      />

      {lastSaved ? (
        <Alert
          key={lastSaved.token}
          type="success"
          showIcon
          closable
          title={t("browserProfile.save.successTitle")}
          description={t("browserProfile.save.successDetail", {
            section: sectionName(lastSaved.sectionKey),
          })}
          data-testid="profile-saved"
        />
      ) : null}
      {totalFilled === 0 ? (
        <Alert
          type="info"
          showIcon
          title={t("browserProfile.notice.empty")}
          data-testid="profile-empty"
        />
      ) : null}
      <Alert
        type="info"
        showIcon
        title={t("browserProfile.notice.custom")}
        data-testid="profile-custom-notice"
      />

      <div className="profile-layout">
        <aside className="bp-card profile-nav" data-testid="profile-nav">
          <nav aria-label={t("browserProfile.nav.label")}>
            <h2 className="profile-nav-title">{t("browserProfile.nav.title")}</h2>
            <ul className="profile-nav-list">
              {PROFILE_SECTIONS.map((section) => (
                <li key={section.key}>
                  <a
                    className="profile-nav-link"
                    href={`#profile-section-${section.key}`}
                    aria-current={activeSection === section.key ? "location" : undefined}
                    data-testid={`profile-nav-${section.key}`}
                    onClick={(event) => {
                      if (
                        event.metaKey ||
                        event.ctrlKey ||
                        event.shiftKey ||
                        event.altKey ||
                        event.button !== 0
                      ) {
                        return;
                      }
                      event.preventDefault();
                      handleNavJump(section.key);
                    }}
                  >
                    {section.name}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </aside>

        <div className="bp-card profile-mobile-nav">
          <label className="profile-nav-title" htmlFor="profile-section-select">
            {t("browserProfile.nav.mobileLabel")}
          </label>
          <Select
            id="profile-section-select"
            className="profile-mobile-select"
            data-testid="profile-nav-mobile"
            size="large"
            value={activeSection || undefined}
            placeholder={t("browserProfile.nav.mobilePlaceholder")}
            aria-label={t("browserProfile.nav.mobileAria")}
            options={mobileOptions}
            onChange={handleNavJump}
          />
        </div>

        <div className="profile-sections">
          {PROFILE_SECTIONS.map((section: ProfileSectionContract) => (
            <ProfileSectionCard
              key={section.key}
              section={section}
              drafts={draftsBySection[section.key] ?? []}
              busy={busy !== null}
              saving={busy === `save:${section.key}`}
              deletingEntryId={deletingEntryId}
              failure={failures[section.key] ?? null}
              onUpdateField={handleUpdateField}
              onAdd={handleAdd}
              onRemoveDraft={handleRemoveDraft}
              onDeleteEntry={(key, entryId) => void handleDelete(key, entryId)}
              onSave={(key) => void handleSave(key)}
              onRetry={handleRetry}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
