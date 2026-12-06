# SPDX-License-Identifier: Apache-2.0
# A small native waiting window for automatic updates. The main Electron window
# has already closed, while /S intentionally suppresses the NSIS wizard itself.
# Banner belongs to the installer process, so no helper process or console is needed.

Var /GLOBAL RFUpdateWaitVisible

!macro RF_UPDATE_WAIT_SHOW
  StrCpy $RFUpdateWaitVisible "0"
  ${If} $RFSilent == "1"
    # --force-run distinguishes the in-app updater from a manual /S install.
    ${GetOptions} $CMDLINE "--force-run" $R0
    ${IfNot} ${Errors}
      # The first string is the bold headline, the second is the detail line.
      # Banner keeps a fixed 257x74 px window, so both strings must stay short
      # enough to render without clipping; /set only selects the two-line form.
      Banner::show /NOUNLOAD /set 76 "$(RF_UPDATE_WAIT_TITLE)" "$(RF_UPDATE_WAIT_MESSAGE)"
      StrCpy $RFUpdateWaitVisible "1"

      Banner::getWindow /NOUNLOAD
      Pop $R0
      # SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE; HWND_TOPMOST = -1.
      # SetWindowPos is used instead of NSD_AddExStyle: the latter did not set
      # WS_EX_TOPMOST in the runtime probe on the packaged NSIS toolchain.
      ${If} $R0 != "error"
      ${AndIf} $R0 != "0"
        System::Call 'user32::SetWindowPos(i $R0, i -1, i 0, i 0, i 0, i 0, i 0x0013)'
      ${EndIf}
      !insertmacro RF_LOG "update wait window shown"
    ${EndIf}
  ${EndIf}
!macroend

!macro RF_UPDATE_WAIT_HIDE
  ${If} $RFUpdateWaitVisible == "1"
    Banner::destroy
    StrCpy $RFUpdateWaitVisible "0"
    !insertmacro RF_LOG "update wait window closed"
  ${EndIf}
!macroend
