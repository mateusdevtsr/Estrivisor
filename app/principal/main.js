const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const { app, BrowserWindow, globalShortcut, ipcMain, desktopCapturer, session, dialog, Tray, Menu, nativeImage, shell, safeStorage, screen, clipboard, Notification, MessageChannelMain } = require('electron');
const { autoUpdater } = require('electron-updater');
const { migrarDadosAntigos } = require('./migrar-dados');
const { lerConfiguracao, salvarConfiguracao } = require('./configuracao');
const flutuante = require('./flutuante');
const { lerJanela, gravarJanela, ondeAbrir, criarFreioDeQueda, MINIMO } = require('./janela');

// Carrega o .env pelo caminho absoluto da pasta do app, não pela pasta
// "atual" de execução — sem isso, o .env não é encontrado quando o app
// está instalado (o diretório de trabalho muda dependendo do atalho).
// Pastas do app: RAIZ (package.json, .env, nativo/), app/principal (este arquivo e os preloads) e app/tela (as páginas).
const RAIZ = path.join(__dirname, '..', '..');
const TELA = path.join(RAIZ, 'app', 'tela');
require('dotenv').config({ path: path.join(RAIZ, '.env') });

// Copia o nome e os canais salvos da pasta de dados da época em que o app
// tinha outro nome ("Concord"). Roda antes do app abrir; se não houver nada
// pra copiar, não faz nada. Veja migrar-dados.js.
migrarDadosAntigos(app.getPath('appData'), app.getPath('userData'));

// O Windows às vezes diz pro Chromium que a janela está "coberta/escondida" enquanto ela é arrastada entre
// monitores (ou fica atrás de outra). Aí as transmissões eram pausadas e às vezes não voltavam (imagem congelada).
// Sem esse cálculo, a janela do Estrivisor nunca é tratada como escondida só por estar coberta.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const LIVEKIT_URL = process.env.LIVEKIT_URL || 'ws://127.0.0.1:7880';
const TOKEN_SERVER_URL = process.env.TOKEN_SERVER_URL || 'http://127.0.0.1:8080';
const INVITE_KEY = process.env.INVITE_KEY;

if (!TOKEN_SERVER_URL || !INVITE_KEY) {
  app.whenReady().then(() => {
    dialog.showErrorBox(
      'Erro de configuração',
      'Defina TOKEN_SERVER_URL e INVITE_KEY no arquivo .env (veja .env.example).'
    );
    app.quit();
  });
}

// ============================================================
// Discord Rich Presence — mostra no perfil do Discord o que a pessoa
// está fazendo no Estrivisor ("Compartilhando tela", "Em canal de voz").
//
// - Funciona só se o Discord DESKTOP estiver aberto no mesmo PC.
// - Fala com o Discord por um canal local (nada passa pela internet).
// - O Application ID não é segredo (pode ir no .exe). Sem ele, o recurso
//   simplesmente fica desligado.
// - Se o Discord não estiver aberto, não dá erro: tenta de novo de tempos
//   em tempos, em silêncio.
// ============================================================
const { montarCartao } = require('./discord-status');
const DISCORD_CLIENT_ID = (process.env.DISCORD_CLIENT_ID || '').trim();

let rpcClient = null;
let rpcPronto = false;
let atividadeDiscord = null; // { details, state, inicio } ou null (= limpar)
let timerReconexaoRpc = null;
let janelaPrincipal = null;

function aplicarAtividadeDiscord() {
  if (!rpcClient || !rpcPronto) return;
  try {
    if (!atividadeDiscord) {
      rpcClient.clearActivity().catch(() => {});
      return;
    }
    rpcClient.setActivity(montarCartao(atividadeDiscord)).catch(() => {});
  } catch (e) {
    // Qualquer falha aqui não pode derrubar o app.
  }
}

function agendarReconexaoRpc() {
  if (timerReconexaoRpc) return;
  timerReconexaoRpc = setTimeout(() => {
    timerReconexaoRpc = null;
    conectarDiscordRpc();
  }, 30000);
}

let usuarioDiscordPc = null; // { id, avatar } de quem está logado no Discord deste PC
responder('usuario-discord', () => usuarioDiscordPc);

function conectarDiscordRpc() {
  if (!DISCORD_CLIENT_ID) return; // recurso desligado até colocar o ID no .env

  let RPC;
  try {
    RPC = require('discord-rpc');
  } catch (e) {
    console.warn('[discord] biblioteca discord-rpc não instalada; Rich Presence desligado.');
    return;
  }

  const client = new RPC.Client({ transport: 'ipc' });

  client.on('ready', () => {
    rpcClient = client;
    rpcPronto = true;
    console.log('[discord] Rich Presence conectado.');
    aplicarAtividadeDiscord();
    // Quem está logado no Discord deste PC (id + foto atual): o app usa pra atualizar a foto
    // quando a pessoa troca a foto no Discord depois de entrar no Estrivisor.
    const u = client.user || {};
    const id = String(u.id || '');
    const avatar = u.avatar === null || u.avatar === undefined ? null : String(u.avatar);
    if (/^\d{5,25}$/.test(id) && (avatar === null || /^(a_)?[0-9a-f]{32}$/.test(avatar))) {
      usuarioDiscordPc = { id, avatar };
      if (janelaPrincipal && !janelaPrincipal.isDestroyed()) janelaPrincipal.webContents.send('discord-usuario');
    }
  });

  client.on('disconnected', () => {
    rpcPronto = false;
    rpcClient = null;
    agendarReconexaoRpc();
  });

  client.login({ clientId: DISCORD_CLIENT_ID }).catch(() => {
    // Discord provavelmente não está aberto — tenta de novo daqui a pouco.
    rpcPronto = false;
    rpcClient = null;
    agendarReconexaoRpc();
  });
}

// O renderer avisa o que a pessoa está fazendo; null limpa o status.
responder('definir-atividade-discord', (event, atividade) => {
  const antes = JSON.stringify(atividadeDiscord);
  if (atividade && typeof atividade === 'object') {
    atividadeDiscord = {
      details: String(atividade.details || '').slice(0, 120),
      state: String(atividade.state || '').slice(0, 120),
      inicio: Number(atividade.inicio) || Date.now()
    };
  } else {
    atividadeDiscord = null;
  }
  if (JSON.stringify(atividadeDiscord) === antes) return; // nada mudou: o Discord limita quantas trocas aceita
  aplicarAtividadeDiscord();
});

// ============================================================
// Segundo plano (bandeja do sistema)
//
// Ao clicar no X, o app NÃO fecha: a janela some e ele continua rodando na bandeja
// (perto do relógio) — a conexão de voz, o chat e o status do Discord continuam ativos.
// Pra fechar de verdade: ícone da bandeja > "Sair do Estrivisor".
// ============================================================
const CAMINHO_ICONE = path.join(RAIZ, 'app', 'icone.png');
let bandeja = null;
let encerrando = false; // vira true quando o app está saindo DE VERDADE
let configuracao = lerConfiguracao(app.getPath('userData'));

// Só uma cópia do app por vez: abrir de novo traz de volta a janela escondida na bandeja.
// (Em desenvolvimento — npm start — não vale, pra não esbarrar com o app instalado.)
const instanciaPrincipal = !app.isPackaged || app.requestSingleInstanceLock();
// Aberto pelo Windows ao ligar o computador com "abrir escondido": começa só no ícone perto do relógio.
const ABRIU_ESCONDIDO = process.argv.includes('--escondido');
let primeiraJanela = true;

// ---- Iniciar com o Windows ----
// O próprio Windows guarda se o app abre ao ligar o computador (é o mesmo que aparece em
// Gerenciador de Tarefas > Aplicativos de inicialização). Só funciona no app instalado.
const ARGS_ESCONDIDO = ['--escondido'];
function estadoInicioWindows() {
  if (!app.isPackaged || process.platform !== 'win32') return { suportado: false, ligado: false, escondido: configuracao.iniciarEscondido };
  const comArg = app.getLoginItemSettings({ args: ARGS_ESCONDIDO }).openAtLogin;
  const semArg = app.getLoginItemSettings({ args: [] }).openAtLogin;
  return { suportado: true, ligado: comArg || semArg, escondido: configuracao.iniciarEscondido };
}
function definirInicioWindows(ligado, escondido) {
  if (typeof escondido === 'boolean') configuracao = salvarConfiguracao(app.getPath('userData'), { iniciarEscondido: escondido });
  if (!app.isPackaged || process.platform !== 'win32') return estadoInicioWindows();
  // Tira os dois jeitos antes de gravar o certo (assim não fica um registro velho sobrando).
  app.setLoginItemSettings({ openAtLogin: false, args: ARGS_ESCONDIDO });
  app.setLoginItemSettings({ openAtLogin: false, args: [] });
  if (ligado) app.setLoginItemSettings({ openAtLogin: true, args: configuracao.iniciarEscondido ? ARGS_ESCONDIDO : [] });
  atualizarMenuBandeja();
  return estadoInicioWindows();
}
if (!instanciaPrincipal) app.quit();

function mostrarJanela() {
  if (!janelaPrincipal || janelaPrincipal.isDestroyed()) {
    createWindow();
    return;
  }
  if (janelaPrincipal.isMinimized()) janelaPrincipal.restore();
  janelaPrincipal.show();
  janelaPrincipal.focus();
}

function sairDeVez() {
  encerrando = true;
  app.quit();
}

function atualizarMenuBandeja() {
  if (!bandeja) return;
  bandeja.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir o Estrivisor', click: mostrarJanela },
    { type: 'separator' },
    ...(estadoInicioWindows().suportado ? [{
      label: 'Iniciar com o Windows',
      type: 'checkbox',
      checked: estadoInicioWindows().ligado,
      click: (item) => {
        definirInicioWindows(item.checked);
        if (janelaPrincipal && !janelaPrincipal.isDestroyed()) janelaPrincipal.webContents.send('inicio-windows-mudou');
      }
    }] : []),
    {
      label: 'Continuar em segundo plano ao fechar a janela',
      type: 'checkbox',
      checked: configuracao.fecharParaBandeja,
      click: (item) => {
        configuracao = salvarConfiguracao(app.getPath('userData'), { fecharParaBandeja: item.checked });
      }
    },
    { type: 'separator' },
    { label: 'Sair do Estrivisor', click: sairDeVez }
  ]));
}

function criarBandeja() {
  try {
    const imagem = nativeImage.createFromPath(CAMINHO_ICONE).resize({ width: 16, height: 16 });
    bandeja = new Tray(imagem);
    bandeja.setToolTip('Estrivisor');
    bandeja.on('click', mostrarJanela);
    bandeja.on('double-click', mostrarJanela);
    atualizarMenuBandeja();
  } catch (e) {
    // Sem bandeja (sistema sem suporte, ícone ausente...): o app funciona normal e o X fecha de verdade.
    console.warn('[bandeja] não foi possível criar o ícone:', e.message);
    bandeja = null;
  }
}

// Na primeira vez que a janela some, explica pra onde o app foi (uma vez só).
function avisarBandeja() {
  if (configuracao.avisoBandejaMostrado) return;
  configuracao = salvarConfiguracao(app.getPath('userData'), { avisoBandejaMostrado: true });
  if (bandeja && typeof bandeja.displayBalloon === 'function') {
    bandeja.displayBalloon({
      iconType: 'info',
      title: 'O Estrivisor continua aberto',
      content: 'Ele ficou na bandeja, perto do relógio. Clique no ícone pra abrir de novo, ou com o botão direito > Sair pra fechar de vez.'
    });
  }
}

function aoFecharJanela(evento) {
  // Fecha de verdade se: o app está saindo, a pessoa desligou o segundo plano, ou não há bandeja.
  if (encerrando || !configuracao.fecharParaBandeja || !bandeja) return;
  evento.preventDefault();
  janelaPrincipal.hide();
  avisarBandeja();
}

// Qualquer pedido de saída (menu da bandeja, atualização automática, sistema) libera o fechamento.
app.on('before-quit', () => { encerrando = true; });
app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch (e) { /* já saindo */ } pararTodoSom(); });
if (instanciaPrincipal) app.on('second-instance', mostrarJanela);

const freioDeQueda = criarFreioDeQueda();
let telaRecuperada = false; // a tela acabou de voltar de um travamento: ela avisa a pessoa
function createWindow() {
  // Aberto pelo Windows com "abrir escondido": a primeira janela nasce escondida (só se tiver o ícone do relógio).
  const nascerEscondida = ABRIU_ESCONDIDO && primeiraJanela && Boolean(bandeja);
  primeiraJanela = false;
  const principalDaTela = screen.getPrimaryDisplay();
  const { maximizada, ...lugar } = ondeAbrir(lerJanela(app.getPath('userData')), [principalDaTela, ...screen.getAllDisplays().filter((d) => d.id !== principalDaTela.id)].map((d) => d.workArea));
  const win = new BrowserWindow({
    ...lugar,
    minWidth: MINIMO.width,
    minHeight: MINIMO.height,
    show: false, // aparece já desenhada (veja "aparecer" abaixo), sem piscar
    title: 'Estrivisor',
    icon: CAMINHO_ICONE,
    backgroundColor: '#0b0d10',
    webPreferences: {
      nodeIntegration: false,      // renderer não acessa Node diretamente
      contextIsolation: true,      // isola o mundo JS do preload/renderer
      sandbox: true,
      webSecurity: true,           // não desabilitar política de mesma origem
      // Com a janela escondida na bandeja, o Chromium não pode "economizar" (desacelerar
      // timers e a página): a chamada de voz e o status do Discord precisam seguir normais.
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  win.setMenuBarVisibility(false);
  // Aparece quando a tela já tem o que mostrar; se demorar demais, aparece do mesmo jeito.
  let apareceu = false;
  const aparecer = () => {
    if (apareceu || win.isDestroyed()) return;
    apareceu = true; clearTimeout(prazoParaAparecer);
    if (nascerEscondida) return;
    if (maximizada) win.maximize(); else win.show();
  };
  const prazoParaAparecer = setTimeout(aparecer, 4000);
  win.once('ready-to-show', aparecer);
  if (nascerEscondida && maximizada) win.once('show', () => win.maximize());
  // Lembra o tamanho e o lugar (o de antes de maximizar, para voltar ao normal direito).
  let guardarDepois = null;
  const guardarLugar = () => { clearTimeout(guardarDepois); if (!apareceu || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return; gravarJanela(app.getPath('userData'), { ...win.getNormalBounds(), maximizada: win.isMaximized() }); };
  for (const ev of ['move', 'resize', 'maximize', 'unmaximize']) win.on(ev, () => { clearTimeout(guardarDepois); guardarDepois = setTimeout(guardarLugar, 600); });
  win.on('close', guardarLugar);
  // A janela só mostra o app: nada de navegar pra outra página (ex.: arquivo solto em cima
  // dela) nem abrir janelas novas.
  win.webContents.on('will-navigate', (evento) => evento.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Botão direito: recortar/copiar/colar nos campos de texto, copiar texto selecionado, copiar link e imagem.
  // (Quando a tela trata o botão direito sozinha — lista de pessoas, por exemplo — este menu nem aparece.)
  win.webContents.on('context-menu', (evento, params) => {
    const itens = [];
    const texto = (params.selectionText || '').trim();
    if (params.isEditable) {
      const f = params.editFlags || {};
      itens.push({ label: 'Desfazer', role: 'undo', enabled: !!f.canUndo }, { label: 'Refazer', role: 'redo', enabled: !!f.canRedo }, { type: 'separator' },
        { label: 'Recortar', role: 'cut', enabled: !!f.canCut }, { label: 'Copiar', role: 'copy', enabled: !!f.canCopy },
        { label: 'Colar', role: 'paste', enabled: !!f.canPaste }, { type: 'separator' }, { label: 'Selecionar tudo', role: 'selectAll' });
    } else {
      if (texto) itens.push({ label: 'Copiar', role: 'copy' });
      if (/^https?:\/\//i.test(params.linkURL || '')) itens.push({ label: 'Copiar endereço do link', click: () => clipboard.writeText(params.linkURL) });
      if (params.mediaType === 'image') itens.push({ label: 'Copiar imagem', click: () => win.webContents.copyImageAt(params.x, params.y) });
      if (!itens.length && params.pageURL && !/^https?:/i.test(params.pageURL)) itens.push({ label: 'Selecionar tudo', role: 'selectAll' });
    }
    if (itens.length) Menu.buildFromTemplate(itens).popup({ window: win });
  });
  // DevTools só em desenvolvimento, não em builds distribuídos
  if (!app.isPackaged) win.webContents.openDevTools();
  janelaPrincipal = win;
  win.on('close', aoFecharJanela);
  for (const ev of ['move', 'resize', 'minimize', 'restore', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'show', 'hide']) {
    win.on(ev, () => { if (typeof manterFlutuanteNaTela === 'function') manterFlutuanteNaTela(); });
  }
  win.on('session-end', () => { encerrando = true; }); // Windows desligando / encerrando a sessão
  // A tela recarregou ou travou: a captura de som (se tinha) não tem mais pra onde ir. Para tudo
  // (antes ficava capturando em segundo plano até fechar o app).
  win.webContents.on('render-process-gone', (_e, detalhes) => {
    pararTodoSom();
    if (encerrando || win.isDestroyed() || (detalhes && detalhes.reason === 'clean-exit')) return;
    console.error('[tela] caiu:', detalhes && detalhes.reason);
    estadoFlutuante = flutuante.limparEstado(null); atualizarFlutuante(); // a chamada caiu junto
    const recarregar = () => { if (win.isDestroyed()) return; telaRecuperada = true; win.webContents.reload(); };
    if (freioDeQueda.podeRecarregar()) return void setTimeout(recarregar, 500);
    dialog.showMessageBox(win, {
      type: 'warning', title: 'O Estrivisor travou', message: 'A tela do Estrivisor travou algumas vezes seguidas.',
      detail: 'Tente de novo. Se continuar, feche o app e reinicie o computador.', buttons: ['Tentar de novo', 'Fechar o Estrivisor'], defaultId: 0, cancelId: 0,
    }).then(({ response }) => { if (response === 1) return sairDeVez(); freioDeQueda.zerar(); recarregar(); });
  });
  win.webContents.on('did-start-navigation', (d, _url, mesmaPaginaAntigo, principalAntigo) => {
    const principal = d && typeof d.isMainFrame === 'boolean' ? d.isMainFrame : principalAntigo;
    const mesmaPagina = d && typeof d.isSameDocument === 'boolean' ? d.isSameDocument : mesmaPaginaAntigo;
    if (principal && !mesmaPagina) pararTodoSom();
  });
  win.on('closed', () => {
    if (janelaPrincipal === win) { janelaPrincipal = null; pararTodoSom(); }
    fecharJanelaFlutuante(); // sem a janela principal não há sala para mostrar
    estadoFlutuante = flutuante.limparEstado(null);
  });
  win.loadFile(path.join(TELA, 'index.html'));
}

// ============================================================
// Janela flutuante — um cartão pequeno por cima do jogo com quem está na sala de voz.
// - Só aparece se a pessoa ligou em Configurações > Janela flutuante E está numa sala de voz.
// - Não rouba o foco do jogo (clicar nela não tira você do jogo).
// - Recebe o estado da janela principal (limpo em flutuante.js) e só pode pedir 3 coisas
//   de volta: microfone, ensurdecer e sair da sala. Quem executa é a janela principal.
// - Em jogo em tela cheia EXCLUSIVA o Windows pode esconder qualquer janela por cima;
//   em "janela sem bordas" (o mais comum) ela aparece normalmente.
// ============================================================
let janelaFlutuante = null;
let flutuantePronta = false;
let estadoFlutuante = flutuante.limparEstado(null);
let timerPosicao = null;
let flutuanteOculta = false; // escondida pelo atalho (vale até alternar de novo ou sair da sala)
let atalhoRegistrado = false;
const ATALHO_FLUTUANTE = 'CommandOrControl+Shift+F';
const ATALHO_CLIQUE = 'CommandOrControl+Shift+G'; // liga/desliga o "clique atravessa"

// Liga/desliga o atalho global conforme a opção. Se outro programa já usa a combinação, o
// registro falha e a tela avisa (nada quebra).
function aplicarAtalhoFlutuante() {
  try {
    if (configuracao.flutuanteAtalho && configuracao.flutuanteAtiva) {
      if (!atalhoRegistrado) {
        atalhoRegistrado = globalShortcut.register(ATALHO_FLUTUANTE, () => {
          if (!configuracao.flutuanteAtiva || !estadoFlutuante.naVoz) return;
          flutuanteOculta = !flutuanteOculta;
          atualizarFlutuante();
        });
        // Com o clique atravessando, a janela não responde ao mouse: este atalho volta ao normal.
        globalShortcut.register(ATALHO_CLIQUE, () => {
          if (!configuracao.flutuanteAtiva) return;
          configuracao = salvarConfiguracao(app.getPath('userData'), { flutuanteClique: !configuracao.flutuanteClique });
          atualizarFlutuante();
          if (janelaPrincipal && !janelaPrincipal.isDestroyed()) janelaPrincipal.webContents.send('flutuante-mudou', true);
        });
      }
    } else if (atalhoRegistrado || globalShortcut.isRegistered(ATALHO_FLUTUANTE)) {
      globalShortcut.unregister(ATALHO_FLUTUANTE);
      globalShortcut.unregister(ATALHO_CLIQUE);
      atalhoRegistrado = false;
    }
  } catch (e) {
    atalhoRegistrado = false;
    console.warn('[janela flutuante] atalho indisponível:', e.message);
  }
}

function remetenteFlutuante(evento) {
  const url = evento && evento.senderFrame && evento.senderFrame.url;
  return Boolean(janelaFlutuante) && !janelaFlutuante.isDestroyed()
    && evento.sender === janelaFlutuante.webContents
    && typeof url === 'string' && url.startsWith('file://') && url.endsWith('/flutuante.html');
}

function criarJanelaFlutuante() {
  const pasta = app.getPath('userData');
  const areas = screen.getAllDisplays().map((d) => d.workArea);
  const pos = flutuante.posicaoValida(flutuante.lerPosicao(pasta), areas) || flutuante.posicaoPadrao(screen.getPrimaryDisplay().workArea);
  const win = new BrowserWindow({
    width: flutuante.LARGURA,
    height: flutuante.alturaDaJanela(estadoFlutuante.participantes.length, Boolean(estadoParaJanela().mensagem)),
    x: pos.x,
    y: pos.y,
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,     // clicar nela não tira o foco do jogo
    alwaysOnTop: true,
    title: 'Estrivisor (sala de voz)',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload-flutuante.js')
    }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  if (!ouvindoMonitores) { // o módulo "screen" só pode ser usado depois do app abrir
    ouvindoMonitores = true;
    screen.on('display-metrics-changed', manterFlutuanteNaTela);
    screen.on('display-removed', manterFlutuanteNaTela);
  }
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.webContents.on('will-navigate', (evento) => evento.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('did-finish-load', () => {
    flutuantePronta = true;
    enviarEstadoFlutuante();
  });
  // Durante o arrasto não mexemos na janela (isso travava o movimento). Só ao SOLTAR
  // ('moved') ela é puxada de volta pra dentro do limite; a posição é guardada logo depois.
  const guardarPosicao = () => {
    clearTimeout(timerPosicao);
    timerPosicao = setTimeout(() => {
      if (win.isDestroyed()) return;
      const [x, y] = win.getPosition();
      flutuante.gravarPosicao(pasta, { x, y });
    }, 400);
  };
  win.on('move', guardarPosicao);
  win.on('moved', () => { manterFlutuanteNaTela(); guardarPosicao(); });
  win.on('closed', () => {
    clearTimeout(timerPosicao);
    if (janelaFlutuante === win) { janelaFlutuante = null; flutuantePronta = false; }
  });
  janelaFlutuante = win;
  flutuantePronta = false;
  win.loadFile(path.join(TELA, 'flutuante', 'flutuante.html'));
}

// Onde a janela flutuante pode ficar: com o Estrivisor aberto em janela (não maximizado, nem
// em tela cheia), ela fica dentro da área dele; com ele escondido, minimizado, maximizado ou
// em tela cheia, vale a tela inteira (aí ela serve de overlay por cima do jogo).
function areaLimiteFlutuante(bounds) {
  const p = janelaPrincipal;
  if (p && !p.isDestroyed() && p.isVisible() && !p.isMinimized() && !p.isMaximized() && !p.isFullScreen()) {
    const c = p.getContentBounds();
    if (c.width >= flutuante.LARGURA && c.height >= 150) return c;
  }
  return screen.getDisplayMatching(bounds).workArea;
}

function manterFlutuanteNaTela() {
  const win = janelaFlutuante;
  if (!win || win.isDestroyed()) return;
  const b = win.getBounds();
  const area = areaLimiteFlutuante(b);
  const p = flutuante.limitarAArea({ x: b.x, y: b.y }, b.width, b.height, area);
  if (p.x !== b.x || p.y !== b.y) win.setPosition(p.x, p.y);
}
let ouvindoMonitores = false;

// O que a janela flutuante recebe: o estado limpo, sem a mensagem/aviso se a pessoa não ligou.
function estadoParaJanela() {
  return {
    ...estadoFlutuante,
    mensagem: configuracao.flutuanteChat ? estadoFlutuante.mensagem : null,
    aviso: configuracao.flutuanteAvisos ? estadoFlutuante.aviso : null,
  };
}

function enviarEstadoFlutuante() {
  if (janelaFlutuante && !janelaFlutuante.isDestroyed() && flutuantePronta) {
    janelaFlutuante.webContents.send('flutuante-estado', estadoParaJanela());
  }
}

function fecharJanelaFlutuante() {
  if (janelaFlutuante && !janelaFlutuante.isDestroyed()) janelaFlutuante.destroy();
  janelaFlutuante = null;
  flutuantePronta = false;
}

// Mostra, esconde e redimensiona conforme a configuração e o estado da sala.
function atualizarFlutuante() {
  if (!estadoFlutuante.naVoz) flutuanteOculta = false; // saiu da sala: na próxima ela volta a aparecer
  const deveAparecer = configuracao.flutuanteAtiva && estadoFlutuante.naVoz && !flutuanteOculta && !encerrando;
  if (!deveAparecer) {
    if (janelaFlutuante && !janelaFlutuante.isDestroyed()) janelaFlutuante.hide();
    return;
  }
  if (!janelaFlutuante || janelaFlutuante.isDestroyed()) criarJanelaFlutuante();
  const win = janelaFlutuante;
  const [largura, altura] = win.getSize();
  const alturaNova = flutuante.alturaDaJanela(estadoFlutuante.participantes.length, Boolean(estadoParaJanela().mensagem));
  if (altura !== alturaNova || largura !== flutuante.LARGURA) {
    win.setSize(flutuante.LARGURA, alturaNova);
    manterFlutuanteNaTela(); // a lista cresceu: não deixa passar do fim da tela
  }
  win.setOpacity(configuracao.flutuanteOpacidade / 100);
  win.setIgnoreMouseEvents(configuracao.flutuanteClique, { forward: true }); // clique atravessa (se ligado)
  enviarEstadoFlutuante();
  if (!win.isVisible()) win.showInactive();
}

// ============================================================
// Pedidos da tela (IPC)
// ============================================================
// Só a própria janela do app (index.html carregado do disco) pode pedir coisas ao processo
// principal. Qualquer outra origem é recusada.
function remetenteValido(evento) {
  const url = evento && evento.senderFrame && evento.senderFrame.url;
  return typeof url === 'string' && url.startsWith('file://') && url.endsWith('/index.html');
}
function responder(canal, fn) {
  ipcMain.handle(canal, (evento, ...args) => {
    if (!remetenteValido(evento)) throw new Error('Pedido recusado: origem desconhecida.');
    return fn(evento, ...args);
  });
}

// ---- Janela flutuante: pedidos da tela principal ----
function opcoesFlutuante() {
  return {
    ativa: configuracao.flutuanteAtiva,
    atalho: configuracao.flutuanteAtalho,
    atalhoFunciona: atalhoRegistrado,
    opacidade: configuracao.flutuanteOpacidade,
    clique: configuracao.flutuanteClique,
    chat: configuracao.flutuanteChat,
    avisos: configuracao.flutuanteAvisos,
  };
}
responder('flutuante-ler', () => opcoesFlutuante());
responder('flutuante-definir', (evento, opcoes) => {
  const novas = flutuante.limparOpcoes(opcoes);
  if (!Object.keys(novas).length) throw new Error('Valor inválido.');
  configuracao = salvarConfiguracao(app.getPath('userData'), novas);
  aplicarAtalhoFlutuante();
  atualizarFlutuante();
  return opcoesFlutuante();
});
responder('flutuante-estado', (evento, estado) => {
  estadoFlutuante = flutuante.limparEstado(estado);
  atualizarFlutuante();
});

// ---- Janela flutuante: pedidos da própria janela flutuante ----
ipcMain.handle('flutuante-comando', (evento, comando) => {
  if (!remetenteFlutuante(evento)) throw new Error('Pedido recusado: origem desconhecida.');
  if (!flutuante.comandoValido(comando)) throw new Error('Comando inválido.');
  if (janelaPrincipal && !janelaPrincipal.isDestroyed()) janelaPrincipal.webContents.send('flutuante-comando', comando);
});
ipcMain.handle('flutuante-esconder', (evento) => {
  if (!remetenteFlutuante(evento)) throw new Error('Pedido recusado: origem desconhecida.');
  configuracao = salvarConfiguracao(app.getPath('userData'), { flutuanteAtiva: false });
  aplicarAtalhoFlutuante();
  atualizarFlutuante();
  if (janelaPrincipal && !janelaPrincipal.isDestroyed()) janelaPrincipal.webContents.send('flutuante-mudou', false);
});

// ============================================================
// Conta (login) — a sessão fica SÓ aqui no processo principal
// ============================================================
// A chave de sessão que o servidor entrega no login é guardada criptografada pelo próprio
// Windows (safeStorage) na pasta de dados do app. A tela nunca vê essa chave: ela só pede
// as coisas, e este processo manda a chave junto em cada pedido ao servidor.
const sessao = { chave: null, conta: null };
const arquivoSessao = () => path.join(app.getPath('userData'), 'sessao.dat');

function carregarSessao() {
  try {
    const bruto = fs.readFileSync(arquivoSessao());
    const texto = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(bruto) : bruto.toString('utf8');
    const dados = JSON.parse(texto);
    if (dados && typeof dados.chave === 'string' && dados.conta && typeof dados.conta.usuario === 'string') {
      sessao.chave = dados.chave;
      sessao.conta = dados.conta;
    }
  } catch (e) {
    // Sem sessão salva (ou ilegível): a tela pede login.
  }
}

function gravarSessao() {
  try {
    const texto = JSON.stringify({ chave: sessao.chave, conta: sessao.conta });
    const dados = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(texto) : Buffer.from(texto, 'utf8');
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    const temporario = arquivoSessao() + '.tmp';
    fs.writeFileSync(temporario, dados);
    fs.renameSync(temporario, arquivoSessao());
  } catch (e) {
    console.warn('[sessão] não consegui salvar:', e.message);
  }
}

function apagarSessao() {
  sessao.chave = null;
  sessao.conta = null;
  try { fs.unlinkSync(arquivoSessao()); } catch (e) { /* já não existia */ }
}

// O servidor disse que a sessão não vale mais (venceu ou foi encerrada): avisa a tela.
function sessaoExpirou(mensagem) {
  if (!sessao.chave) return;
  apagarSessao();
  if (janelaPrincipal && !janelaPrincipal.isDestroyed()) janelaPrincipal.webContents.send('sessao-expirou', typeof mensagem === 'string' ? mensagem.slice(0, 300) : '');
}

// Único lugar que fala com o servidor do Estrivisor.
async function chamarServidor(caminho, { metodo = 'GET', corpo, semSessao = false, tempo = 10000 } = {}) {
  const headers = { 'x-invite-key': INVITE_KEY, 'x-app-versao': app.getVersion() };
  if (corpo !== undefined) headers['Content-Type'] = 'application/json';
  const chaveUsada = semSessao ? null : sessao.chave;
  if (chaveUsada) headers.Authorization = `Bearer ${chaveUsada}`;
  let resposta;
  try {
    resposta = await fetch(`${TOKEN_SERVER_URL}${caminho}`, {
      method: metodo,
      headers,
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
      signal: AbortSignal.timeout(tempo),
    });
  } catch (e) {
    return { ok: false, status: 0, erro: 'Sem conexão com o servidor do Estrivisor.' };
  }
  const dados = await resposta.json().catch(() => ({}));
  if (resposta.ok) return { ok: true, status: resposta.status, dados };
  // Só derruba a sessão se ela ainda for a mesma que foi usada neste pedido.
  if (resposta.status === 401 && dados.codigo === 'login' && chaveUsada && chaveUsada === sessao.chave) sessaoExpirou(dados.erro);
  return { ok: false, status: resposta.status, erro: dados.erro || `Erro ${resposta.status} do servidor.`, codigo: dados.codigo };
}

responder('obter-versao', () => app.getVersion());
responder('tela-recuperada', () => { const foi = telaRecuperada; telaRecuperada = false; return foi; });

// Abre um link de mensagem no navegador padrão. Só http(s), sem usuário/senha na URL.
// (A confirmação com o endereço completo é mostrada na tela antes de chegar aqui.)
responder('abrir-link', (evento, url) => {
  if (typeof url !== 'string' || url.length > 2000) return { ok: false };
  let u;
  try { u = new URL(url); } catch (e) { return { ok: false }; }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password) return { ok: false };
  shell.openExternal(u.href);
  return { ok: true };
});

responder('conta-atual', () => {
  if (!sessao.chave) return { conta: null };
  // Confere com o servidor em segundo plano: atualiza nome/foto ou descobre que a sessão venceu.
  chamarServidor('/auth/eu').then((r) => {
    if (r.ok && r.dados && r.dados.conta) { sessao.conta = r.dados.conta; gravarSessao(); }
  });
  return { conta: sessao.conta };
});

responder('login-local', async (evento, nome) => {
  const r = await chamarServidor('/auth/local', { metodo: 'POST', corpo: { nome: String(nome || '').slice(0, 40) }, semSessao: true });
  if (!r.ok) return { ok: false, erro: r.erro };
  sessao.chave = r.dados.sessao;
  sessao.conta = r.dados.conta;
  gravarSessao();
  return { ok: true, conta: sessao.conta };
});

responder('sair-da-conta', async () => {
  if (sessao.chave) await chamarServidor('/auth/sair', { metodo: 'POST', tempo: 5000 });
  apagarSessao();
  return { ok: true };
});

// ---------- Login com Discord ----------
// 1) Abre o Discord no navegador da pessoa.  2) Depois que ela autoriza, o Discord manda o
// navegador de volta pra http://127.0.0.1:53134/callback — um mini servidor aqui no PC, que
// só existe durante o login.  3) O código recebido vai pro servidor do Estrivisor, que confirma
// a conta com o Discord e devolve a sessão. O Client Secret nunca passa por este PC.
const DISCORD_REDIRECT_URI = (process.env.DISCORD_REDIRECT_URI || 'http://127.0.0.1:53134/callback').trim();
let loginDiscordAtual = null; // { promessa, cancelar }

function paginaDeRetorno(titulo, texto) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Estrivisor</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b0d10;color:#e8eaed;font-family:"Segoe UI",sans-serif}
.c{background:#14171b;border:1px solid #23272c;border-radius:12px;padding:28px 32px;max-width:420px;text-align:center}
h1{font-size:20px;margin:0 0 10px}p{color:#8a919a;margin:0;line-height:1.5}</style></head>
<body><div class="c"><h1>${esc(titulo)}</h1><p>${esc(texto)}</p></div></body></html>`;
}

function loginComDiscord() {
  if (loginDiscordAtual) return loginDiscordAtual.promessa; // já tem um login aberto: reaproveita
  let finalizar = null;
  const promessa = new Promise((resolve) => {
    if (!DISCORD_CLIENT_ID) {
      resolve({ ok: false, erro: 'O login com Discord não está configurado (falta DISCORD_CLIENT_ID no .env).' });
      return;
    }
    let destino;
    try { destino = new URL(DISCORD_REDIRECT_URI); } catch (e) {
      resolve({ ok: false, erro: 'DISCORD_REDIRECT_URI inválido no .env.' });
      return;
    }
    const estado = crypto.randomBytes(16).toString('hex'); // protege contra um retorno falso
    let terminado = false;
    let relogio = null;
    const servidorLocal = http.createServer(async (req, res) => {
      const url = new URL(req.url, DISCORD_REDIRECT_URI);
      // "Connection: close": o navegador guardava a conexão e, tentando entrar de novo em seguida, falava com a tentativa anterior.
      if (req.method !== 'GET' || url.pathname !== destino.pathname) { res.writeHead(404, { Connection: 'close' }); res.end(); return; }
      const enviarPagina = (status, titulo, texto) => {
        res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close' });
        res.end(paginaDeRetorno(titulo, texto));
      };
      if (url.searchParams.get('state') !== estado) {
        enviarPagina(400, 'Link de login inválido', 'Volte ao Estrivisor e clique em "Entrar com Discord" de novo.');
        return;
      }
      if (url.searchParams.get('error')) {
        enviarPagina(200, 'Login cancelado', 'Você pode fechar esta aba e voltar ao Estrivisor.');
        finalizar({ ok: false, cancelado: true });
        return;
      }
      const codigo = url.searchParams.get('code');
      if (!codigo) { enviarPagina(400, 'Algo deu errado', 'O Discord não mandou o código de login. Tente de novo.'); return; }
      const r = await chamarServidor('/auth/discord', { metodo: 'POST', corpo: { codigo, redirectUri: DISCORD_REDIRECT_URI }, semSessao: true, tempo: 20000 });
      if (terminado) { // cancelou (ou o tempo acabou) enquanto o servidor respondia: não entra na conta
        enviarPagina(200, 'Login cancelado', 'Você pode fechar esta aba e voltar ao Estrivisor.');
        return;
      }
      if (!r.ok) {
        enviarPagina(200, 'Não deu certo', `${r.erro} Volte ao Estrivisor e tente de novo.`);
        finalizar({ ok: false, erro: r.erro });
        return;
      }
      sessao.chave = r.dados.sessao;
      sessao.conta = r.dados.conta;
      gravarSessao();
      enviarPagina(200, 'Pronto!', 'Você entrou no Estrivisor. Pode fechar esta aba e voltar pro app.');
      finalizar({ ok: true, conta: sessao.conta });
      mostrarJanela();
    });

    finalizar = (resultado) => {
      if (terminado) return;
      terminado = true;
      clearTimeout(relogio);
      servidorLocal.close();
      loginDiscordAtual = null;
      resolve(resultado);
    };
    relogio = setTimeout(() => finalizar({ ok: false, erro: 'O login demorou demais. Tente de novo.' }), 5 * 60 * 1000);
    servidorLocal.on('error', (e) => finalizar({
      ok: false,
      erro: e.code === 'EADDRINUSE'
        ? `A porta ${destino.port} (usada no login) está ocupada por outro programa. Feche-o e tente de novo.`
        : 'Não consegui iniciar o login.',
    }));
    // Só escuta no próprio PC (127.0.0.1): ninguém da rede consegue acessar.
    servidorLocal.listen(Number(destino.port) || 80, destino.hostname, () => {
      const parametros = new URLSearchParams({
        client_id: DISCORD_CLIENT_ID,
        response_type: 'code',
        redirect_uri: DISCORD_REDIRECT_URI,
        scope: 'identify',
        state: estado,
        prompt: 'none', // quem já autorizou antes não precisa clicar de novo
      });
      shell.openExternal(`https://discord.com/oauth2/authorize?${parametros}`);
    });
  });
  // (Se nem deu pra começar — falta configuração —, não fica nenhum login "pendurado".)
  if (finalizar) loginDiscordAtual = { promessa, cancelar: () => finalizar({ ok: false, cancelado: true }) };
  return promessa;
}

responder('login-discord', () => loginComDiscord());
responder('cancelar-login', () => { if (loginDiscordAtual) loginDiscordAtual.cancelar(); });

// ============================================================
// Canais de voz/texto (tokens do LiveKit)
// ============================================================
// Em vez de gerar o token aqui (o que exigiria guardar a chave secreta do LiveKit em cada
// instalação), pedimos ao servidor do Estrivisor, que é o único lugar que conhece essa chave.
// Endereço do LiveKit que o servidor indicou junto com o último token. Se o servidor for de uma
// versão antiga (não manda "url"), cai no LIVEKIT_URL do .env do app.
let urlLivekitDoServidor = null;
function guardarUrlLivekit(url) {
  if (typeof url === 'string' && /^wss?:\/\//.test(url)) urlLivekitDoServidor = url;
}

responder('gerar-token-seguro', async (evento, { sala, nome } = {}) => {
  if (typeof sala !== 'string' || !sala) throw new Error('Sala inválida.');
  const r = await chamarServidor('/token', { metodo: 'POST', corpo: { sala, nome } });
  if (!r.ok) throw new Error(r.erro);
  guardarUrlLivekit(r.dados.url);
  if (r.dados.token) return r.dados.token;
  if (r.dados.aguardando) return esperarAprovacao(r.dados.solicitacaoId);
  throw new Error('Resposta inesperada do servidor de token.');
});

// O canal pede aprovação e o dono está lá: consulta o servidor até ele decidir.
async function esperarAprovacao(solicitacaoId) {
  const TEMPO_LIMITE_MS = 120000;
  const INTERVALO_MS = 2000;
  const inicio = Date.now();
  while (Date.now() - inicio < TEMPO_LIMITE_MS) {
    await new Promise((resolve) => setTimeout(resolve, INTERVALO_MS));
    const r = await chamarServidor(`/token/status/${encodeURIComponent(solicitacaoId)}`);
    if (!r.ok) {
      if (r.status === 404) throw new Error('O pedido de entrada expirou. Tente de novo.');
      continue; // falha de rede momentânea: tenta de novo
    }
    if (r.dados.status === 'aprovado') { guardarUrlLivekit(r.dados.url); return r.dados.token; }
    if (r.dados.status === 'negado') throw new Error('O dono recusou sua entrada na sala.');
  }
  throw new Error('Tempo esgotado esperando a aprovação do dono.');
}

// O dono vê quem está esperando pra entrar...
responder('listar-pendentes', async (evento, { sala } = {}) => {
  const r = await chamarServidor(`/rooms/${encodeURIComponent(String(sala || ''))}/pendentes`);
  return r.ok ? (r.dados.pedidos || []) : [];
});

// ...e aceita ou recusa.
responder('decidir-pendente', async (evento, { sala, solicitacaoId, decisao } = {}) => {
  const r = await chamarServidor(`/rooms/${encodeURIComponent(String(sala || ''))}/decidir`, { metodo: 'POST', corpo: { solicitacaoId, decisao } });
  if (!r.ok) throw new Error(r.erro);
});

// Moderação: só o dono do servidor consegue (o servidor confere pela sessão).
async function pedirModeracao(sala, acao, identidadeAlvo) {
  const r = await chamarServidor(`/rooms/${encodeURIComponent(String(sala || ''))}/${acao}`, { metodo: 'POST', corpo: { identidadeAlvo } });
  if (!r.ok) throw new Error(r.erro);
  return r.dados;
}
responder('forcar-parar-transmissao', (evento, { sala, identidadeAlvo } = {}) => pedirModeracao(sala, 'parar-transmissao', identidadeAlvo));
responder('forcar-mutar-microfone', (evento, { sala, identidadeAlvo } = {}) => pedirModeracao(sala, 'mutar-microfone', identidadeAlvo));
responder('forcar-tirar-da-chamada', (evento, { sala, identidadeAlvo } = {}) => pedirModeracao(sala, 'tirar-da-chamada', identidadeAlvo));

// ---------- Servidores, canais, convites e presença ----------
// A tela pede por este canal único; só passam caminhos que começam com /servidores, /convites, /amigos, /dm, /admin, /termos, /denuncias ou /qualidade.
const METODOS_API = ['GET', 'POST', 'PATCH', 'DELETE'];
const CAMINHO_API = /^\/(servidores|convites|amigos|dm|admin|termos|denuncias|qualidade|conta|previa|perfil|chamadas|sustos)(\/[A-Za-z0-9._%\-]+)*(\?[A-Za-z0-9=&._\-]*)?$/;

// Além do formato, recusa "." e ".." (inclusive disfarçados como %2e) e barras escondidas (%2f, %5c): sem isso,
// "/servidores/../token" passava no formato e virava "/token" na hora de montar o endereço.
function caminhoApiValido(caminho) {
  if (typeof caminho !== 'string' || caminho.length > 600 || !CAMINHO_API.test(caminho)) return false;
  const semConsulta = caminho.split('?')[0];
  if (/%2e|%2f|%5c/i.test(semConsulta)) return false;
  return !semConsulta.split('/').some((parte) => parte === '.' || parte === '..');
}

responder('api-servidor', async (evento, { metodo, caminho, corpo } = {}) => {
  if (!METODOS_API.includes(metodo) || !caminhoApiValido(caminho)) {
    return { ok: false, status: 400, erro: 'Pedido inválido.' };
  }
  if (!sessao.chave) return { ok: false, status: 401, erro: 'Entre com a sua conta primeiro.', codigo: 'login' };
  // Envio de imagem do chat leva mais tempo (até 6 MB); o resto segue com o tempo normal.
  // Susto pode ter até ~27 MB: mais tempo pra mandar e pra baixar (internet lenta).
  const tempo = metodo === 'POST' && /\/admin\/sustos$/.test(caminho) ? 180000 : metodo === 'POST' && /\/imagens$/.test(caminho) ? 90000
    : metodo === 'GET' && /^\/sustos\/[0-9a-f]+$/.test(caminho) ? 90000 : metodo === 'GET' && /\/imagem$/.test(caminho) ? 30000 : undefined;
  return chamarServidor(caminho, { metodo, corpo: metodo === 'GET' ? undefined : corpo, ...(tempo ? { tempo } : {}) });
});

// ---------- Imagens do chat: copiar pra área de transferência e salvar em arquivo ----------
const TIPOS_IMAGEM = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
function imagemDoPedido(dados) {
  if (!dados || typeof dados.base64 !== 'string' || dados.base64.length > 8.5 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(dados.base64)) return null;
  if (!TIPOS_IMAGEM[dados.tipo]) return null;
  return Buffer.from(dados.base64, 'base64');
}
responder('copiar-imagem', (evento, dados) => {
  const buf = imagemDoPedido(dados);
  if (!buf) return { ok: false };
  const img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty()) return { ok: false };
  clipboard.writeImage(img);
  return { ok: true };
});
responder('salvar-imagem', async (evento, dados) => {
  const buf = imagemDoPedido(dados);
  if (!buf) return { ok: false, erro: 'Imagem inválida.' };
  const ext = TIPOS_IMAGEM[dados.tipo];
  const alvo = await dialog.showSaveDialog(janelaPrincipal || undefined, {
    title: 'Salvar imagem',
    defaultPath: path.join(app.getPath('pictures'), 'estrivisor-imagem.' + ext),
    filters: [{ name: 'Imagem', extensions: [ext] }],
  });
  if (alvo.canceled || !alvo.filePath) return { ok: false, cancelado: true };
  try { fs.writeFileSync(alvo.filePath, buf); } catch (e) { return { ok: false, erro: 'Não consegui salvar o arquivo nesse lugar.' }; }
  return { ok: true, arquivo: alvo.filePath };
});

// ---------- Meus dados (exportar / apagar a conta) ----------
responder('exportar-meus-dados', async () => {
  if (!sessao.chave) return { ok: false, erro: 'Entre com a sua conta primeiro.' };
  const r = await chamarServidor('/conta/dados', { tempo: 20000 });
  if (!r.ok) return { ok: false, erro: r.erro };
  const alvo = await dialog.showSaveDialog(janelaPrincipal || undefined, {
    title: 'Salvar meus dados',
    defaultPath: path.join(app.getPath('documents'), 'estrivisor-meus-dados.json'),
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (alvo.canceled || !alvo.filePath) return { ok: false, cancelado: true };
  try { fs.writeFileSync(alvo.filePath, JSON.stringify(r.dados, null, 2), 'utf8'); }
  catch (e) { return { ok: false, erro: 'Não consegui salvar o arquivo nesse lugar.' }; }
  return { ok: true, arquivo: alvo.filePath };
});

responder('apagar-minha-conta', async () => {
  if (!sessao.chave) return { ok: false, erro: 'Entre com a sua conta primeiro.' };
  const r = await chamarServidor('/conta/dados', { metodo: 'DELETE', corpo: { confirmacao: 'APAGAR' }, tempo: 30000 });
  if (r.ok) apagarSessao(); // o servidor já encerrou as sessões; limpa a daqui também
  return r.ok ? { ok: true, mensagensApagadas: r.dados.mensagensApagadas } : { ok: false, erro: r.erro };
});

// ---------- Transmissão de tela ----------
// Guarda qual fonte (janela/tela) o usuário escolheu na lista, para responder ao pedido de
// getDisplayMedia() feito pelo livekit-client.
let fonteEscolhidaId = null;
let fonteComSom = true; // "Som do computador" marcado (o padrão); desmarcado = só a imagem

responder('definir-fonte', (evento, id, comSom) => {
  fonteEscolhidaId = typeof id === 'string' ? id : null;
  fonteComSom = comSom !== false;
});

// ---------- 🎵 Transmitir som: captura o som de UM programa (ou do PC sem o Estrivisor) ----------
// Usa o módulo nativo nativo/captura-som (copiado e conferido; ver LEIA-ME.md lá). O som vai direto
// pra janela principal por um canal próprio (MessagePort) e de lá pra chamada. Nada é gravado.
// Regras: só a janela principal pede; o programa só pode ser um da lista que ESTE processo montou
// (o app nunca recebe um número de processo de fora); tudo para ao sair da chamada ou fechar o programa.
let moduloSom; // undefined = ainda não tentou; null = não disponível
function capturaSom() {
  if (moduloSom !== undefined) return moduloSom;
  moduloSom = null;
  if (process.platform !== 'win32') return null;
  try {
    let arquivo = path.join(RAIZ, 'nativo', 'captura-som', 'captura_som.node');
    arquivo = arquivo.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`); // no instalador fica fora do .asar
    const m = require(arquivo);
    if (m && typeof m.LoopbackCapture === 'function') moduloSom = m;
  } catch (e) { console.warn('[som] captura por programa indisponível:', e.message); }
  return moduloSom;
}

const sessoesSom = new Map(); // canal ('musica' | 'tela') -> { cap, porta, pid, nome, vigia }
let programasListados = new Map(); // id curto -> { pid, nome, validade }

function pararSom(canal, motivo) {
  const s = sessoesSom.get(canal);
  if (!s) return;
  sessoesSom.delete(canal);
  clearInterval(s.vigia);
  try { s.cap.stop(); } catch (e) { /* já parou */ }
  try { s.porta.close(); } catch (e) { /* já fechou */ }
  if (motivo && janelaPrincipal && !janelaPrincipal.isDestroyed()) janelaPrincipal.webContents.send('som-parou', { canal, motivo });
}
function pararTodoSom() { for (const canal of [...sessoesSom.keys()]) pararSom(canal); }

// Programas com janela aberta (o processo principal de cada um: o som dos "filhos" vem junto).
function listarProgramasComJanela() {
  return new Promise((resolve) => {
    const comando = 'Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object Id,ProcessName,MainWindowTitle | ConvertTo-Json -Compress';
    require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', comando], { timeout: 15000, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (erro, saida) => {
      if (erro) return resolve([]);
      try { const d = JSON.parse(String(saida).trim() || '[]'); resolve(Array.isArray(d) ? d : [d]); } catch (e) { resolve([]); }
    });
  });
}
// Jogando agora. A tela só pergunta quando a pessoa ligou a opção.
const jogoAberto = require('./jogos').criarDetector();
responder('jogo-atual', (evento, meus) => jogoAberto(meus));
responder('jogo-programas', async () => {
  const nomes = (await listarProgramasComJanela()).filter((p) => p && typeof p.ProcessName === 'string' && p.Id !== process.pid && !/^(estrivisor|electron|explorer|textinputhost|applicationframehost|systemsettings)$/i.test(p.ProcessName))
    .map((p) => ({ exe: p.ProcessName.slice(0, 76) + '.exe', titulo: String(p.MainWindowTitle || '').slice(0, 60) }));
  return nomes.filter((p, i) => nomes.findIndex((x) => x.exe === p.exe) === i).slice(0, 40);
});
const PROGRAMAS_DE_SOM = ['msedge', 'chrome', 'firefox', 'opera', 'brave', 'vivaldi', 'spotify', 'vlc', 'deezer', 'itunes', 'foobar2000', 'wmplayer', 'music.ui', 'mpc-hc64', 'potplayermini64'];
responder('som-disponivel', () => Boolean(capturaSom()));
responder('som-programas', async () => {
  if (!capturaSom()) return [];
  const meus = new Set([process.pid, ...app.getAppMetrics().map((m) => m.pid)]);
  const lista = (await listarProgramasComJanela())
    .filter((p) => p && Number.isInteger(p.Id) && p.Id > 0 && !meus.has(p.Id) && typeof p.ProcessName === 'string')
    .map((p) => ({ pid: p.Id, nome: p.ProcessName.slice(0, 40), titulo: String(p.MainWindowTitle || '').slice(0, 70) }));
  const prioridade = (n) => { const i = PROGRAMAS_DE_SOM.indexOf(n.toLowerCase()); return i < 0 ? 99 : i; };
  lista.sort((a, b) => prioridade(a.nome) - prioridade(b.nome) || a.nome.localeCompare(b.nome));
  programasListados = new Map();
  const validade = Date.now() + 5 * 60 * 1000;
  return lista.slice(0, 40).map((p, i) => {
    const id = 'p' + i;
    programasListados.set(id, { pid: p.pid, nome: p.nome, validade });
    return { id, nome: p.nome, titulo: p.titulo };
  });
});
// pedido: { canal: 'musica' | 'tela', fonte: 'programa' (id da lista) | 'pc' | 'janela' (a da transmissão), id? }
responder('som-iniciar', (evento, pedido) => {
  const m = capturaSom();
  const p = pedido && typeof pedido === 'object' ? pedido : {};
  const canal = p.canal === 'tela' ? 'tela' : p.canal === 'musica' ? 'musica' : null;
  if (!m || !canal || !janelaPrincipal || janelaPrincipal.isDestroyed()) return { ok: false, erro: 'A captura de som não está disponível neste PC.' };
  let pid = 0, nome = 'o computador';
  if (p.fonte === 'programa') {
    const escolhido = programasListados.get(String(p.id || ''));
    if (!escolhido || escolhido.validade < Date.now()) return { ok: false, erro: 'Esse programa não está mais na lista. Abra a lista de novo.' };
    pid = escolhido.pid; nome = escolhido.nome;
  } else if (p.fonte === 'janela') {
    const hwnd = /^window:(\d+):/.exec(fonteEscolhidaId || '');
    const dono = hwnd && typeof m.processoDaJanela === 'function' ? m.processoDaJanela(Number(hwnd[1])) : 0;
    const meus = new Set([process.pid, ...app.getAppMetrics().map((x) => x.pid)]);
    if (dono > 0 && !meus.has(dono)) { pid = dono; nome = 'a janela transmitida'; }
  } else if (p.fonte !== 'pc') return { ok: false, erro: 'Pedido inválido.' };
  pararSom(canal);
  const { port1, port2 } = new MessageChannelMain();
  const cap = new m.LoopbackCapture();
  const enviar = (buf) => { try { port1.postMessage(buf); } catch (e) { /* janela fechou */ } };
  try {
    if (pid) cap.start(pid, enviar);
    else cap.startSystemAudio(enviar, process.pid); // PC inteiro MENOS o Estrivisor (sem eco das vozes)
  } catch (e) {
    try { port1.close(); } catch (x) { /* nada */ }
    return { ok: false, erro: 'Não consegui capturar o som: ' + e.message };
  }
  port1.start();
  // Programa fechou ou a captura falhou: para e avisa.
  const vigia = setInterval(() => {
    if (cap.lastError) return pararSom(canal, 'A captura do som parou (' + String(cap.lastError).slice(0, 120) + ').');
    if (pid) { try { process.kill(pid, 0); } catch (e) { pararSom(canal, `O programa (${nome}) foi fechado.`); } }
  }, 2000);
  sessoesSom.set(canal, { cap, porta: port1, pid, nome, vigia });
  janelaPrincipal.webContents.postMessage('som-porta', { canal }, [port2]);
  return { ok: true, nome: pid ? nome : 'todo o computador (sem o Estrivisor)', programa: Boolean(pid) };
});
responder('som-parar', (evento, canal) => { pararSom(canal === 'tela' ? 'tela' : 'musica'); return true; });

responder('obter-url-servidor', () => urlLivekitDoServidor || LIVEKIT_URL);
responder('inicio-windows', () => estadoInicioWindows());
responder('definir-inicio-windows', (evento, opcoes) => {
  const o = opcoes && typeof opcoes === 'object' ? opcoes : {};
  return definirInicioWindows(o.ligado === true, typeof o.escondido === 'boolean' ? o.escondido : undefined);
});

// Alguém está ligando: se o app estiver minimizado ou escondido perto do relógio, avisa no Windows
// (notificação + ícone piscando na barra de tarefas). Clicar na notificação abre o app.
let avisoLigacao = null;
responder('ligacao-chegando', (evento, dados) => {
  const nome = String((dados && dados.nome) || 'Alguém').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').slice(0, 40) || 'Alguém';
  const j = janelaPrincipal;
  if (!j || j.isDestroyed()) return false;
  const escondida = !j.isVisible() || j.isMinimized() || !j.isFocused();
  if (!escondida) return false;
  try { j.flashFrame(true); } catch (e) { /* sem suporte */ }
  if (Notification.isSupported()) {
    try { if (avisoLigacao) avisoLigacao.close(); } catch (e) { /* já fechou */ }
    avisoLigacao = new Notification({ title: '📞 ' + nome, body: 'está te ligando no Estrivisor', silent: true });
    avisoLigacao.on('click', () => { if (j.isDestroyed()) return; if (j.isMinimized()) j.restore(); j.show(); j.focus(); });
    avisoLigacao.show();
  }
  return true;
});
// ---- Aviso de mensagem direta no canto do Windows (com o app minimizado, na bandeja ou sem foco) ----
let avisoDm = null;
responder('avisar-dm', (evento, dados) => {
  const limpar = (t, max) => String(t || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').trim().slice(0, max);
  const nome = limpar(dados && dados.nome, 40) || 'Alguém';
  const texto = limpar(dados && dados.texto, 140) || 'Mandou uma mensagem';
  const usuario = String((dados && dados.usuario) || '');
  if (!/^(discord|local):[A-Za-z0-9-]{1,40}$/.test(usuario)) return false;
  const j = janelaPrincipal;
  if (!j || j.isDestroyed()) return false;
  if (j.isVisible() && !j.isMinimized() && j.isFocused()) return false; // está olhando o app: o aviso de dentro basta
  try { j.flashFrame(true); } catch (e) { /* sem suporte */ }
  if (!Notification.isSupported()) return false;
  try { if (avisoDm) avisoDm.close(); } catch (e) { /* já fechou */ }
  avisoDm = new Notification({ title: '💬 ' + nome, body: texto, silent: true }); // o som é o do próprio app
  avisoDm.on('click', () => {
    if (j.isDestroyed()) return;
    if (j.isMinimized()) j.restore();
    j.show(); j.focus();
    j.webContents.send('abrir-dm', usuario);
  });
  avisoDm.show();
  return true;
});

// ---- Mensagem de susto: janela em tela cheia por cima de tudo (até de jogos em janela sem borda) ----
let janelaSusto = null;
let escSusto = false; // o Esc foi "pego" enquanto o susto está na tela
const IMAGEM_SUSTO = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const SOM_SUSTO = /^data:audio\/(mpeg|ogg|wav);base64,[A-Za-z0-9+/]+={0,2}$/;
function fecharSusto() {
  const j = janelaSusto;
  janelaSusto = null;
  if (escSusto) { try { globalShortcut.unregister('Escape'); } catch (e) { /* já saiu */ } escSusto = false; }
  if (j && !j.isDestroyed()) j.destroy();
}
responder('mostrar-susto', (evento, dados) => {
  const d = dados && typeof dados === 'object' ? dados : {};
  // Até 10 MB cada (em base64 fica ~13,4 MB).
  if (typeof d.imagem !== 'string' || d.imagem.length > 14 * 1024 * 1024 || !IMAGEM_SUSTO.test(d.imagem)) return false;
  const som = typeof d.som === 'string' && d.som.length <= 14 * 1024 * 1024 && SOM_SUSTO.test(d.som) ? d.som : null;
  fecharSusto();
  const tela = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds; // o monitor onde está o mouse
  const j = new BrowserWindow({
    x: tela.x, y: tela.y, width: tela.width, height: tela.height,
    frame: false, show: false, resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, backgroundColor: '#000000', title: 'Estrivisor',
    webPreferences: {
      nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true,
      autoplayPolicy: 'no-user-gesture-required',
      preload: path.join(__dirname, 'preload-susto.js')
    }
  });
  janelaSusto = j;
  j.setAlwaysOnTop(true, 'screen-saver');
  j.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  j.webContents.on('will-navigate', (e) => e.preventDefault());
  j.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  j.webContents.once('did-finish-load', () => {
    if (j.isDestroyed()) return;
    j.webContents.send('susto-dados', { imagem: d.imagem, som, mudo: d.mudo === true });
    j.showInactive(); // sem roubar o foco (um jogo em tela cheia não minimiza)
    j.moveTop();
    // Sem o foco a janela não recebe o teclado: o Esc fica "pego" só enquanto o susto está na tela.
    try { if (janelaSusto === j && !escSusto && !globalShortcut.isRegistered('Escape')) escSusto = globalShortcut.register('Escape', fecharSusto); } catch (e) { /* sem Esc: clique ou espera fecha */ }
  });
  j.on('closed', () => { if (janelaSusto === j) fecharSusto(); });
  setTimeout(() => { if (janelaSusto === j) fecharSusto(); }, 12000); // trava de segurança: nunca fica presa na tela
  j.loadFile(path.join(TELA, 'susto', 'susto.html'));
  return true;
});
ipcMain.handle('susto-fechar', (evento) => {
  // Só a própria janela do susto pode pedir pra fechar.
  if (janelaSusto && !janelaSusto.isDestroyed() && evento.sender === janelaSusto.webContents) fecharSusto();
  return true;
});

responder('ligacao-parou', () => {
  try { if (avisoLigacao) avisoLigacao.close(); } catch (e) { /* já fechou */ }
  avisoLigacao = null;
  const j = janelaPrincipal;
  if (j && !j.isDestroyed()) { try { j.flashFrame(false); } catch (e) { /* sem suporte */ } }
  return true;
});

// A partir do Electron 17, desktopCapturer só funciona no processo principal.
// Sem miniaturas: o app só precisa dos nomes. Gerar a miniatura de cada janela aberta (jogos,
// navegador...) deixava a lista MUITO lenta (dezenas de segundos em alguns PCs).
const SEM_MINIATURA = { width: 0, height: 0 };
responder('listar-fontes', async () => {
  const fontes = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: SEM_MINIATURA });
  return fontes.map(f => ({ id: f.id, name: f.name }));
});

app.whenReady().then(() => {
  if (!instanciaPrincipal) return; // já existe outra cópia aberta (ela foi avisada e mostra a janela)
  carregarSessao();
  criarBandeja();
  createWindow();
  aplicarAtalhoFlutuante();
  conectarDiscordRpc();

  // Sem isso, navigator.mediaDevices.getDisplayMedia() do renderer falha
  // com "Not supported" no Electron. Aqui respondemos automaticamente com
  // a fonte que o usuário escolheu no dropdown do app.
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    let fonte = null;
    try {
      const fontes = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: SEM_MINIATURA });
      fonte = fontes.find(f => f.id === fonteEscolhidaId) || null;
    } catch (e) {
      console.warn('[transmissão] não consegui listar as fontes:', e.message);
    }
    if (!fonte) {
      // A tela/janela escolhida não existe mais: recusa em vez de transmitir outra coisa
      // (antes caía na primeira da lista, normalmente a tela inteira).
      try { callback(null); } catch (e) { /* pedido já encerrado */ }
      return;
    }
    if (fonteComSom) callback({ video: fonte, audio: 'loopback' });
    else callback({ video: fonte });
  });

  // Arquivo recebido de alguém pela chamada e salvo pelo app: o Windows passa a tratar como "baixado da
  // internet" (marca Zone.Identifier). Assim, se for um programa, o Windows avisa antes de abrir.
  session.defaultSession.on('will-download', (evento, item) => {
    item.once('done', (e, estado) => {
      if (estado !== 'completed' || process.platform !== 'win32') return;
      try { fs.writeFileSync(item.getSavePath() + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n'); } catch (err) { /* disco sem suporte (ex.: pendrive FAT32) */ }
    });
  });

  // Sem isso, o pedido de microfone (getUserMedia de áudio) é negado
  // silenciosamente pelo Electron, mesmo com permissão do Windows.
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'media') return callback(true);
    // Tela cheia do vídeo de uma transmissão (botão ⤢). Sem isso o Electron nega em silêncio.
    if (permission === 'fullscreen') return callback(true);
    callback(false);
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  // Atualização automática: confere os Releases do GitHub configurados em
  // package.json ("build.publish"). Só funciona no app empacotado (.exe
  // instalado) — em desenvolvimento (npm start) isso é ignorado sozinho.
  if (app.isPackaged) {
    const LINK_RELEASES = 'https://github.com/mateusdevtsr/Estrivisor/releases/latest';

    // Logs em cada etapa — se travar de novo, dá pra ver exatamente onde,
    // olhando o terminal (ou os logs do electron-updater).
    // O aviso de falha só aparece se a atualização foi ENCONTRADA e deu erro ao baixar/instalar, e uma vez só.
    // Sem internet (ao abrir ou nas conferências a cada 4 horas), o erro fica só no log: não é problema de quem está usando.
    let atualizacaoEncontrada = false; let avisouFalha = false;
    autoUpdater.on('checking-for-update', () => {
      atualizacaoEncontrada = false; // cada conferência começa do zero
      console.log('[atualização] verificando se tem versão nova...');
    });
    autoUpdater.on('update-available', (info) => {
      atualizacaoEncontrada = true;
      console.log('[atualização] versão nova encontrada:', info.version);
    });
    autoUpdater.on('update-not-available', () => {
      console.log('[atualização] já está na versão mais recente.');
    });
    autoUpdater.on('download-progress', (progresso) => {
      console.log(`[atualização] baixando... ${Math.round(progresso.percent)}%`);
    });

    // Pergunta só com a janela aberta e fora de chamada (reiniciar derrubaria a pessoa). Enquanto isso, espera.
    let baixada = false; let perguntou = false;
    const perguntarSeReinicia = () => {
      const aVista = janelaPrincipal && !janelaPrincipal.isDestroyed() && janelaPrincipal.isVisible() && !janelaPrincipal.isMinimized();
      if (perguntou || !aVista || estadoFlutuante.naVoz) return;
      perguntou = true;
      console.log('[atualização] perguntando se reinicia agora.');
      dialog.showMessageBox(janelaPrincipal, {
        type: 'info',
        title: 'Atualização pronta',
        message: 'Uma nova versão do Estrivisor foi baixada. Reiniciar agora pra instalar?',
        detail: 'Se deixar para depois, ela é instalada quando você sair do app.',
        buttons: ['Reiniciar agora', 'Depois']
      }).then(({ response }) => {
        if (response === 0) {
          // isSilent=true: instala sem pedir cliques extras.
          // isForceRunAfter=true: garante que o app reabre sozinho depois.
          autoUpdater.quitAndInstall(true, true);
        }
      });
    };
    autoUpdater.on('update-downloaded', () => {
      if (baixada) return;
      baixada = true;
      console.log('[atualização] download concluído.');
      perguntarSeReinicia();
      setInterval(perguntarSeReinicia, 20000);
    });

    autoUpdater.on('error', (err) => {
      console.error('[atualização] erro:', err);
      if (!atualizacaoEncontrada || avisouFalha) return; // erro de rede ao procurar, ou já avisei: só log
      avisouFalha = true;
      // Havia versão nova e o download/instalação falhou: avisa com link pra baixar manualmente.
      dialog.showMessageBox({
        type: 'warning',
        title: 'Não foi possível atualizar automaticamente',
        message:
          'Houve um problema ao atualizar o Estrivisor automaticamente.\n\n' +
          'Você pode baixar a versão mais recente manualmente em:\n' + LINK_RELEASES,
        buttons: ['OK']
      });
    });

    // checkForUpdates (sem "AndNotify"): quem avisa é só a janela "Atualização pronta" acima,
    // sem notificação duplicada do Windows.
    const procurar = () => { if (!baixada) autoUpdater.checkForUpdates().catch((e) => console.error('[atualização] falha ao verificar:', e && e.message)); };
    procurar();
    // Quem deixa o app aberto por dias também recebe a versão nova.
    setInterval(procurar, 4 * 60 * 60 * 1000);
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
