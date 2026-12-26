; Lets Windows list Nido among the programs that can open `mailto:` links and `.eml` files, so the
; person can choose it in Settings > Default apps. Windows does not let an installer make itself the default.
; The keys go under SHCTX: HKCU for the per-user install (the one we make), HKLM otherwise.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\Nido.Url.mailto" "" "Nido mailto link"
  WriteRegStr SHCTX "Software\Classes\Nido.Url.mailto" "URL Protocol" ""
  WriteRegStr SHCTX "Software\Classes\Nido.Url.mailto\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\Classes\Nido.Url.mailto\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\Nido.File.eml" "" "Email message"
  WriteRegStr SHCTX "Software\Classes\Nido.File.eml\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\Classes\Nido.File.eml\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\.eml\OpenWithProgids" "Nido.File.eml" ""
  WriteRegStr SHCTX "Software\Nido\Capabilities" "ApplicationName" "Nido"
  WriteRegStr SHCTX "Software\Nido\Capabilities" "ApplicationDescription" "Nido, an email client"
  WriteRegStr SHCTX "Software\Nido\Capabilities\URLAssociations" "mailto" "Nido.Url.mailto"
  WriteRegStr SHCTX "Software\Nido\Capabilities\FileAssociations" ".eml" "Nido.File.eml"
  WriteRegStr SHCTX "Software\RegisteredApplications" "Nido" "Software\Nido\Capabilities"
  ; Tell Windows that the associations changed (SHCNE_ASSOCCHANGED).
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue SHCTX "Software\RegisteredApplications" "Nido"
  DeleteRegKey SHCTX "Software\Nido\Capabilities"
  DeleteRegKey SHCTX "Software\Classes\Nido.Url.mailto"
  ; Only what is ours: the key belongs to every program that opens these files.
  DeleteRegValue SHCTX "Software\Classes\.eml\OpenWithProgids" "Nido.File.eml"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.eml\OpenWithProgids"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.eml"
  DeleteRegKey SHCTX "Software\Classes\Nido.File.eml"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
