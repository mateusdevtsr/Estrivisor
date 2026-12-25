const { contextBridge, ipcRenderer, webFrame } = require('electron');

// Com contextIsolation habilitado, a tela NÃO tem acesso direto ao Node nem ao módulo
// 'electron'. Expomos aqui apenas o mínimo necessário. A chave de sessão (login) nunca
// passa por aqui: ela fica só no processo principal.
contextBridge.exposeInMainWorld('electronAPI', {
  // Tamanho da interface (Configurações > Aparência). Só aceita de 80% a 150%.
  definirZoom: (fator) => {
    const n = Number(fator);
    if (Number.isFinite(n) && n >= 0.8 && n <= 1.5) webFrame.setZoomFactor(n);
  },
  versaoApp: () => ipcRenderer.invoke('obter-versao'),
  abrirLink: (url) => ipcRenderer.invoke('abrir-link', url),
  copiarImagem: (dados) => ipcRenderer.invoke('copiar-imagem', dados),
  salvarImagem: (dados) => ipcRenderer.invoke('salvar-imagem', dados),
  exportarMeusDados: () => ipcRenderer.invoke('exportar-meus-dados'),
  apagarMinhaConta: () => ipcRenderer.invoke('apagar-minha-conta'),

  // Conta / login
  contaAtual: () => ipcRenderer.invoke('conta-atual'),
  loginDiscord: () => ipcRenderer.invoke('login-discord'),
  cancelarLogin: () => ipcRenderer.invoke('cancelar-login'),
  loginLocal: (nome) => ipcRenderer.invoke('login-local', nome),
  sairDaConta: () => ipcRenderer.invoke('sair-da-conta'),
  aoExpirarSessao: (callback) => {
    ipcRenderer.on('sessao-expirou', (evento, mensagem) => callback(mensagem));
  },

  // Canais (tokens do LiveKit) e transmissão
  gerarToken: (dados) => ipcRenderer.invoke('gerar-token-seguro', dados),
  obterUrlServidor: () => ipcRenderer.invoke('obter-url-servidor'),
  listarFontes: () => ipcRenderer.invoke('listar-fontes'),
  definirFonte: (id, comSom) => ipcRenderer.invoke('definir-fonte', id, comSom),

  // Sala de espera / aprovação de entrada (só o dono do servidor)
  listarPendentes: (dados) => ipcRenderer.invoke('listar-pendentes', dados),
  decidirPendente: (dados) => ipcRenderer.invoke('decidir-pendente', dados),

  // Servidores, canais, convites e presença (tudo passa pelo processo principal)
  apiServidor: (dados) => ipcRenderer.invoke('api-servidor', dados),

  // Jogando agora: o jogo aberto neste PC (só no Windows) e os programas para adicionar um jogo na mão
  ...(process.platform === 'win32' || process.env.ESTRIVISOR_TESTE_JOGOS ? { jogoAtual: (meus) => ipcRenderer.invoke('jogo-atual', meus), jogoProgramas: () => ipcRenderer.invoke('jogo-programas') } : {}),

  // Rich Presence do Discord (null limpa o status)
  definirAtividadeDiscord: (atividade) => ipcRenderer.invoke('definir-atividade-discord', atividade),

  // Moderação (só o dono do servidor; o servidor confere)
  forcarPararTransmissao: (dados) => ipcRenderer.invoke('forcar-parar-transmissao', dados),
  forcarMutarMicrofone: (dados) => ipcRenderer.invoke('forcar-mutar-microfone', dados),
  forcarTirarDaChamada: (dados) => ipcRenderer.invoke('forcar-tirar-da-chamada', dados),

  // Janela flutuante (sala de voz por cima do jogo)
  flutuanteLer: () => ipcRenderer.invoke('flutuante-ler'),
  flutuanteDefinir: (ativa) => ipcRenderer.invoke('flutuante-definir', ativa),
  flutuanteEstado: (estado) => ipcRenderer.invoke('flutuante-estado', estado),
  ligacaoChegando: (dados) => ipcRenderer.invoke('ligacao-chegando', dados),
  avisarDm: (dados) => ipcRenderer.invoke('avisar-dm', dados),
  // 🎵 Transmitir som (captura do som de um programa)
  somDisponivel: () => ipcRenderer.invoke('som-disponivel'),
  somProgramas: () => ipcRenderer.invoke('som-programas'),
  somIniciar: (pedido) => ipcRenderer.invoke('som-iniciar', pedido),
  somParar: (canal) => ipcRenderer.invoke('som-parar', canal),
  aoSomParou: (cb) => { ipcRenderer.removeAllListeners('som-parou'); ipcRenderer.on('som-parou', (_e, d) => cb({ canal: d && d.canal === 'tela' ? 'tela' : 'musica', motivo: String((d && d.motivo) || '').slice(0, 200) })); },
  aoAbrirDm: (cb) => { ipcRenderer.removeAllListeners('abrir-dm'); ipcRenderer.on('abrir-dm', (_e, usuario) => cb(String(usuario || ''))); },
  inicioWindows: () => ipcRenderer.invoke('inicio-windows'),
  telaRecuperada: () => ipcRenderer.invoke('tela-recuperada'),
  usuarioDiscord: () => ipcRenderer.invoke('usuario-discord'),
  aoMudarUsuarioDiscord: (cb) => { ipcRenderer.removeAllListeners('discord-usuario'); ipcRenderer.on('discord-usuario', () => cb()); },
  mostrarSusto: (dados) => ipcRenderer.invoke('mostrar-susto', dados),
  definirInicioWindows: (opcoes) => ipcRenderer.invoke('definir-inicio-windows', opcoes),
  aoMudarInicioWindows: (cb) => { ipcRenderer.removeAllListeners('inicio-windows-mudou'); ipcRenderer.on('inicio-windows-mudou', () => cb()); },
  ligacaoParou: () => ipcRenderer.invoke('ligacao-parou'),
  aoComandoFlutuante: (callback) => {
    ipcRenderer.on('flutuante-comando', (evento, comando) => callback(comando));
  },
  aoFlutuanteMudou: (callback) => {
    ipcRenderer.on('flutuante-mudou', (evento, ativa) => callback(ativa === true));
  }
});

// 🎵 O som capturado chega por um canal próprio (MessagePort). Portas não atravessam o contextBridge:
// repassa pra página com window.postMessage (só esta mensagem, com um nome fixo).
ipcRenderer.on('som-porta', (evento, dados) => {
  const canal = dados && dados.canal === 'tela' ? 'tela' : 'musica';
  if (evento.ports && evento.ports[0]) window.postMessage({ tipo: 'estrivisor-som-porta', canal }, '*', [evento.ports[0]]);
});
