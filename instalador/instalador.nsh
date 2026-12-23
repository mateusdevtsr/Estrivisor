; Aparência do instalador do Windows (o electron-builder inclui este arquivo; veja "nsis" no package.json).
; Só muda cores, textos e quais páginas aparecem: a instalação em si continua sendo a do electron-builder.
!define MUI_BGCOLOR "0C0A0C"
!define MUI_TEXTCOLOR "F1F4F7"
!define EST_FUNDO 0x0C0A0C
!define EST_TEXTO 0xD5D9DE
!define EST_FRACO 0x8A919A

; Instala só para a pessoa, sem perguntar. Quem já tem o Estrivisor instalado para todos continua vendo a pergunta.
!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${if} $hasPerMachineInstallation == "0"
      StrCpy $isForceCurrentInstall "1"
    ${endif}
  !endif
!macroend

!ifndef BUILD_UNINSTALLER
  !define MUI_CUSTOMFUNCTION_GUIINIT estJanela

  !macro customHeader
    Function estJanela
      SetCtlColors $HWNDPARENT ${EST_TEXTO} ${EST_FUNDO}
      ; barra de título escura (Windows 10 2004 ou mais novo; nos outros não faz nada)
      System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)'
    FunctionEnd
  !macroend

  ; Limpa o rodapé (nome do programa, linhas e botão Voltar).
  !macro estRodape
    GetDlgItem $R9 $HWNDPARENT 1028
    ShowWindow $R9 0
    GetDlgItem $R9 $HWNDPARENT 1256
    ShowWindow $R9 0
    GetDlgItem $R9 $HWNDPARENT 1035
    ShowWindow $R9 0
    GetDlgItem $R9 $HWNDPARENT 1036
    ShowWindow $R9 0
    GetDlgItem $R9 $HWNDPARENT 1045
    ShowWindow $R9 0
    ; "Voltar" não leva a lugar nenhum aqui
    GetDlgItem $R9 $HWNDPARENT 3
    ShowWindow $R9 0
  !macroend

  !macro customPageAfterChangeDir
    !include StrContains.nsh
    ; ---- Pasta ----
    !insertmacro skipPageIfUpdated
    !define MUI_PAGE_HEADER_TEXT "Instalar o Estrivisor"
    !define MUI_PAGE_HEADER_SUBTEXT "Voz, chat e tela para a sua turma."
    !define MUI_DIRECTORYPAGE_TEXT_TOP "É só clicar em Instalar.$\r$\n$\r$\nSe quiser guardar em outro lugar, escolha a pasta abaixo."
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW estPasta
    !insertmacro MUI_PAGE_DIRECTORY
    Function estPasta
      !insertmacro estRodape
      SetCtlColors $mui.DirectoryPage ${EST_TEXTO} ${EST_FUNDO}
      SetCtlColors $mui.DirectoryPage.Text ${EST_TEXTO} ${EST_FUNDO}
      SetCtlColors $mui.DirectoryPage.Directory 0xFFFFFF 0x1B1D22
      SetCtlColors $mui.DirectoryPage.SpaceRequired ${EST_FRACO} ${EST_FUNDO}
      SetCtlColors $mui.DirectoryPage.SpaceAvailable ${EST_FRACO} ${EST_FUNDO}
      ShowWindow $mui.DirectoryPage.DirectoryBox 0
    FunctionEnd

    ; ---- Instalando ----
    ; A pasta escolhida sempre termina com o nome do app (senão a desinstalação apagaria a pasta inteira da pessoa).
    Function estAntesDeInstalar
      ${StrContains} $0 "${APP_FILENAME}" $INSTDIR
      ${If} $0 == ""
        StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
      ${EndIf}
    FunctionEnd
    !define MUI_PAGE_HEADER_TEXT "Instalando"
    !define MUI_PAGE_HEADER_SUBTEXT "Dá tempo de pegar uma água."
    !define MUI_PAGE_CUSTOMFUNCTION_PRE estAntesDeInstalar
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW estInstalando
  !macroend

  ; ---- Fim ----
  !macro customFinishPage
    ; como a pasta pode mudar, os atalhos são refeitos numa reinstalação (o mesmo que o electron-builder faz)
    !define allowToChangeInstallationDirectory
    ; (o NSIS só conhece os controles de uma página depois dela: por isso as funções vêm aqui)
    Function estInstalando
      !insertmacro estRodape
      SetCtlColors $mui.InstFilesPage ${EST_TEXTO} ${EST_FUNDO}
      SetCtlColors $mui.InstFilesPage.Text ${EST_FRACO} ${EST_FUNDO}
      ShowWindow $mui.InstFilesPage.ShowLogButton 0
      ; barra vermelha: a cor só vale sem o tema do Windows
      System::Call 'uxtheme::SetWindowTheme(p $mui.InstFilesPage.ProgressBar, w " ", w " ")'
      SendMessage $mui.InstFilesPage.ProgressBar 0x409 0 0x4D4DFF
      SendMessage $mui.InstFilesPage.ProgressBar 0x2001 0 0x221D1B
    FunctionEnd
    Function StartApp
      ${if} ${isUpdated}
        StrCpy $1 "--updated"
      ${else}
        StrCpy $1 ""
      ${endif}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
    FunctionEnd
    !define MUI_FINISHPAGE_TITLE "Instalado. Agora chama a galera."
    !define MUI_FINISHPAGE_TEXT "Na primeira vez, você entra com a sua conta do Discord. A sua senha fica lá: o Estrivisor não vê.$\r$\n$\r$\nDepois disso ele se atualiza por conta própria."
    !define MUI_FINISHPAGE_BUTTON "Pronto"
    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_TEXT "Abrir o Estrivisor agora"
    !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW estFim
    !insertmacro MUI_PAGE_FINISH
    Function estFim
      !insertmacro estRodape
      System::Call 'uxtheme::SetWindowTheme(p $mui.FinishPage.Run, w " ", w " ")'
      SetCtlColors $mui.FinishPage.Run ${EST_TEXTO} ${EST_FUNDO}
      GetDlgItem $R9 $HWNDPARENT 2
      ShowWindow $R9 0
    FunctionEnd
  !macroend
!endif
