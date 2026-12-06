// SPDX-License-Identifier: Apache-2.0
"use strict";

// Automatic updates intentionally keep /S --force-run. The Electron window exits
// before NSIS replaces files, so the installer itself must own the visible wait UI.
// These checks pin the show/hide contract without installing anything.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { test } = require("node:test");

const NSIS = path.join(__dirname, "../nsis");
const RESCUE_PATH = path.join(NSIS, "legacy-data-rescue.nsh");
const WAIT_PATH = path.join(NSIS, "update-wait-banner.nsh");
const WIZARD_PATH = path.join(NSIS, "wizard.nsh");

function read(file) {
  return fs.readFileSync(file, "utf8");
}

function code(source) {
  return source
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .join("\n");
}

function macroBody(source, name) {
  const at = source.indexOf(`!macro ${name}`);
  assert.ok(at >= 0, `${name} must exist`);
  const end = source.indexOf("!macroend", at);
  assert.ok(end > at, `${name} must be closed`);
  return source.slice(at, end);
}

const rescue = code(read(RESCUE_PATH));
const wait = code(read(WAIT_PATH));
const wizard = read(WIZARD_PATH);

test("the installer includes the wait window and shows it before waiting for app exit", () => {
  assert.ok(rescue.includes('!include "${__FILEDIR__}\\update-wait-banner.nsh"'));
  const init = macroBody(rescue, "customInit");
  const logAt = init.indexOf("!insertmacro RF_LOG_ENV");
  const showAt = init.indexOf("!insertmacro RF_UPDATE_WAIT_SHOW");
  const waitAt = init.indexOf('!insertmacro RF_WAIT_APP_EXIT_SOFT "preinstall_"');
  assert.ok(logAt >= 0 && showAt > logAt, "RFSilent and the log must be initialized first");
  assert.ok(waitAt > showAt, "the notice must cover app-exit waiting and every later install stage");
});

test("only the automatic update command shows the native window", () => {
  const show = macroBody(wait, "RF_UPDATE_WAIT_SHOW");
  const silentAt = show.indexOf('${If} $RFSilent == "1"');
  const forceRunAt = show.indexOf('${GetOptions} $CMDLINE "--force-run" $R0');
  const bannerAt = show.indexOf("Banner::show");
  assert.ok(silentAt >= 0 && forceRunAt > silentAt && bannerAt > forceRunAt);
  assert.strictEqual((wait.match(/Banner::show/g) || []).length, 1, "there must be only one show gate");
  assert.doesNotMatch(wait, /powershell|cmd\.exe/i, "no console helper may return");
});

test("the window is visible, topmost and uses the existing bilingual string table", () => {
  const show = macroBody(wait, "RF_UPDATE_WAIT_SHOW");
  assert.ok(show.includes('Banner::show /NOUNLOAD /set 76 "$(RF_UPDATE_WAIT_TITLE)" "$(RF_UPDATE_WAIT_MESSAGE)"'));
  assert.ok(show.includes("Banner::getWindow /NOUNLOAD"));
  assert.ok(show.includes("Pop $R0"));
  assert.ok(show.includes("System::Call 'user32::SetWindowPos(i $R0, i -1, i 0, i 0, i 0, i 0, i 0x0013)'"));
  assert.match(
    wizard,
    /!insertmacro RF_STR RF_UPDATE_WAIT_TITLE \\\r?\n\s*"正在安装更新" \\\r?\n\s*"Installing update"/,
  );
  const message = wizard.match(
    /!insertmacro RF_STR RF_UPDATE_WAIT_MESSAGE \\\r?\n\s*"([^"]+)" \\\r?\n\s*"([^"]+)"/,
  );
  assert.ok(message, "RF_UPDATE_WAIT_MESSAGE must stay bilingual");
  // Banner is a fixed 257x74 px window: longer copy is clipped mid-character.
  assert.ok([...message[1]].length <= 12, "the Chinese detail line must fit the fixed banner width");
  assert.ok(message[2].length <= 30, "the English detail line must fit the fixed banner width");
});

test("normal completion closes the window after the app launch request", () => {
  const install = macroBody(rescue, "customInstall");
  const launchAt = install.indexOf('Exec \'"$R0"\'');
  const hideAt = install.indexOf("!insertmacro RF_UPDATE_WAIT_HIDE");
  assert.ok(launchAt >= 0 && hideAt > launchAt, "hide must not recreate the pre-launch feedback gap");

  const hide = macroBody(wait, "RF_UPDATE_WAIT_HIDE");
  assert.ok(hide.includes('${If} $RFUpdateWaitVisible == "1"'), "manual installs must not touch Banner");
  assert.strictEqual((hide.match(/Banner::destroy/g) || []).length, 1);
  assert.ok(hide.indexOf('StrCpy $RFUpdateWaitVisible "0"') > hide.indexOf("Banner::destroy"));
});

test("the new NSIS module stays ASCII and LF-only", () => {
  const bytes = fs.readFileSync(WAIT_PATH);
  assert.ok([...bytes].every((byte) => byte <= 0x7f), "ASCII avoids NSIS codepage-dependent UI text");
  assert.ok(!bytes.includes(0x0d), "the module must use LF line endings");
});
