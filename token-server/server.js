'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const tls = require('tls');
const express = require('express');
const { AccessToken, RoomServiceClient } = require('livekit-server-sdk');
const { salaLotada } = require('./lotacao');

const PORT = process.env.PORT || 8080;
const API_KEY = process.env.LIVEKIT_API_KEY;
const API_SECRET = process.env.LIVEKIT_API_SECRET;
const INVITE_KEY = process.env.INVITE_KEY;
const LIVEKIT_URL = process.env.LIVEKIT_URL;

// Login com Discord (Developer Portal > seu app > OAuth2). Sem isso, só funciona "entrar sem Discord".
const DISCORD_CLIENT_ID = (process.env.DISCORD_CLIENT_ID || '').trim();
const DISCORD_CLIENT_SECRET = (process.env.DISCORD_CLIENT_SECRET || '').trim();
// Endereços de retorno aceitos depois do login (separados por vírgula). Têm que ser
// exatamente os mesmos cadastrados no Discord e usados pelo app.
const DISCORD_REDIRECTS = (process.env.DISCORD_REDIRECT_URI || 'http://127.0.0.1:53134/callback')
  .split(',').map((s) => s.trim()).filter(Boolean);
// Acesso restrito (ligado por padrão): só usa o Estrivisor quem o administrador liberou.
// ACESSO_RESTRITO=0 desliga (qualquer pessoa com o app consegue entrar).
const ACESSO_RESTRITO = process.env.ACESSO_RESTRITO !== '0';
// IDs do Discord dos administradores (separados por vírgula). Eles liberam e bloqueiam pessoas pelo app.
// Versão dos termos de uso que o app mostra. Se você mudar os termos, aumente este número: todo mundo aceita de novo.
const VERSAO_TERMOS = 2;
// EXIGIR_ACEITE=1: quem não aceitou os termos não consegue usar o servidor (ligue depois que todos atualizarem o app).
const EXIGIR_ACEITE = process.env.EXIGIR_ACEITE === '1';
// Máximo de pessoas por canal de voz (0 = sem limite).
const MAX_POR_SALA = process.env.MAX_POR_SALA === undefined ? 10 : Number.parseInt(process.env.MAX_POR_SALA, 10);
const ADMINS = (process.env.ADMIN_DISCORD_IDS || '').split(',').map((s) => s.trim()).filter(Boolean)
  .map((id) => (/^\d+$/.test(id) ? `discord:${id}` : id));

if (!API_KEY || !API_SECRET || !INVITE_KEY || !LIVEKIT_URL) {
  console.error(
    'ERRO: defina LIVEKIT_API_KEY, LIVEKIT_API_SECRET, INVITE_KEY e ' +
    'LIVEKIT_URL no server.env antes de subir este serviço.'
  );
  process.exit(1);
}
if (!DISCORD_CLIENT_ID || !DISCORD_CLIENT_SECRET) {
  console.warn('[aviso] DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET não definidos: o login com Discord fica desligado.');
}

// A API de administração (listar participantes, mutar, remover) usa HTTP(S), não WS(S).
const HOST_ADMIN = LIVEKIT_URL.replace(/^ws/, 'http');
let roomService = new RoomServiceClient(HOST_ADMIN, API_KEY, API_SECRET);
let buscarNoDiscord = (...args) => fetch(...args); // trocável nos testes

const { criarRepositorio, ErroRegra, limparTexto, limparAvatar, interpretarSala, salaDoCanal } = require('./servidores');
const { criarSessoes } = require('./sessoes');
const { contaDoCodigo, ErroDiscord, montarPerfilDiscord } = require('./discord');
const { criarLoginCelular, paginaVoltarAoApp } = require('./celular');
const { criarNotificacoes, criarEnviadorFcm } = require('./notificacoes');
const { criarConversas, ErroConversa, limparMensagem } = require('./conversas');
const { criarAmigos, ErroAmigos } = require('./amigos');
const { criarAcesso } = require('./acesso');
const { criarModeracao, ErroModeracao } = require('./moderacao');
const { criarChaves, ErroChave } = require('./chaves');
const { criarMetricas, compararVersoes } = require('./metricas');
const { criarDownloads } = require('./downloads');
const { criarPainel } = require('./painel');
const { criarJogos } = require('./jogos');
const { criarQuedas } = require('./quedas');
const { criarMaquinas } = require('./maquinas');
const { criarAvisos, duracao } = require('./avisos');
const { avaliar } = require('./vigia');
const { criarPrevia } = require('./previa');
const { criarChamadas, ErroChamada } = require('./chamadas');
const { criarSustos, ErroSusto } = require('./sustos');
const { criarEstatisticas, diaDe } = require('./estatisticas');
const conquistas = require('./conquistas');
const { criarMedalhas, TITULOS: TITULOS_MEDALHAS } = require('./medalhas');
const { criarSons, ErroSons } = require('./sonsservidor');
const { criarImagens, ErroImagens } = require('./imagensservidor');
const { criarAdminExtra, ErroAdmin } = require('./adminextra');

const ARQUIVO_DADOS = process.env.DATA_FILE || '/data/servidores.json';
const repo = criarRepositorio({ arquivo: ARQUIVO_DADOS });
const sessoes = criarSessoes({ arquivo: process.env.SESSOES_FILE || path.join(path.dirname(ARQUIVO_DADOS), 'sessoes.json') });
// Teto de espaço das imagens (GB). Ao bater nele, as originais mais antigas viram a versão compacta (veja imagensservidor.js).
const IMAGENS_MAX_GB = Number(process.env.IMAGENS_MAX_GB) > 0 ? Number(process.env.IMAGENS_MAX_GB) : 10;
// Notificações no celular (Firebase). A chave da conta de serviço fica em dados/firebase-conta.json
// (ou no caminho de FIREBASE_CONTA_SERVICO). Sem ela, as notificações ficam desligadas.
let enviadorFcm = null;
{
  const arqFirebase = process.env.FIREBASE_CONTA_SERVICO || path.join(path.dirname(ARQUIVO_DADOS), 'firebase-conta.json');
  try {
    if (fs.existsSync(arqFirebase)) {
      enviadorFcm = criarEnviadorFcm({ credenciais: JSON.parse(fs.readFileSync(arqFirebase, 'utf8')) });
      console.log('[notificações] Firebase configurado: o celular recebe avisos de mensagens.');
    }
  } catch (e) { console.warn('[aviso] não consegui usar a chave do Firebase (' + e.message + '): notificações no celular desligadas.'); }
}
const notificacoes = criarNotificacoes({
  arquivo: path.join(path.dirname(ARQUIVO_DADOS), 'aparelhos.json'), enviador: () => enviadorFcm,
  // Só avisa quem ainda tem acesso E cujo login daquele celular ainda vale (banido, sessões encerradas
  // pelo administrador ou "Sair" sem internet: o celular para de receber o texto das mensagens).
  podeReceber: (usuario, aparelho) => acesso.situacao(usuario).estado === 'ok' && sessoes.ativaPorResumo(aparelho.sessao),
});
const imagensDoChat = criarImagens({ pasta: process.env.IMAGENS_DIR || path.join(path.dirname(ARQUIVO_DADOS), 'imagens'), teto: IMAGENS_MAX_GB * 1024 * 1024 * 1024 });
const conversas = criarConversas({ arquivo: process.env.CONVERSAS_FILE || path.join(path.dirname(ARQUIVO_DADOS), 'conversas.json'), aoRemoverImagem: (chave, img) => imagensDoChat.remover(chave, img), aoCompactarImagem: (chave, img) => imagensDoChat.compactar(chave, img) });
const acesso = criarAcesso({
  arquivo: process.env.ACESSO_FILE || path.join(path.dirname(ARQUIVO_DADOS), 'acesso.json'),
  restrito: ACESSO_RESTRITO,
  admins: ADMINS,
});
const moderacao = criarModeracao({
  arquivoDenuncias: process.env.DENUNCIAS_FILE || path.join(path.dirname(ARQUIVO_DADOS), 'denuncias.json'),
  arquivoAuditoria: process.env.AUDITORIA_FILE || path.join(path.dirname(ARQUIVO_DADOS), 'auditoria.json'),
});
const amigos = criarAmigos({ arquivo: process.env.AMIGOS_FILE || path.join(path.dirname(ARQUIVO_DADOS), 'amigos.json') });
const chaves = criarChaves({ arquivo: process.env.CHAVES_FILE || path.join(path.dirname(ARQUIVO_DADOS), 'chaves.json') });
// Moderadores, notas, advertências, aviso geral, configurações ao vivo e interruptores (veja adminextra.js).
const adminExtra = criarAdminExtra({ arquivo: process.env.ADMIN_FILE || path.join(path.dirname(ARQUIVO_DADOS), 'admin.json') });
// O que vale agora: o que o administrador ajustou pelo app; se ele não ajustou, o que está no server.env.
const versaoMinimaAtual = () => adminExtra.config().versaoMinima || String(process.env.APP_VERSAO_MINIMA || '').trim();
const maxPorSalaAtual = () => { const m = adminExtra.config().maxPorSala; return m === null || m === undefined ? MAX_POR_SALA : m; };
// Estatísticas de uso pro painel (/painel) e os downloads do app no GitHub.
const sonsDoServidor = criarSons({ pasta: process.env.SONS_DIR || path.join(path.dirname(ARQUIVO_DADOS), 'sons') });
const estatisticas = criarEstatisticas({ arquivo: process.env.ESTATISTICAS_FILE || path.join(path.dirname(ARQUIVO_DADOS), 'estatisticas.json') });
const metricas = criarMetricas({ arquivo: process.env.METRICAS_FILE || path.join(path.dirname(ARQUIVO_DADOS), 'metricas.json') });
const downloads = criarDownloads({ repo: (process.env.GITHUB_REPO || 'mateusdevtsr/Estrivisor').trim() });

if (ACESSO_RESTRITO && acesso.semear([...sessoes.todos(), ...repo.todosUsuarios(), ...amigos.todos()])) {
  console.log('[acesso] primeira vez com acesso restrito: quem já usava o Estrivisor foi liberado. Veja com: node autorizar.js listar');
}
// Primeira vez com estatísticas: quem já usava o Estrivisor não conta como "pessoa nova".
{
  // (quem foi liberado na migração para o acesso restrito não tem uma data real de entrada)
  const desde = new Map(acesso.listar().autorizados.map((a) => [a.usuario, a.por === 'migracao' ? null : a.desde]));
  const todos = new Set([...sessoes.todos(), ...repo.todosUsuarios(), ...amigos.todos()].map((p) => p.usuario).concat([...desde.keys()]));
  if (metricas.semear([...todos].map((u) => ({ usuario: u, desde: desde.get(u) })))) {
    console.log(`[metricas] começando as estatísticas (${todos.size} pessoas que já usavam).`);
  }
}
if (ACESSO_RESTRITO && !ADMINS.length) {
  console.warn('[aviso] ADMIN_DISCORD_IDS não definido: ninguém consegue liberar pessoas pelo app (use autorizar.js).');
}

const app = express();
app.disable('x-powered-by'); // não anuncia qual programa roda o servidor
// Contagem de pedidos e de erros por minuto (pro painel). O /saude (o Docker confere a cada 30 s) não entra.
let pedidosNoMinuto = 0;
let errosNoMinuto = 0;
app.use((req, res, next) => {
  if (req.path !== '/saude') {
    pedidosNoMinuto++;
    res.on('finish', () => { if (res.statusCode >= 500) errosNoMinuto++; });
  }
  next();
});
// Os ícones dos servidores viajam em base64 (até ~40 mil caracteres), então o limite sobe um pouco.
// Só o envio de imagem do chat (POST .../imagens) aceita corpo grande (6 MB de imagem em base64 ≈ 8 MB).
const jsonPequeno = express.json({ limit: '200kb' });
const jsonImagem = express.json({ limit: '9300kb' });
const jsonSusto = express.json({ limit: '28mb' }); // imagem + som de até 10 MB cada, em base64
const ROTA_IMAGEM = /^\/(servidores\/[^/]+\/canais\/[^/]+|dm\/[^/]+)\/imagens\/?$/;
// O corpo grande só é aceito de quem tem a chave do app E uma sessão de login válida (conferida ANTES de ler o corpo).
const podeMandarImagem = (req) => chaveValida(req) && Boolean(sessoes.validar(chaveDeSessao(req)));
// Mensagem de susto (imagem + som de até 10 MB cada, ~27 MB em base64): só da equipe, também conferida antes de ler o corpo.
const ROTA_SUSTO = /^\/admin\/sustos\/?$/;
const podeMandarSusto = (req) => {
  if (!chaveValida(req)) return false;
  const s = sessoes.validar(chaveDeSessao(req));
  return Boolean(s) && ehEquipe(s.usuario);
};
app.use((req, res, next) => {
  if (req.method === 'POST' && ROTA_SUSTO.test(req.path) && podeMandarSusto(req)) return jsonSusto(req, res, next);
  if (req.method === 'POST' && ROTA_IMAGEM.test(req.path) && podeMandarImagem(req)) return jsonImagem(req, res, next);
  return jsonPequeno(req, res, next);
});

function chaveValida(req) {
  return req.get('x-invite-key') === INVITE_KEY;
}

// Versão mínima do app (opcional): defina APP_VERSAO_MINIMA=3.9.0 no server.env pra recusar versões
// mais antigas. Sem a variável, nada muda. O app manda a própria versão no cabeçalho x-app-versao.
const APP_VERSAO_MINIMA = String(process.env.APP_VERSAO_MINIMA || '').trim();
function versaoComoNumeros(v) {
  const m = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})/.exec(String(v || '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function versaoAntiga(enviada, minima) {
  const a = versaoComoNumeros(enviada), b = versaoComoNumeros(minima);
  if (!b) return false;       // variável mal escrita: não bloqueia ninguém
  if (!a) return true;        // app antigo demais pra mandar a versão
  for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] < b[i]; }
  return false;
}
app.use((req, res, next) => {
  // O painel e as páginas do login do celular abrem no navegador (não mandam versão do app),
  // então ficam de fora desta checagem. A troca do login (/auth/celular/trocar) vem do app e é conferida.
  const minima = versaoMinimaAtual();
  if (!minima || req.path === '/saude' || req.path === '/painel' || req.path.startsWith('/painel/')
    || req.path === '/auth/celular/inicio' || req.path === '/auth/celular/retorno') return next();
  if (versaoAntiga(req.get('x-app-versao'), minima)) {
    return res.status(426).json({ erro: `Esta versão do Estrivisor é antiga demais. Atualize para a ${minima} ou mais nova (baixe de estrivisor.com.br).`, codigo: 'atualizar' });
  }
  next();
});

// ============================================================
// Quem está pedindo
// ============================================================
// A identidade vem sempre da SESSÃO (cabeçalho Authorization): o app não consegue
// simplesmente dizer quem é. Sem sessão válida, o pedido é recusado.
function erroLogin(mensagem) {
  const erro = new ErroRegra(401, mensagem);
  erro.codigo = 'login'; // o app entende isso como "mostrar a tela de login"
  return erro;
}

function chaveDeSessao(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '');
  return m ? m[1] : null;
}

const quando = (ts) => new Date(ts).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

// Texto que a pessoa vê quando o acesso dela está bloqueado.
function mensagemDaSituacao(sit) {
  const p = sit.punicao;
  if (sit.estado === 'banido') {
    return `Seu acesso ao Estrivisor foi bloqueado.${p && p.motivo ? ' Motivo: ' + p.motivo + '.' : ''} Se acha que foi engano, escreva para estrivisor@gmail.com.`;
  }
  if (sit.estado === 'suspenso') {
    return `Seu acesso ao Estrivisor está suspenso até ${quando(p.ate)}.${p.motivo ? ' Motivo: ' + p.motivo + '.' : ''}`;
  }
  return 'O seu acesso ao Estrivisor não foi liberado (ou foi removido). Fale com o dono do Estrivisor.';
}

function exigirAcesso(usuario) {
  const sit = acesso.situacao(usuario);
  if (sit.estado !== 'ok') throw erroLogin(mensagemDaSituacao(sit));
}

function exigirAceite(usuario) {
  if (EXIGIR_ACEITE && !acesso.aceitou(usuario, VERSAO_TERMOS)) {
    const erro = new ErroRegra(403, 'Aceite os Termos de uso para continuar.');
    erro.codigo = 'aceite';
    throw erro;
  }
}

function identidadeDe(req, { semAceite = false } = {}) {
  const chave = chaveDeSessao(req);
  if (!chave) throw erroLogin('Atualize o Estrivisor e entre com a sua conta.');
  const sessao = sessoes.validar(chave);
  if (!sessao) throw erroLogin('Sua sessão expirou. Entre de novo.');
  exigirAcesso(sessao.usuario);
  if (!semAceite) exigirAceite(sessao.usuario);
  return { usuario: sessao.usuario, sessao };
}

function responderErro(res, err) {
  if (err instanceof ErroRegra || err instanceof ErroConversa || err instanceof ErroAmigos || err instanceof ErroModeracao || err instanceof ErroChave || err instanceof ErroSons || err instanceof ErroImagens || err instanceof ErroAdmin || err instanceof ErroChamada || err instanceof ErroSusto) {
    return res.status(err.status).json({ erro: err.message, codigo: err.codigo });
  }
  console.error('Erro interno:', err);
  return res.status(500).json({ erro: 'Erro interno do servidor.' });
}

// Freio geral: no máximo 600 pedidos por minuto por pessoa (o uso normal fica em 20 a 40). E, à parte,
// 90 downloads de imagem por minuto (cada um pode ter vários MB).
const pedidosPorPessoa = new Map(); // "g:usuario" | "i:usuario" -> { inicio, n }
function dentroDoRitmoGeral(chave, limite) {
  const t = Date.now();
  let c = pedidosPorPessoa.get(chave);
  if (!c || t - c.inicio > 60000) { c = { inicio: t, n: 0 }; pedidosPorPessoa.set(chave, c); }
  c.n++;
  return c.n <= limite;
}
setInterval(() => { const t = Date.now(); for (const [k, c] of pedidosPorPessoa) if (t - c.inicio > 60000) pedidosPorPessoa.delete(k); }, 60000).unref();

// Embrulha uma rota: exige a chave do app, descobre quem pediu e trata os erros.
function rota(fn, { semAceite = false } = {}) {
  return async (req, res) => {
    if (!chaveValida(req)) return res.status(401).json({ erro: 'Chave de convite inválida.' });
    try {
      const { usuario, sessao } = identidadeDe(req, { semAceite });
      if (!dentroDoRitmoGeral('g:' + usuario, 600) || (req.method === 'GET' && /\/imagem$/.test(req.path) && !dentroDoRitmoGeral('i:' + usuario, 90))) {
        return res.status(429).json({ erro: 'Pedidos demais em pouco tempo. Espere um minuto.' });
      }
      // Modo manutenção (ligado pelo administrador no app): só o administrador usa; o resto recebe o recado.
      if (adminExtra.config().manutencao && !acesso.ehAdmin(usuario) && !/^\/(conta\/aparelho|conta\/avisos|conta\/advertencias\/[^/]+\/lida|conta\/cargo\/[^/]+\/visto|auth\/eu|termos)$/.test(req.path)) {
        return res.status(503).json({ erro: adminExtra.config().manutencaoTexto || 'O Estrivisor está em manutenção. Volte daqui a pouco.', codigo: 'manutencao' });
      }
      acesso.marcarVisto(usuario);
      metricas.atividade(usuario, req.get('x-app-versao')); // conta a pessoa como ativa hoje (e a versão do app dela)
      if (sessao) amigos.registrar(usuario, sessao.perfil); // mantém nome e foto no diretório de amigos
      await fn(req, res, usuario, sessao);
    } catch (err) {
      responderErro(res, err);
    }
  };
}

// Pra o túnel e pra você conferirem que o serviço está no ar (não revela nada).
app.get('/saude', (req, res) => res.json({ ok: true }));

// ============================================================
// Login
// ============================================================
// Freios contra enxurrada de logins: um limite por IP (quem abusa só trava a si mesmo),
// um por conta, e um teto geral bem mais alto que o antigo (30/min travava todo mundo junto).
const JANELA_LOGIN_MS = 60 * 1000;
const LIMITE_LOGIN_IP = 12;      // por minuto, por IP
const LIMITE_LOGIN_CONTA = 10;   // por minuto, por conta
const LIMITE_LOGIN_GERAL = 150;  // por minuto, no servidor todo
const contadoresLogin = new Map();
function contar(chave, limite) {
  const t = Date.now();
  let c = contadoresLogin.get(chave);
  if (!c || t - c.inicio > JANELA_LOGIN_MS) { c = { inicio: t, n: 0 }; contadoresLogin.set(chave, c); }
  c.n++;
  return c.n <= limite;
}
setInterval(() => {
  const t = Date.now();
  for (const [k, c] of contadoresLogin) if (t - c.inicio > JANELA_LOGIN_MS) contadoresLogin.delete(k);
}, JANELA_LOGIN_MS).unref();
// O servidor só é alcançável pelo túnel da Cloudflare (que informa o IP real) ou pelo próprio notebook.
function ipDe(req) {
  const cf = String(req.headers['cf-connecting-ip'] || '').trim();
  if (/^[0-9a-fA-F:.]{3,45}$/.test(cf)) return cf;
  return String((req.socket && req.socket.remoteAddress) || 'desconhecido');
}
function loginLiberado(req) {
  // O IP é contado primeiro: quem abusa não gasta o teto geral dos outros.
  return contar('ip:' + ipDe(req), LIMITE_LOGIN_IP) && contar('geral', LIMITE_LOGIN_GERAL);
}
const contaLiberada = (usuario) => contar('conta:' + usuario, LIMITE_LOGIN_CONTA);

const contaPublica = (usuario, tipo, perfil) => ({ usuario, tipo, nome: perfil.nome, avatar: perfil.avatar || null });

// Depois que o Discord confirmou quem é: confere acesso/punição e cria a sessão. Usado pelo PC e pelo celular.
function entrarComPerfilDiscord(perfil) {
  const usuario = `discord:${perfil.id}`;
  if (!contaLiberada(usuario)) return { status: 429, corpo: { erro: 'Muitos logins seguidos nessa conta. Espere um minuto.' } };
  const sit = acesso.situacao(usuario);
  if (sit.estado === 'banido' || sit.estado === 'suspenso') {
    return { status: 403, corpo: { erro: mensagemDaSituacao(sit), codigo: 'punido' } };
  }
  if (sit.estado !== 'ok') {
    const jaPediu = acesso.listar().pedidos.some((p) => p.usuario === usuario);
    if (!acesso.registrarPedido(usuario, perfil)) {
      return { status: 403, corpo: { erro: 'Seu acesso ainda não foi liberado e a fila de pedidos está cheia. Fale direto com o dono do Estrivisor.', codigo: 'sem-acesso' } };
    }
    if (!jaPediu) metricas.contar('pedidosAcesso');
    return { status: 403, corpo: { erro: 'Seu acesso ainda não foi liberado. O pedido foi enviado ao dono do Estrivisor: avise ele para liberar você e depois entre de novo.', codigo: 'sem-acesso' } };
  }
  const { chave } = sessoes.criar({ usuario, tipo: 'discord', perfil });
  metricas.contar('logins');
  return { status: 200, corpo: { sessao: chave, conta: contaPublica(usuario, 'discord', perfil) } };
}

app.post('/auth/discord', async (req, res) => {
  if (!chaveValida(req)) return res.status(401).json({ erro: 'Chave de convite inválida.' });
  if (!loginLiberado(req)) return res.status(429).json({ erro: 'Muitos logins seguidos. Espere um minuto.' });
  if (!DISCORD_CLIENT_ID || !DISCORD_CLIENT_SECRET) {
    return res.status(503).json({ erro: 'O login com Discord ainda não foi configurado no servidor.' });
  }
  const { codigo, redirectUri } = req.body || {};
  if (typeof codigo !== 'string' || !/^[A-Za-z0-9_-]{10,200}$/.test(codigo)) {
    return res.status(400).json({ erro: 'Código de login inválido.' });
  }
  if (!DISCORD_REDIRECTS.includes(redirectUri)) {
    return res.status(400).json({ erro: 'Endereço de retorno do login não autorizado no servidor.' });
  }
  try {
    const perfil = await contaDoCodigo({
      codigo, redirectUri, clientId: DISCORD_CLIENT_ID, clientSecret: DISCORD_CLIENT_SECRET, buscar: buscarNoDiscord,
    });
    const r = entrarComPerfilDiscord(perfil);
    res.status(r.status).json(r.corpo);
  } catch (err) {
    if (err instanceof ErroDiscord) return res.status(401).json({ erro: err.message });
    responderErro(res, err);
  }
});

// ---------- Login com Discord no app de celular ----------
// 1) O app abre /auth/celular/inicio?desafio=... no navegador.  2) Daqui vai pro Discord, que volta em
// CELULAR_REDIRECT_URI (/auth/celular/retorno).  3) A página manda a pessoa de volta pro app com um ticket.
// 4) O app troca ticket + verificador pela sessão (/auth/celular/trocar). Veja celular.js.
const CELULAR_REDIRECT_URI = String(process.env.CELULAR_REDIRECT_URI || '').trim();
if (CELULAR_REDIRECT_URI && !/^https:\/\/[A-Za-z0-9.-]+\/auth\/celular\/retorno$/.test(CELULAR_REDIRECT_URI)) {
  console.warn('[aviso] CELULAR_REDIRECT_URI deveria ser https://api.SEU-DOMINIO/auth/celular/retorno (o login do celular pode falhar).');
}
const loginCelular = criarLoginCelular();
const LINK_APP = 'estrivisor://login';
const celularPronto = () => Boolean(DISCORD_CLIENT_ID && DISCORD_CLIENT_SECRET && CELULAR_REDIRECT_URI);
const paginaCelular = (res, status, titulo, texto, link) => {
  res.status(status).set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" })
    .send(paginaVoltarAoApp(titulo, texto, link));
};

app.get('/auth/celular/inicio', (req, res) => {
  if (!loginLiberado(req)) return paginaCelular(res, 429, 'Calma aí', 'Muitos logins seguidos. Espere um minuto e tente de novo.');
  if (!celularPronto()) return paginaCelular(res, 503, 'Ainda não dá', 'O login pelo celular ainda não foi configurado no servidor. Avise o dono do Estrivisor.');
  const estado = loginCelular.iniciar(req.query.desafio);
  if (!estado) return paginaCelular(res, 400, 'Link inválido', 'Volte para o app e toque em "Entrar com Discord" de novo.');
  const parametros = new URLSearchParams({
    client_id: DISCORD_CLIENT_ID, response_type: 'code', redirect_uri: CELULAR_REDIRECT_URI, scope: 'identify', state: estado, prompt: 'none',
  });
  res.set('Cache-Control', 'no-store').redirect(302, `https://discord.com/oauth2/authorize?${parametros}`);
});

app.get('/auth/celular/retorno', async (req, res) => {
  const { code, state, error } = req.query;
  const desafio = loginCelular.usarEstado(state);
  if (!desafio) return paginaCelular(res, 400, 'Login expirado', 'O login demorou demais. Volte para o app e tente de novo.', LINK_APP + '?erro=expirado');
  const voltar = (titulo, texto, resultado) => {
    const ticket = loginCelular.criarTicket(desafio, resultado);
    paginaCelular(res, 200, titulo, texto, `${LINK_APP}?ticket=${ticket}`);
  };
  if (error) return voltar('Login cancelado', 'Tudo bem. Volte para o app se quiser tentar de novo.', { erro: 'Login cancelado.', cancelado: true });
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{10,200}$/.test(code)) return voltar('Algo deu errado', 'O Discord não mandou o código de login.', { erro: 'O Discord não mandou o código de login. Tente de novo.' });
  try {
    const perfil = await contaDoCodigo({ codigo: code, redirectUri: CELULAR_REDIRECT_URI, clientId: DISCORD_CLIENT_ID, clientSecret: DISCORD_CLIENT_SECRET, buscar: buscarNoDiscord });
    voltar('Pronto!', 'Toque no botão para voltar ao Estrivisor.', { perfil });
  } catch (err) {
    if (!(err instanceof ErroDiscord)) console.error('[celular] erro no retorno do login:', err);
    voltar('Não deu certo', 'Volte para o app para ver o motivo.', { erro: err instanceof ErroDiscord ? err.message : 'O Discord não confirmou o login. Tente de novo.' });
  }
});

app.post('/auth/celular/trocar', (req, res) => {
  if (!chaveValida(req)) return res.status(401).json({ erro: 'Chave de convite inválida.' });
  if (!loginLiberado(req)) return res.status(429).json({ erro: 'Muitos logins seguidos. Espere um minuto.' });
  const { ticket, verificador } = req.body || {};
  const resultado = loginCelular.trocar(ticket, verificador);
  if (!resultado) return res.status(400).json({ erro: 'Esse login expirou ou não é deste celular. Tente entrar de novo.' });
  if (resultado.erro) return res.status(resultado.cancelado ? 400 : 401).json({ erro: resultado.erro, cancelado: Boolean(resultado.cancelado) });
  const r = entrarComPerfilDiscord(resultado.perfil);
  res.status(r.status).json(r.corpo);
});

// "Entrar sem Discord": o servidor cria um código aleatório pra pessoa (ninguém escolhe o próprio).
app.post('/auth/local', (req, res) => {
  if (!chaveValida(req)) return res.status(401).json({ erro: 'Chave de convite inválida.' });
  if (!loginLiberado(req)) return res.status(429).json({ erro: 'Muitos logins seguidos. Espere um minuto.' });
  if (ACESSO_RESTRITO) return res.status(403).json({ erro: 'Entrar sem Discord está desativado. Use o login com o Discord.', codigo: 'sem-acesso' });
  const nome = limparTexto((req.body || {}).nome, 40);
  if (!nome) return res.status(400).json({ erro: 'Digite um nome.' });
  const usuario = 'local:' + crypto.randomUUID();
  const perfil = { nome, avatar: null };
  const { chave } = sessoes.criar({ usuario, tipo: 'local', perfil });
  res.json({ sessao: chave, conta: contaPublica(usuario, 'local', perfil) });
});

app.get('/auth/eu', rota((req, res, usuario, sessao) => {
  if (!sessao) throw erroLogin('Entre com a sua conta.');
  res.json({ conta: contaPublica(usuario, sessao.tipo, sessao.perfil) });
}, { semAceite: true }));

app.post('/auth/sair', (req, res) => {
  if (!chaveValida(req)) return res.status(401).json({ erro: 'Chave de convite inválida.' });
  const chave = chaveDeSessao(req);
  if (chave) sessoes.revogar(chave);
  res.json({ ok: true });
});

// ============================================================
// Tokens do LiveKit (entrar nos canais)
// ============================================================
// O token só serve pra ENTRAR na sala: quem já está dentro continua conectado (o LiveKit
// renova sozinho). Prazo curto = quem foi expulso não consegue reaproveitar um token velho.
const VALIDADE_TOKEN_LIVEKIT = '2m';

const vozEm = new Map(); // usuario -> servidor da última sala de voz em que entrou (veja a presença)
async function criarToken(usuario, sala, nome, avatar, conta) {
  if (interpretarSala(sala)) vozEm.set(usuario, sala.split('__')[0]);
  restricoesDeVoz.delete(`${sala}|${usuario}`); // entrou de novo: volta ao normal
  const at = new AccessToken(API_KEY, API_SECRET, {
    identity: usuario,
    name: nome || usuario,
    ttl: VALIDADE_TOKEN_LIVEKIT,
    // O avatar viaja como "metadata" do participante: todo mundo na sala recebe.
    // "conta" é o nome verdadeiro da conta: o app mostra ao lado do apelido quando são diferentes.
    metadata: (avatar || conta) ? JSON.stringify({ avatar: avatar || undefined, conta: conta || undefined }) : undefined,
  });
  at.addGrant({ roomJoin: true, room: sala, canPublish: true, canSubscribe: true });
  return at.toJwt();
}

// Chamadas ao LiveKit com prazo: se ele travar, o servidor não fica esperando pra sempre.
const PRAZO_LIVEKIT_MS = Number(process.env.PRAZO_LIVEKIT_MS) || 8000;
function comPrazo(promessa, ms = PRAZO_LIVEKIT_MS) {
  let relogio;
  const prazo = new Promise((_, falhar) => { relogio = setTimeout(() => falhar(new Error('LiveKit demorou demais para responder')), ms); });
  return Promise.race([promessa, prazo]).finally(() => clearTimeout(relogio));
}

async function exigirVagaNaSala(sala, usuario) {
  let participantes;
  try {
    participantes = await comPrazo(roomService.listParticipants(sala));
  } catch (e) {
    return; // sala vazia ou LiveKit fora do ar: não barra
  }
  if (salaLotada(participantes, usuario, maxPorSalaAtual())) {
    metricas.contar('salasCheias');
    throw new ErroRegra(409, `Este canal está cheio (máximo de ${maxPorSalaAtual()} pessoas). Tente de novo quando alguém sair.`);
  }
}

async function donoEstaNaSala(sala, dono) {
  try {
    const participantes = await comPrazo(roomService.listParticipants(sala));
    return participantes.some((p) => p.identity === dono);
  } catch (e) {
    return false; // sala vazia ou LiveKit fora do ar: entra direto
  }
}

// Pedidos de entrada esperando o dono decidir (canais com aprovação).
const pendentesPorSala = new Map(); // sala -> Map(solicitacaoId -> pedido)

// Pedidos esquecidos (ninguém decidiu em 2 minutos) viram "negado"; depois de 5 minutos são apagados.
setInterval(() => {
  const agora = Date.now();
  for (const [sala, pendentes] of pendentesPorSala) {
    for (const [id, pedido] of pendentes) {
      const idade = agora - pedido.criadoEm;
      if (pedido.status === 'pendente' && idade > 120000) pedido.status = 'negado';
      if (idade > 300000) pendentes.delete(id);
    }
    if (pendentes.size === 0) pendentesPorSala.delete(sala);
  }
}, 15000).unref();

// ---- Mover pessoas entre canais de voz (dono do servidor, administradores e moderadores) ----
// O servidor guarda o pedido; o app da pessoa vê na consulta rápida (/chamadas) e troca de canal sozinho.
const movimentos = new Map(); // usuario -> { servidorId, canalId, por, ts }
const passesMovimento = new Map(); // `${usuario}|${sala}` -> validade (entra sem pedir aprovação)
const VALIDADE_MOVIMENTO_MS = 30 * 1000;
function usarPasseDeMovimento(usuario, sala) {
  const k = `${usuario}|${sala}`;
  const v = passesMovimento.get(k);
  if (!v) return false;
  passesMovimento.delete(k);
  return v > Date.now();
}
setInterval(() => {
  const t = Date.now();
  for (const [u, m] of movimentos) if (t - m.ts > VALIDADE_MOVIMENTO_MS) movimentos.delete(u);
  for (const [k, v] of passesMovimento) if (v < t) passesMovimento.delete(k);
}, 15000).unref();

app.post('/token', rota(async (req, res, usuario, sessao) => {
  const { sala, nome, avatar } = req.body || {};
  // Só salas de servidor ("sXXXXXXXXXX__canal"). As salas avulsas da versão antiga foram desligadas.
  if (typeof sala !== 'string' || !interpretarSala(sala)) throw new ErroRegra(400, 'Sala inválida.');
  const { servidor, canal } = repo.verificarAcessoSala(sala, usuario); // só membros

  // O nome pode ser o apelido escolhido no app; o avatar vem da conta (com login).
  const nomeExibicao = limparTexto(nome, 40) || (sessao && sessao.perfil.nome) || usuario;
  const avatarSeguro = sessao ? (sessao.perfil.avatar || '') : limparAvatar(avatar);

  // A aprovação só vale se o canal pedir E o dono estiver lá dentro (senão ninguém esperaria à toa).
  const movido = usarPasseDeMovimento(usuario, sala); // a equipe/o dono moveu a pessoa pra cá: não precisa pedir pra entrar
  const precisaAprovacao = !movido && canal.tipo === 'voz' && canal.aprovacao && servidor.dono !== usuario && await donoEstaNaSala(sala, servidor.dono);
  if (!precisaAprovacao) {
    await exigirVagaNaSala(sala, usuario);
    repo.verificarAcessoSala(sala, usuario); // pode ter sido expulso enquanto o LiveKit respondia
    const token = await criarToken(usuario, sala, nomeExibicao, avatarSeguro, sessao && sessao.perfil.nome);
    metricas.contar('entradasVoz');
    // A url vai junto: o app usa o LiveKit que o servidor indicar (assim dá pra trocar de VPS
    // pro notebook só mexendo no server.env, sem lançar versão nova do app).
    return res.json({ token, url: LIVEKIT_URL });
  }

  if (!pendentesPorSala.has(sala)) pendentesPorSala.set(sala, new Map());
  const solicitacaoId = crypto.randomBytes(16).toString('hex');
  pendentesPorSala.get(sala).set(solicitacaoId, {
    usuario, nome: nomeExibicao, avatar: avatarSeguro, conta: (sessao && sessao.perfil.nome) || '', status: 'pendente', token: null, criadoEm: Date.now(),
  });
  res.json({ aguardando: true, solicitacaoId });
}));

// Quem está esperando consulta aqui se já foi decidido (com login, só o próprio pedido).
app.get('/token/status/:solicitacaoId', (req, res) => {
  if (!chaveValida(req)) return res.status(401).json({ erro: 'Chave de convite inválida.' });
  let usuario;
  try { usuario = identidadeDe(req).usuario; } catch (err) { return responderErro(res, err); }
  for (const pendentes of pendentesPorSala.values()) {
    const pedido = pendentes.get(req.params.solicitacaoId);
    if (pedido && pedido.usuario === usuario) {
      return res.json({ status: pedido.status, token: pedido.token || undefined, url: pedido.token ? LIVEKIT_URL : undefined });
    }
  }
  res.status(404).json({ erro: 'Pedido não encontrado.' });
});

// O dono do servidor consulta quem está esperando pra entrar...
app.get('/rooms/:sala/pendentes', rota((req, res, usuario) => {
  if (repo.donoDaSala(req.params.sala) !== usuario) throw new ErroRegra(403, 'Só o dono do servidor pode ver os pedidos.');
  const pendentes = pendentesPorSala.get(req.params.sala);
  const pedidos = pendentes
    ? [...pendentes.entries()]
        .filter(([, p]) => p.status === 'pendente')
        .map(([solicitacaoId, p]) => ({ solicitacaoId, usuario: p.usuario, nome: p.nome || p.usuario }))
    : [];
  res.json({ pedidos });
}));

// ...e aceita ou recusa um pedido.
app.post('/rooms/:sala/decidir', rota(async (req, res, usuario) => {
  const sala = req.params.sala;
  if (repo.donoDaSala(sala) !== usuario) throw new ErroRegra(403, 'Só o dono do servidor pode decidir.');
  const { solicitacaoId, decisao } = req.body || {};
  const pendentes = pendentesPorSala.get(sala);
  const pedido = pendentes && pendentes.get(solicitacaoId);
  if (!pedido) throw new ErroRegra(404, 'Pedido não encontrado (pode ter expirado).');
  if (decisao === 'aprovado') {
    if (!podeEstarNaSala(sala, pedido.usuario)) { pedido.status = 'negado'; throw new ErroRegra(409, 'Essa pessoa não está mais no servidor.'); }
    await exigirVagaNaSala(sala, pedido.usuario); // se encheu enquanto esperava, o dono recebe o aviso e o pedido continua pendente
    try {
      pedido.token = await criarToken(pedido.usuario, sala, pedido.nome, pedido.avatar, pedido.conta);
      pedido.status = 'aprovado';
      metricas.contar('entradasVoz');
    } catch (err) {
      console.error('Erro ao gerar token de aprovação:', err);
      pedido.status = 'negado';
      throw new ErroRegra(500, 'Falha ao gerar token de aprovação.');
    }
  } else {
    pedido.status = 'negado';
  }
  res.json({ ok: true });
}));

// ============================================================
// Moderação (só o dono do servidor)
// ============================================================
// Tipos de faixa do LiveKit. Dependendo da versão do SDK, o servidor devolve o tipo como
// NÚMERO (2, 3...) ou como TEXTO ("MICROPHONE"...). Aceitamos os dois jeitos.
const FAIXA = {
  MICROFONE: { numero: 2, nome: 'MICROPHONE' },
  TELA: { numero: 3, nome: 'SCREEN_SHARE' },
  AUDIO_DA_TELA: { numero: 4, nome: 'SCREEN_SHARE_AUDIO' },
};
function faixaEhDe(faixa, ...tipos) {
  return tipos.some((t) => faixa.source === t.numero || String(faixa.source).toUpperCase() === t.nome);
}

const restricoesDeVoz = new Map(); // "sala|pessoa" -> faixas (números) que o dono proibiu de publicar

// Muta (à força, pelo servidor) as faixas de um tipo de outra pessoa.
async function mutarFaixasDe(req, res, usuario, tipos, mensagemErro) {
  const sala = req.params.sala;
  if (repo.donoDaSala(sala) !== usuario) throw new ErroRegra(403, 'Só o dono do servidor pode fazer isso.');
  const { identidadeAlvo } = req.body || {};
  if (!identidadeAlvo || typeof identidadeAlvo !== 'string') throw new ErroRegra(400, 'identidadeAlvo é obrigatório.');
  try {
    const participante = await roomService.getParticipant(sala, identidadeAlvo);
    const faixas = (participante.tracks || []).filter((t) => faixaEhDe(t, ...tipos));
    for (const faixa of faixas) {
      await roomService.mutePublishedTrack(sala, identidadeAlvo, faixa.sid, true);
    }
    // Só mutar não segura: a pessoa liga de novo na hora. Por isso o servidor também TIRA a permissão
    // de publicar esse tipo de faixa nesta sala. Ela volta ao normal se sair e entrar de novo no canal.
    let permissaoRetirada = true;
    try {
      const todas = [1, FAIXA.MICROFONE.numero, FAIXA.TELA.numero, FAIXA.AUDIO_DA_TELA.numero]; // 1 = câmera
      // Acumula o que já foi retirado desta pessoa nesta sala (parar a tela e depois mutar o microfone
      // não pode devolver a permissão da tela). Zera quando ela entra de novo (novo token).
      const chave = `${sala}|${identidadeAlvo}`;
      const retirar = restricoesDeVoz.get(chave) || new Set();
      tipos.forEach((t) => retirar.add(t.numero));
      restricoesDeVoz.set(chave, retirar);
      await roomService.updateParticipant(sala, identidadeAlvo, undefined, {
        canSubscribe: true, canPublish: true, canPublishData: true,
        canPublishSources: todas.filter((n) => !retirar.has(n)),
      });
    } catch (e) {
      permissaoRetirada = false;
      console.error('Não consegui retirar a permissão de publicar (a faixa foi mutada):', e && e.message);
    }
    res.json({ ok: true, faixasPausadas: faixas.length, permissaoRetirada });
  } catch (err) {
    // Pessoa que já saiu da sala (ou sala vazia): não há o que parar, então conta como resolvido.
    if (err && (err.status === 404 || err.code === 'not_found' || /not found|does not exist/i.test(String(err.message || '')))) {
      return res.json({ ok: true, faixasPausadas: 0 });
    }
    console.error(mensagemErro, err);
    throw new ErroRegra(500, mensagemErro);
  }
}

// Parar a transmissão de tela de outra pessoa (vídeo e o áudio que vem junto).
app.post('/rooms/:sala/parar-transmissao', rota((req, res, usuario) =>
  mutarFaixasDe(req, res, usuario, [FAIXA.TELA, FAIXA.AUDIO_DA_TELA], 'Falha ao forçar parar a transmissão.')));

// Mutar o microfone de outra pessoa (pra todos na sala).
app.post('/rooms/:sala/mutar-microfone', rota((req, res, usuario) =>
  mutarFaixasDe(req, res, usuario, [FAIXA.MICROFONE], 'Falha ao mutar o microfone.')));

// Tirar alguém da chamada (só o dono do servidor). A pessoa pode entrar de novo; pra impedir, expulse do servidor.
app.post('/rooms/:sala/tirar-da-chamada', rota(async (req, res, usuario) => {
  const sala = String(req.params.sala || '');
  if (!interpretarSala(sala) || repo.donoDaSala(sala) !== usuario) throw new ErroRegra(403, 'Só o dono do servidor pode fazer isso.');
  const alvo = idPessoa((req.body || {}).identidadeAlvo);
  if (alvo === usuario) throw new ErroRegra(400, 'Para sair, use o botão de sair da chamada.');
  try { await comPrazo(roomService.removeParticipant(sala, alvo)); }
  catch (e) { return res.json({ ok: true, jaTinhaSaido: true }); }
  res.json({ ok: true });
}));

// ============================================================
// Meus dados (LGPD): exportar e apagar a própria conta
// ============================================================
app.get('/conta/dados', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  const meus = repo.servidoresDe(usuario);
  const nomeConversa = (chave) => {
    if (chave.startsWith('c:')) {
      const [, sid, cid] = chave.split(':');
      const srv = meus.find((x) => x.id === sid) || repo.servidorPorId(sid);
      const canal = srv && srv.canais.find((c) => c.id === cid);
      return srv ? `Canal #${canal ? canal.nome : cid} do servidor "${srv.nome}"` : 'Canal de um servidor que não existe mais';
    }
    const outro = chave.slice(2).split('|').find((u) => u !== usuario);
    return 'Conversa privada com ' + (outro ? amigos.pessoa(outro).nome : '?');
  };
  const lista = amigos.listar(usuario);
  res.json({
    geradoEm: Date.now(),
    conta: { usuario, tipo: sessao.tipo, nome: sessao.perfil.nome, avatar: sessao.perfil.avatar || null },
    servidores: meus.map((x) => {
      const eu = x.membros.find((m) => m.usuario === usuario);
      return { nome: x.nome, papel: x.dono === usuario ? 'dono' : 'membro', entrouEm: eu ? eu.entrouEm : null, canais: x.canais.map((c) => ({ nome: c.nome, tipo: c.tipo })) };
    }),
    mensagensEnviadas: conversas.exportarDe(usuario).map((c) => ({ onde: nomeConversa(c.chave), mensagens: c.mensagens })),
    amigos: lista.amigos.map((a) => ({ nome: a.nome })),
    pedidosDeAmizade: { recebidos: lista.recebidos.map((a) => ({ nome: a.nome })), enviados: lista.enviados.map((a) => ({ nome: a.nome })) },
    qualidadeDaTransmissao: (() => { const n = chaves.nivelDe(usuario, acesso.ehAdmin(usuario)); return { nivel: n.nome, ate: n.ate }; })(),
    acesso: acesso.dadosDe(usuario),
    estatisticasDeUso: metricas.dadosDe(usuario),
    estatisticasDoPerfil: (() => { // com quem você ficou em chamada vai pelo nome (antes ia o ID do Discord da pessoa)
      const e = estatisticas.exportarDe(usuario); if (!e) return null;
      const { parceiros, ...resto } = e;
      return { ...resto, tempoEmChamadaCom: Object.entries(parceiros || {}).sort((a, b) => b[1] - a[1]).map(([u, s]) => ({ nome: nomeSemId(u), segundos: Math.round(s) })) };
    })(),
    sonsQueEnvieiAoServidor: sonsDoServidor.exportarDe(usuario),
    denunciasQueEnviei: moderacao.denunciasDe(usuario),
    avisos: [
      'Mensagens de outras pessoas não estão neste arquivo, só as que você escreveu.',
      'Registros de moderação (punições e denúncias) podem ser mantidos para a segurança dos outros usuários.',
      'O áudio, a voz e a tela transmitidos passam pelo servidor de voz em tempo real e não são gravados.',
    ],
  });
}, { semAceite: true }));

// Apaga a conta de verdade: sai dos servidores, apaga as mensagens, amizades, acesso e sessões.
// Quem é dono de servidor precisa antes transferir ou apagar (senão sobraria um servidor sem dono).
// ---- Celular: registrar o aparelho para notificações (e o que a pessoa quer receber) ----
app.post('/conta/aparelho', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  const { token, dm, mencoes, canais } = req.body || {};
  if (!notificacoes.registrar(usuario, { token, dm: dm !== false, mencoes: mencoes !== false, canais: canais === true, sessao: sessao.hash })) {
    throw new ErroRegra(400, 'Aparelho inválido.');
  }
  res.json({ ok: true, ativo: notificacoes.ativo() });
}));
app.delete('/conta/aparelho', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  const { token } = req.body || {};
  if (typeof token === 'string') notificacoes.remover(usuario, token);
  res.json({ ok: true });
}, { semAceite: true }));

app.delete('/conta/dados', rota(async (req, res, usuario, sessao) => {
  exigirSessao(sessao);
  if ((req.body || {}).confirmacao !== 'APAGAR') throw new ErroRegra(400, 'Confirme digitando APAGAR.');
  const meus = repo.servidoresDe(usuario);
  if (meus.some((x) => x.dono === usuario)) {
    throw new ErroRegra(409, 'Você é dono de um servidor. Transfira-o para outra pessoa ou apague-o antes de apagar a sua conta.');
  }
  for (const srv of meus) {
    try {
      const { salas } = repo.sair(srv.id, usuario);
      await desconectar(salas, usuario);
    } catch (e) { /* já tinha saído */ }
  }
  tirarPresencaDeTodos(usuario);
  await desconectar(chamadas.encerrarDe(usuario), usuario);
  sustos.apagarDe(usuario);
  const mensagens = conversas.apagarDe(usuario);
  amigos.apagarDe(usuario);
  metricas.apagarDe(usuario);
  estatisticas.apagarDe(usuario);
  medalhas.esquecer(usuario);
  vozEm.delete(usuario);
  sonsDoServidor.apagarDe(usuario);
  chaves.apagarDe(usuario);
  adminExtra.apagarDe(usuario);
  acesso.apagarDe(usuario);
  notificacoes.apagarDe(usuario);
  moderacao.registrar({ por: usuario, acao: 'apagou-a-propria-conta', detalhe: `${mensagens} mensagens apagadas` });
  sessoes.revogarDe(usuario); // por último: a resposta ainda sai, a sessão já era
  res.json({ ok: true, mensagensApagadas: mensagens });
}, { semAceite: true }));

// ============================================================
// Servidores (cada pessoa pode ter 1; salas "sXXXXXXXXXX__canal")
// ============================================================
// Tira pessoas (ou todo mundo, se usuario for null) das salas de voz no LiveKit.
// Todas ao mesmo tempo e com prazo: com o LiveKit travado, uma por uma podia segurar o pedido por muitos minutos.
async function desconectar(salas, usuario) {
  if (usuario) for (const sala of salas) saiuDaSala.set(`${sala}|${usuario}`, Date.now() + VIGIAR_SAIDA_MS);
  await Promise.all(salas.map((sala) => comPrazo(usuario ? roomService.removeParticipant(sala, usuario) : roomService.deleteRoom(sala))
    .catch(() => { /* sala vazia ou pessoa não estava nela */ })));
}
// Quem perdeu o direito (expulso, banido, amizade desfeita) ainda podia usar por alguns minutos a entrada que já
// tinha recebido do LiveKit. Durante esse prazo, o servidor confere e tira de novo quem voltou sem poder.
const VIGIAR_SAIDA_MS = 11 * 60 * 1000;
const saiuDaSala = new Map(); // `${sala}|${usuario}` -> até quando vigiar
function podeEstarNaSala(sala, usuario) {
  if (acesso.situacao(usuario).estado !== 'ok') return false;
  const alvo = interpretarSala(sala);
  if (alvo) { const s = repo.servidorPorId(alvo.servidorId); return Boolean(s && s.membros.some((m) => m.usuario === usuario)); }
  return [...chamadas._todas().values()].some((c) => c.sala === sala && c.estado === 'aceita' && (c.de === usuario || c.para === usuario));
}
let conferindoSaidas = false;
async function conferirSaidas() {
  if (conferindoSaidas || !saiuDaSala.size) return;
  conferindoSaidas = true;
  try {
    const porSala = new Map();
    for (const [k, ate] of saiuDaSala) {
      const i = k.indexOf('|'); const sala = k.slice(0, i); const u = k.slice(i + 1);
      if (ate < Date.now() || podeEstarNaSala(sala, u)) { saiuDaSala.delete(k); continue; } // passou o prazo, ou voltou a poder
      if (!porSala.has(sala)) porSala.set(sala, []);
      porSala.get(sala).push(u);
    }
    if (!porSala.size) return;
    const abertas = await comPrazo(roomService.listRooms([...porSala.keys()]));
    for (const r of abertas || []) {
      const fora = porSala.get(r.name); if (!fora) continue;
      const dentro = await comPrazo(roomService.listParticipants(r.name));
      for (const p of dentro || []) if (fora.includes(p.identity) && !podeEstarNaSala(r.name, p.identity)) await comPrazo(roomService.removeParticipant(r.name, p.identity)).catch(() => {});
    }
  } catch (e) { /* LiveKit fora do ar: tenta na próxima */ } finally { conferindoSaidas = false; }
}
setInterval(conferirSaidas, 20000).unref();

// Junta, em cada membro, o nome verdadeiro da conta ("conta"), pra o app mostrar ao lado do apelido quando forem diferentes.
function comContas(servidor) {
  if (!servidor || !Array.isArray(servidor.membros)) return servidor;
  return { ...servidor, membros: servidor.membros.map((m) => {
    const dir = amigos.existe(m.usuario) ? amigos.pessoa(m.usuario) : null;
    const c = dir ? dir.nome : '';
    const extra = {};
    if (c && c !== m.nome) extra.conta = c;
    if (dir && dir.avatar) extra.avatar = dir.avatar; // foto também pra quem está offline
    return Object.keys(extra).length ? { ...m, ...extra } : m;
  }) };
}
app.get('/servidores', rota((req, res, usuario) => res.json({ servidores: repo.listarMeus(usuario).map(comContas) })));

app.post('/servidores', rota((req, res, usuario) => {
  const { nome, icone, cor, nomeUsuario } = req.body || {};
  const servidor = repo.criarServidor({ usuario, nomeUsuario, nome, icone, cor });
  metricas.contar('servidoresCriados');
  res.status(201).json({ servidor });
}));

app.get('/servidores/:id', rota((req, res, usuario) => res.json({ servidor: comContas(repo.obter(req.params.id, usuario)) })));

app.patch('/servidores/:id', rota((req, res, usuario) => {
  const { nome, icone, cor } = req.body || {};
  res.json({ servidor: repo.atualizarServidor(req.params.id, usuario, { nome, icone, cor }) });
}));

app.delete('/servidores/:id', rota(async (req, res, usuario) => {
  const { salas } = repo.apagarServidor(req.params.id, usuario);
  presenca.delete(req.params.id);
  conversas.apagarPrefixo(`c:${req.params.id}:`);
  sonsDoServidor.apagarServidor(req.params.id);
  await desconectar(salas, null);
  res.json({ ok: true });
}));

app.post('/servidores/:id/sair', rota(async (req, res, usuario) => {
  const { salas } = repo.sair(req.params.id, usuario);
  tirarPresenca(req.params.id, usuario);
  await desconectar(salas, usuario);
  res.json({ ok: true });
}));

app.post('/servidores/:id/expulsar', rota(async (req, res, usuario) => {
  const alvo = idPessoa((req.body || {}).alvo);
  const { salas } = repo.expulsar(req.params.id, usuario, alvo);
  tirarPresenca(req.params.id, alvo);
  await desconectar(salas, alvo);
  res.json({ ok: true });
}));

// Expulsos que não podem voltar (só o dono vê e libera).
app.get('/servidores/:id/banidos', rota((req, res, usuario) => res.json({ banidos: repo.listarBanidos(req.params.id, usuario) })));
app.delete('/servidores/:id/banidos/:alvo', rota((req, res, usuario) => {
  res.json(repo.desbanir(req.params.id, usuario, idPessoa(req.params.alvo)));
}));

app.post('/servidores/:id/transferir', rota((req, res, usuario) => {
  const novoDono = idPessoa((req.body || {}).novoDono);
  res.json({ servidor: repo.transferir(req.params.id, usuario, novoDono) });
}));

// ---- Canais ----
app.post('/servidores/:id/canais', rota((req, res, usuario) => {
  const { tipo, nome, aprovacao } = req.body || {};
  res.status(201).json({ canal: repo.criarCanal(req.params.id, usuario, { tipo, nome, aprovacao }) });
}));

app.patch('/servidores/:id/canais/:canalId', rota((req, res, usuario) => {
  const { nome, aprovacao } = req.body || {};
  res.json({ canal: repo.editarCanal(req.params.id, usuario, req.params.canalId, { nome, aprovacao }) });
}));

// Ordem dos canais (o dono arrasta na lista). Caminho próprio, fora de /canais/:canalId.
app.patch('/servidores/:id/ordem-canais', rota((req, res, usuario) => {
  res.json({ servidor: repo.ordenarCanais(req.params.id, usuario, (req.body || {}).ids) });
}));

app.delete('/servidores/:id/canais/:canalId', rota(async (req, res, usuario) => {
  const { sala } = repo.apagarCanal(req.params.id, usuario, req.params.canalId);
  conversas.apagarConversa(chaveCanal(req.params.id, req.params.canalId));
  await desconectar([sala], null);
  res.json({ ok: true });
}));

// ---- Convites ----
app.post('/servidores/:id/convites', rota((req, res, usuario) =>
  res.status(201).json({ convite: repo.criarConvite(req.params.id, usuario) })));

app.get('/servidores/:id/convites', rota((req, res, usuario) =>
  res.json({ convites: repo.listarConvites(req.params.id, usuario) })));

app.delete('/servidores/:id/convites/:codigo', rota((req, res, usuario) => {
  repo.revogarConvite(req.params.id, usuario, req.params.codigo);
  res.json({ ok: true });
}));

// Freio contra tentativa de adivinhar códigos: 10 erros por pessoa a cada 15 minutos.
const errosConvite = new Map(); // usuario -> { n, desde }
function conviteBloqueado(usuario) {
  const e = errosConvite.get(usuario);
  if (!e) return false;
  if (Date.now() - e.desde > 15 * 60 * 1000) { errosConvite.delete(usuario); return false; }
  return e.n >= 10;
}
function registrarErroConvite(usuario) {
  const e = errosConvite.get(usuario);
  if (!e || Date.now() - e.desde > 15 * 60 * 1000) errosConvite.set(usuario, { n: 1, desde: Date.now() });
  else e.n++;
}

app.post('/convites/usar', rota((req, res, usuario) => {
  if (conviteBloqueado(usuario)) {
    return res.status(429).json({ erro: 'Muitas tentativas erradas. Tente de novo em alguns minutos.' });
  }
  const { codigo, nomeUsuario } = req.body || {};
  try {
    const antes = repo.servidoresDe(usuario).length;
    const servidor = repo.usarConvite({ usuario, nomeUsuario, codigo });
    if (repo.servidoresDe(usuario).length > antes) metricas.contar('convitesUsados'); // quem já era membro não conta
    res.json({ servidor });
  } catch (err) {
    if (err instanceof ErroRegra && err.status === 404) registrarErroConvite(usuario);
    throw err;
  }
}));

// ---- Presença ----
// Cada app avisa a cada ~10s que está aberto; quem fica 60s sem avisar some da lista.
const TTL_PRESENCA_MS = 60 * 1000;
const presenca = new Map(); // servidorId -> Map(usuario -> { nome, avatar, canalVoz, ultimo })
const visto = new Map();    // usuario -> última vez que o app dele avisou que está aberto (em qualquer servidor)
const jogos = criarJogos({ limparTexto, ttlMs: TTL_PRESENCA_MS, buscar: (...a) => buscarNaSteam(...a) }); // o que cada um está jogando
let buscarNaSteam = (...a) => fetch(...a);
const online = (usuario) => (visto.get(usuario) || 0) > Date.now() - TTL_PRESENCA_MS;
function emVoz(usuario) {
  for (const mapa of presenca.values()) {
    const p = mapa.get(usuario);
    if (p && p.canalVoz && p.ultimo > Date.now() - TTL_PRESENCA_MS) return true;
  }
  return false;
}

function tirarPresencaDeTodos(usuario) {
  for (const mapa of presenca.values()) mapa.delete(usuario);
  visto.delete(usuario); jogos.tirar(usuario);
}

function tirarPresenca(servidorId, usuario) {
  const mapa = presenca.get(servidorId);
  if (mapa) mapa.delete(usuario);
}

// Pro painel: quantas pessoas estão com o app aberto agora, no total e em cada servidor.
function presencaAgora() {
  const limite = Date.now() - TTL_PRESENCA_MS;
  let total = 0;
  for (const t of visto.values()) if (t > limite) total++;
  const porServidor = new Map();
  for (const [sid, mapa] of presenca) {
    let n = 0;
    for (const p of mapa.values()) if (p.ultimo > limite) n++;
    if (n) porServidor.set(sid, n);
  }
  return { online: total, porServidor };
}

function quantosNoCanal(servidorId, canal, menos) {
  const limite = Date.now() - TTL_PRESENCA_MS; let n = 0;
  for (const [u, p] of presenca.get(servidorId) || []) if (u !== menos && p.canalVoz === canal && p.ultimo > limite) n++;
  return n;
}
function listarOnline(servidorId) {
  const mapa = presenca.get(servidorId);
  if (!mapa) return [];
  const limite = Date.now() - TTL_PRESENCA_MS;
  const online = [];
  for (const [usuario, p] of mapa) {
    if (p.ultimo < limite) { mapa.delete(usuario); continue; }
    online.push({ usuario, nome: p.nome, conta: p.conta && p.conta !== p.nome ? p.conta : undefined, avatar: p.avatar, canalVoz: p.canalVoz, status: p.status || '', transmitindo: p.transmitindo === true || undefined, jogando: jogos.de(usuario) });
  }
  return online;
}

// ---- Medalhas (regras em conquistas.js, contagens em medalhas.js) ----
const ultimoServidor = new Map(); // usuario -> servidor em que estava ativo (onde sai o aviso no chat)
const anunciosDe = new Map();     // usuario -> [horários]: no máximo 3 avisos no chat por hora
const medalhas = criarMedalhas({
  aquecimentoMs: process.env.MEDALHAS_AQUECIMENTO_MS === undefined ? 90000 : Number(process.env.MEDALHAS_AQUECIMENTO_MS) || 0,
  estatisticas,
  ehFundador: (u) => acesso.ehAdmin(u),
  inicioDe: (u) => {
    const p = estatisticas.lerPessoa(u);
    const datas = repo.servidoresDe(u).map((x) => (x.membros.find((m) => m.usuario === u) || {}).entrouEm).concat(p ? p.desde : []).filter((t) => t > 0);
    return datas.length ? Math.min(...datas) : 0;
  },
  aoGanhar: (u, aviso) => {
    for (const s of repo.servidoresDe(u)) cacheConquistas.delete(s.id);
    if (!(aviso.secreta || aviso.temporada || aviso.nivel >= 2) || estatisticas.ehPrivado(u)) return; // bronze e perfil privado não vão para o chat
    const t = Date.now();
    const recentes = (anunciosDe.get(u) || []).filter((x) => t - x < 3600000);
    if (recentes.length >= 3) return;
    const meus = repo.servidoresDe(u);
    const s = meus.find((x) => x.id === ultimoServidor.get(u)) || meus[0];
    const canal = s && s.canais.find((c) => c.tipo === 'texto');
    if (!canal) return;
    recentes.push(t); anunciosDe.set(u, recentes);
    const nome = (s.membros.find((m) => m.usuario === u) || {}).nome || nomeEAvatar(u).nome || 'Alguém';
    const titulo = TITULOS_MEDALHAS[aviso.id];
    if (aviso.id === 't_meta') return; // a meta é de todo mundo: sai um aviso só (veja conferirMeta)
    conversas.enviar(chaveCanal(s.id, canal.id), {
      usuario: 'estrivisor', nome: 'Estrivisor', avatar: '', medalha: { id: aviso.id, nivel: aviso.nivel, usuario: u },
      texto: aviso.temporada ? `🏅 ${nome} ganhou ${titulo} ${aviso.vez}` : aviso.secreta ? `🏅 ${nome} descobriu a medalha secreta "${titulo}"` : `🏅 ${nome} ganhou ${titulo} de ${conquistas.NIVEIS[aviso.nivel]}`,
    });
  },
});
setInterval(() => { const t = Date.now(); for (const [u, l] of anunciosDe) if (!l.some((x) => t - x < 3600000)) anunciosDe.delete(u); }, 600000).unref();

// A cada 5 minutos por servidor, com gente em chamada: a meta do mês foi batida?
const metaConferida = new Map(); // servidorId -> { em, mes já avisado }
function conferirMeta(servidor, agora = false) {
  const c = metaConferida.get(servidor.id) || { em: 0, avisado: '' };
  if (!agora && Date.now() - c.em < 300000) return;
  c.em = Date.now(); metaConferida.set(servidor.id, c);
  const membros = servidor.membros.map((m) => m.usuario);
  const antes = membros.some((u) => ((medalhas.direitos(u).temporada.t_meta) || []).includes(diaDe(Date.now()).slice(0, 7)));
  const r = medalhas.meta(membros);
  if (r.feito < r.alvo || antes || c.avisado === r.mes || membros.length < 2) return;
  c.avisado = r.mes;
  const canal = servidor.canais.find((x) => x.tipo === 'texto');
  if (canal) conversas.enviar(chaveCanal(servidor.id, canal.id), { usuario: 'estrivisor', nome: 'Estrivisor', avatar: '', medalha: { id: 't_meta', nivel: 0, usuario: '' }, texto: `🏅 A turma bateu a meta do mês: ${Math.round(r.alvo / 3600)} horas em chamada!` });
}

app.post('/servidores/:id/presenca', rota((req, res, usuario, sessao) => {
  const servidor = repo.obter(req.params.id, usuario); // 403 se não for membro
  const { nome, avatar, canalVoz, status } = req.body || {};
  jogos.avisar(usuario, (req.body || {}).jogando);
  // O app avisa todos os servidores da pessoa, e salas de servidores diferentes podem ter o mesmo id
  // ("geral-voz"): só vale no servidor em que ela entrou de verdade.
  const outroServidor = vozEm.has(usuario) && vozEm.get(usuario) !== servidor.id;
  const canalOk = !outroServidor && typeof canalVoz === 'string' && servidor.canais.some((c) => c.id === canalVoz && c.tipo === 'voz') ? canalVoz : null;
  if (!presenca.has(servidor.id)) presenca.set(servidor.id, new Map());
  const antes = presenca.get(servidor.id).get(usuario) || {};
  const canalAnterior = antes.canalVoz;
  // Dois aparelhos (PC na chamada e celular só aberto): o que está fora não tira o outro da sala.
  const aparelho = sessao ? sessao.hash : '';
  const outroEmVoz = !canalOk && canalAnterior && antes.aparelho !== aparelho && antes.ultimo > Date.now() - TTL_PRESENCA_MS;
  if (outroEmVoz) { visto.set(usuario, Date.now()); return responderPresenca(res, servidor, usuario); }
  presenca.get(servidor.id).set(usuario, {
    nome: limparTexto(nome, 40) || (sessao && sessao.perfil.nome) || usuario,
    avatar: sessao ? (sessao.perfil.avatar || '') : limparAvatar(avatar),
    conta: (sessao && sessao.perfil.nome) || '',
    canalVoz: canalOk,
    status: limparTexto(status, 60),
    transmitindo: Boolean(canalOk) && (req.body || {}).transmitindo === true, // "AO VIVO" na lista de canais
    ultimo: Date.now(), aparelho,
  });
  visto.set(usuario, Date.now());
  // Estatísticas do perfil: o servidor mede o tempo sozinho a cada aviso (veja estatisticas.js).
  {
    const corpo = req.body || {};
    const parceiros = [];
    if (canalOk) for (const [u, p] of presenca.get(servidor.id)) if (u !== usuario && p.canalVoz === canalOk && p.ultimo > Date.now() - TTL_PRESENCA_MS) parceiros.push(u);
    // As medalhas vêm antes: na primeira vez elas copiam o total que a pessoa já tinha.
    if (canalOk) { ultimoServidor.set(usuario, servidor.id); conferirMeta(servidor); }
    const minha = presenca.get(servidor.id).get(usuario);
    minha.cinema = Boolean(canalOk) && corpo.cinema === true;
    const naSala = parceiros.map((u) => presenca.get(servidor.id).get(u));
    medalhas.presenca(usuario, servidor.id, {
      canal: canalOk, parceiros, membros: servidor.membros.map((m) => m.usuario), mudo: corpo.mudo === true,
      transmito: minha.transmitindo, transmitindo: naSala.filter((p) => p.transmitindo).length + (minha.transmitindo ? 1 : 0),
      cinemaCom: minha.cinema ? naSala.filter((p) => p.cinema).length : 0,
      sobraram: canalOk || !canalAnterior ? 0 : quantosNoCanal(servidor.id, canalAnterior, usuario),
    });
    estatisticas.aviso(usuario, servidor.id, {
      voz: !!canalOk, tela: corpo.transmitindo === true, jogo: typeof corpo.jogo === 'string' ? corpo.jogo : '', parceiros,
      privado: typeof corpo.perfilPrivado === 'boolean' ? corpo.perfilPrivado : undefined, aparelho,
    });
  }
  responderPresenca(res, servidor, usuario);
}));
function responderPresenca(res, servidor, usuario) {
  // Último número de mensagem de cada canal de texto: o app compara com o que já leu (não lidas).
  const ultimas = {};
  servidor.canais.filter((c) => c.tipo === 'texto').forEach((c) => { ultimas[c.id] = conversas.ultimaSeq(chaveCanal(servidor.id, c.id)); });
  // A resposta já traz a versão do servidor: se mudou (canal novo, nome...), o app recarrega.
  // Medalhas novas que o app ainda não mostrou (ele confirma em /conta/medalhas/vistas).
  const novas = medalhas.pendentes(usuario);
  res.json({ versao: servidor.versao, online: listarOnline(servidor.id), ultimas, medalhasNovas: novas.length ? novas.map(avisoPublico) : undefined });
}

app.post('/servidores/:id/presenca/sair', rota((req, res, usuario, sessao) => {
  repo.obter(req.params.id, usuario);
  const minha = (presenca.get(req.params.id) || new Map()).get(usuario) || {};
  if (minha.canalVoz && minha.aparelho !== (sessao ? sessao.hash : '')) return res.json({ ok: true }); // quem está na chamada é o outro aparelho
  const canalAnterior = minha.canalVoz;
  tirarPresenca(req.params.id, usuario);
  if (canalAnterior) medalhas.desligou(usuario, req.params.id, quantosNoCanal(req.params.id, canalAnterior, usuario));
  res.json({ ok: true });
}));


// ============================================================
// Mensagens de texto (canais) e conversas privadas
// ============================================================
const chaveCanal = (servidorId, canalId) => `c:${servidorId}:${canalId}`;
const chaveDm = (a, b) => 'd:' + (a < b ? `${a}|${b}` : `${b}|${a}`);

// Freio: no máximo 8 mensagens a cada 10 segundos por pessoa.
const envios = new Map(); // usuario -> [horários]
function exigirRitmo(usuario) {
  const t = Date.now();
  const recentes = (envios.get(usuario) || []).filter((x) => t - x < 10000);
  if (recentes.length >= 8) throw new ErroRegra(429, 'Calma! Você está enviando mensagens rápido demais.');
  recentes.push(t);
  envios.set(usuario, recentes);
}
setInterval(() => { const t = Date.now(); for (const [u, l] of envios) if (!l.some((x) => t - x < 10000)) envios.delete(u); }, 60000).unref();

const inteiro = (v) => (v !== undefined && v !== '' && Number.isInteger(Number(v)) ? Number(v) : undefined);
function mensagemPublica(m) {
  return { seq: m.seq, usuario: m.usuario, nome: m.nome, avatar: m.avatar, texto: m.texto, ts: m.ts, editadoEm: m.editadoEm, reacoes: m.reacoes, imagem: m.imagem ? { tipo: m.imagem.tipo, bytes: m.imagem.bytes, w: m.imagem.w, h: m.imagem.h } : undefined, imagemRemovida: m.imagemRemovida || undefined, medalha: m.medalha };
}
function exigirCanalTexto(servidorId, canalId, usuario) {
  const servidor = repo.obter(servidorId, usuario); // 403 se não for membro
  const canal = servidor.canais.find((c) => c.id === canalId && c.tipo === 'texto');
  if (!canal) throw new ErroRegra(404, 'Canal de texto não encontrado.');
  return servidor;
}
function exigirSessao(sessao) {
  if (!sessao) throw erroLogin('Entre com a sua conta pra usar isto.');
}
// Toda rota que recebe uma pessoa passa por aqui: só aceita o formato real das contas
// ("discord:123..." ou "local:abc"), e recusa coisas como "__proto__" ou "constructor".
function idPessoa(valor) {
  const id = typeof valor === 'string' ? valor.trim() : '';
  if (!/^(discord|local):[A-Za-z0-9-]{1,40}$/.test(id)) throw new ErroRegra(400, 'Pessoa inválida.');
  return id;
}
function exigirAmigo(usuario, outro) {
  if (!amigos.saoAmigos(usuario, outro)) throw new ErroRegra(403, 'Vocês não são amigos.');
}
function nomeDoAutor(req, sessao, usuario) {
  // Com login, o nome vem sempre da conta (o app não pode mandar outro nome e se passar por alguém).
  if (sessao && sessao.perfil && sessao.perfil.nome) return sessao.perfil.nome;
  return limparTexto((req.body || {}).nome, 40) || usuario;
}
function listarMensagens(chave, req) {
  const r = conversas.listar(chave, { depois: inteiro(req.query.depois), antes: inteiro(req.query.antes), limite: inteiro(req.query.limite) });
  return { mensagens: r.mensagens.map(mensagemPublica), ultimaSeq: r.ultimaSeq, temMais: r.temMais };
}

app.get('/servidores/:id/canais/:canalId/mensagens', rota((req, res, usuario) => {
  exigirCanalTexto(req.params.id, req.params.canalId, usuario);
  res.json(listarMensagens(chaveCanal(req.params.id, req.params.canalId), req));
}));

// ---- Avisos no celular quando chega mensagem (veja notificacoes.js). Nunca atrasa nem derruba o envio. ----
function avisarCanal(servidorId, canalId, autor, msg) {
  if (!notificacoes.ativo() || !msg) return;
  try {
    const sv = repo.obter(servidorId, autor);
    const canal = (sv.canais || []).find((c) => c.id === canalId);
    notificacoes.avisar({
      tipo: 'canal', servidorId, servidorNome: sv.nome, canalId, canalNome: canal ? canal.nome : canalId,
      autor, autorNome: msg.nome, texto: textoLegivel(msg.texto), temImagem: Boolean(msg.imagem), membros: sv.membros || []
    }).catch((e) => console.error('[notificações]', e.message));
  } catch (e) { /* servidor sumiu no meio: sem aviso */ }
}
// Na notificação do celular, o código do emote vira o nome dele.
const textoLegivel = (t) => { const id = conquistas.emoteDoCodigo(t); return id ? conquistas.EMOTES.find((e) => e.id === id).titulo : t; };
function avisarDm(autor, para, msg) {
  if (!notificacoes.ativo() || !msg) return;
  notificacoes.avisar({ tipo: 'dm', para, autor, autorNome: msg.nome, texto: textoLegivel(msg.texto), temImagem: Boolean(msg.imagem) })
    .catch((e) => console.error('[notificações]', e.message));
}

// Emotes de medalha: só quem ganhou usa (reagir com 1 estrela de nível; mandar grande no chat é prêmio do ouro).
function exigirEmote(usuario, texto, nivel) {
  const id = conquistas.emoteDoCodigo(limparMensagem(texto)); // o mesmo texto que vai ser guardado
  if (!id) return;
  const meu = medalhas.emotesDe(medalhas.direitos(usuario)).find((e) => e.id === id);
  if (!meu) throw new ErroRegra(403, 'Você ainda não tem esse emote. Ele vem com uma medalha.');
  if (meu.nivel < nivel) throw new ErroRegra(403, 'Mandar esse emote sozinho no chat vem com a medalha de ouro. Como reação você já pode usar.');
}
function exigirReacao(chave, seq, usuario, emoji) {
  if (!conquistas.emoteDoCodigo(emoji)) return;
  const m = conversas.mensagem(chave, seq);
  if (m && m.reacoes && (m.reacoes[emoji] || []).includes(usuario)) return; // tirar a própria sempre pode
  exigirEmote(usuario, emoji, 1);
}
// Secretas que dependem da conversa do canal. Só olha quem escreveu e quando, nunca o texto.
function secretasDoCanal(servidor, canalId, usuario) {
  ultimoServidor.set(usuario, servidor.id);
  if (servidor.membros.length < 3) return;
  const u = conversas.ultimasDePessoas(chaveCanal(servidor.id, canalId), 11);
  if (u.length >= 2 && u[0].ts - u[1].ts > 7 * 86400000) medalhas.secreta(usuario, 's_vacuo');
  if (u.length >= 10 && u.slice(0, 10).every((m) => m.usuario === usuario)) medalhas.secreta(usuario, 's_eco');
  const hoje = diaDe(Date.now());
  if (hoje.slice(5, 7) === '01' && diaDe(servidor.criadoEm).slice(0, 4) < hoje.slice(0, 4)) {
    let doAno = 0;
    for (const c of servidor.canais) if (c.tipo === 'texto') doAno += conversas.ultimasDePessoas(chaveCanal(servidor.id, c.id), 2).filter((m) => diaDe(m.ts).slice(0, 4) === hoje.slice(0, 4)).length;
    if (doAno === 1) medalhas.secreta(usuario, 's_primeirao');
  }
}
// "Chuva de reação": 5 pessoas, ou todo mundo em servidor pequeno (mínimo 3), sem contar o autor.
function conferirChuva(servidor, msg) {
  if (msg.medalha || !msg.reacoes) return;
  const quem = new Set(Object.values(msg.reacoes).flat()); quem.delete(msg.usuario);
  if (quem.size >= Math.max(3, Math.min(5, servidor.membros.length - 1))) medalhas.secreta(msg.usuario, 's_chuva');
}

app.post('/servidores/:id/canais/:canalId/mensagens', rota((req, res, usuario, sessao) => {
  const servidor = exigirCanalTexto(req.params.id, req.params.canalId, usuario);
  exigirRitmo(usuario);
  exigirEmote(usuario, (req.body || {}).texto, 3);
  const msg = conversas.enviar(chaveCanal(req.params.id, req.params.canalId), {
    usuario, nome: nomeDoAutor(req, sessao, usuario), avatar: sessao ? (sessao.perfil.avatar || '') : '', texto: (req.body || {}).texto,
  });
  metricas.contar('msgCanal');
  estatisticas.contarMensagem(usuario);
  medalhas.mensagem(usuario);
  res.status(201).json({ mensagem: mensagemPublica(msg) });
  avisarCanal(req.params.id, req.params.canalId, usuario, msg);
  secretasDoCanal(servidor, req.params.canalId, usuario);
}));

// ---- Imagens, GIFs e prints no chat (veja imagensservidor.js) ----
const enviosDeImagem = new Map(); // usuario -> [horários]
// Limite por pessoa por dia: sem ele, uma pessoa sozinha enchia o espaço das imagens de todo mundo.
const IMAGENS_DIA_MB = Number(process.env.IMAGENS_DIA_MB) > 0 ? Number(process.env.IMAGENS_DIA_MB) : 200;
const imagensNoDia = new Map(); // usuario -> { dia, bytes }
setInterval(() => { const h = diaDe(Date.now()); for (const [u, x] of imagensNoDia) if (x.dia !== h) imagensNoDia.delete(u); }, 3600000).unref();
const medida = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n <= 20000 ? n : undefined; };
function enviarComImagem(chave, usuario, sessao, req) {
  if (!adminExtra.recursoLigado('imagens')) throw new ErroRegra(503, 'O envio de imagens está desligado no momento pelo administrador.');
  const t = Date.now();
  const recentes = (enviosDeImagem.get(usuario) || []).filter((x) => t - x < 60000);
  if (recentes.length >= 8) throw new ErroRegra(429, 'Calma! Muitas imagens enviadas de uma vez.');
  exigirRitmo(usuario);
  const corpo = req.body || {};
  exigirEmote(usuario, corpo.texto, 3);
  const hoje = diaDe(t);
  const usado = imagensNoDia.get(usuario);
  const jaUsou = usado && usado.dia === hoje ? usado.bytes : 0;
  const tamanho = [corpo.dados, corpo.compacta].reduce((n, x) => n + (typeof x === 'string' ? Math.floor(x.length * 3 / 4) : 0), 0);
  if (jaUsou + tamanho > IMAGENS_DIA_MB * 1048576) throw new ErroRegra(429, `Você já enviou ${IMAGENS_DIA_MB} MB de imagens hoje. Amanhã libera de novo.`);
  const img = imagensDoChat.guardar(chave, corpo.dados, corpo.compacta);
  imagensNoDia.set(usuario, { dia: hoje, bytes: jaUsou + tamanho });
  recentes.push(t); enviosDeImagem.set(usuario, recentes);
  let msg;
  try {
    msg = conversas.enviar(chave, { usuario, nome: nomeDoAutor(req, sessao, usuario), avatar: sessao ? (sessao.perfil.avatar || '') : '', texto: corpo.texto, imagem: { ...img, w: medida(corpo.largura), h: medida(corpo.altura) } });
  } catch (e) { imagensDoChat.remover(chave, img); throw e; }
  metricas.contar('imagensChat');
  estatisticas.contarMensagem(usuario);
  medalhas.mensagem(usuario);
  return { publica: mensagemPublica(msg), msg };
}
function entregarImagem(chave, seq, res) {
  const m = conversas.mensagem(chave, seq);
  if (!m || !m.imagem) throw new ErroRegra(404, 'Imagem não encontrada.');
  res.json(imagensDoChat.obter(chave, m.imagem));
}
setInterval(() => { const t = Date.now(); for (const [u, l] of enviosDeImagem) if (!l.some((x) => t - x < 60000)) enviosDeImagem.delete(u); }, 60000).unref();

app.post('/servidores/:id/canais/:canalId/imagens', rota((req, res, usuario, sessao) => {
  const servidor = exigirCanalTexto(req.params.id, req.params.canalId, usuario);
  const r = enviarComImagem(chaveCanal(req.params.id, req.params.canalId), usuario, sessao, req);
  res.status(201).json({ mensagem: r.publica });
  avisarCanal(req.params.id, req.params.canalId, usuario, r.msg);
  secretasDoCanal(servidor, req.params.canalId, usuario);
}));
app.get('/servidores/:id/canais/:canalId/mensagens/:seq/imagem', rota((req, res, usuario) => {
  exigirCanalTexto(req.params.id, req.params.canalId, usuario);
  entregarImagem(chaveCanal(req.params.id, req.params.canalId), inteiro(req.params.seq), res);
}));

app.patch('/servidores/:id/canais/:canalId/mensagens/:seq', rota((req, res, usuario) => {
  exigirCanalTexto(req.params.id, req.params.canalId, usuario);
  exigirEmote(usuario, (req.body || {}).texto, 3);
  const msg = conversas.editar(chaveCanal(req.params.id, req.params.canalId), inteiro(req.params.seq), usuario, (req.body || {}).texto);
  metricas.contar('msgEditadas');
  res.json({ mensagem: mensagemPublica(msg) });
}));

app.post('/servidores/:id/canais/:canalId/mensagens/:seq/reacao', rota((req, res, usuario) => {
  const servidor = exigirCanalTexto(req.params.id, req.params.canalId, usuario);
  exigirRitmo(usuario);
  exigirReacao(chaveCanal(req.params.id, req.params.canalId), inteiro(req.params.seq), usuario, (req.body || {}).emoji);
  const msg = conversas.reagir(chaveCanal(req.params.id, req.params.canalId), inteiro(req.params.seq), usuario, (req.body || {}).emoji);
  metricas.contar('reacoes');
  if ((msg.reacoes && msg.reacoes[(req.body || {}).emoji] || []).includes(usuario)) { estatisticas.contarReacao(usuario); medalhas.reacao(usuario, `${chaveCanal(req.params.id, req.params.canalId)}#${msg.seq}`); conferirChuva(servidor, msg); }
  res.json({ mensagem: mensagemPublica(msg) });
}));

app.delete('/servidores/:id/canais/:canalId/mensagens/:seq', rota((req, res, usuario) => {
  const servidor = exigirCanalTexto(req.params.id, req.params.canalId, usuario);
  const r = conversas.apagar(chaveCanal(req.params.id, req.params.canalId), inteiro(req.params.seq), usuario, servidor.souDono);
  metricas.contar('msgApagadas');
  res.json(r);
}));

// ---- Sons do servidor (soundboard compartilhado; veja sonsservidor.js) ----
const enviosDeSom = new Map(); // usuario -> [horários]
app.get('/servidores/:id/sons', rota((req, res, usuario) => {
  repo.obter(req.params.id, usuario); // 403 se não for membro
  res.json({ sons: sonsDoServidor.listar(req.params.id) });
}));
app.post('/servidores/:id/sons', rota((req, res, usuario, sessao) => {
  repo.obter(req.params.id, usuario);
  if (!adminExtra.recursoLigado('sons')) throw new ErroRegra(503, 'O envio de sons está desligado no momento pelo administrador.');
  const t = Date.now();
  const recentes = (enviosDeSom.get(usuario) || []).filter((x) => t - x < 60000);
  if (recentes.length >= 5) throw new ErroRegra(429, 'Calma! Muitos sons enviados de uma vez.');
  recentes.push(t); enviosDeSom.set(usuario, recentes);
  const corpo = req.body || {};
  const som = sonsDoServidor.adicionar(req.params.id, { usuario, usuarioNome: nomeDoAutor(req, sessao, usuario), nome: corpo.nome, dados: corpo.dados, segundos: corpo.segundos });
  res.status(201).json({ som });
}));
app.get('/servidores/:id/sons/:som', rota((req, res, usuario) => {
  repo.obter(req.params.id, usuario);
  res.json(sonsDoServidor.obter(req.params.id, req.params.som));
}));
app.delete('/servidores/:id/sons/:som', rota((req, res, usuario) => {
  const servidor = repo.obter(req.params.id, usuario);
  res.json(sonsDoServidor.apagar(req.params.id, req.params.som, usuario, servidor.souDono));
}));
setInterval(() => { const t = Date.now(); for (const [u, l] of enviosDeSom) if (!l.some((x) => t - x < 60000)) enviosDeSom.delete(u); }, 60000).unref();

// ---- Perfil, conquistas e resumo ----
function compartilhamServidor(a, b) {
  return repo.servidoresDe(a).some((x) => x.membros.some((m) => m.usuario === b));
}
// Nome e foto de alguém pro perfil. A lista de membros do servidor guarda só o nome: antes, quem estava num
// servidor seu aparecia no perfil SEM foto. A foto vem do cadastro de pessoas (atualizado a cada login e
// quando a pessoa troca a foto) ou, se faltar, de quem está online agora.
function avatarConhecido(id) {
  const dir = amigos.existe(id) ? amigos.pessoa(id) : null;
  if (dir && dir.avatar) return dir.avatar;
  for (const mapa of presenca.values()) { const p = mapa.get(id); if (p && p.avatar) return p.avatar; }
  return '';
}
function nomeEAvatar(id) {
  const avatar = avatarConhecido(id);
  for (const x of repo.servidoresDe(id)) { const m = x.membros.find((q) => q.usuario === id); if (m) return { nome: m.nome, avatar }; }
  const p = amigos.pessoa(id); return { nome: p.nome, avatar };
}
// Só o nome; quem ainda não tem nome conhecido vira "Alguém" (o cadastro devolve o ID do Discord nesse caso).
const nomeSemId = (id) => { const n = String(nomeEAvatar(id).nome || ''); return !n || n === id || /^discord:\d+$/.test(n) ? 'Alguém' : n; };
app.get('/perfil/:id', rota((req, res, usuario) => {
  const id = idPessoa(req.params.id);
  const meu = id === usuario;
  if (!meu) {
    if (!compartilhamServidor(usuario, id) && !amigos.saoAmigos(usuario, id)) throw new ErroRegra(404, 'Pessoa não encontrada.');
    if (estatisticas.ehPrivado(id)) throw new ErroRegra(403, 'Esta pessoa deixou o perfil privado.');
  }
  const resumo = estatisticas.resumoCompleto(id);
  const x = medalhas.direitos(id);
  const quem = nomeEAvatar(id);
  // No perfil de outra pessoa, só aparece quem você também poderia ver (não quem deixou o perfil privado, nem um desconhecido).
  const podeVer = (u) => meu || u === usuario || (!estatisticas.ehPrivado(u) && (compartilhamServidor(usuario, u) || amigos.saoAmigos(usuario, u)));
  const parceiros = resumo.topParceiros.filter((p) => podeVer(p.usuario)).map((p) => ({ nome: nomeSemId(p.usuario), s: p.s }));
  res.json({
    perfil: { usuario: id, nome: quem.nome, avatar: quem.avatar, desde: resumo.desde, meu, privado: meu ? resumo.privado : false, jogando: online(id) ? jogos.de(id) : undefined },
    numeros: { voz: resumo.voz, tela: resumo.tela, msgs: resumo.msgs, reacoes: resumo.reacoes, maiorSessao: resumo.maiorSessao, diasAtivos: resumo.diasAtivos, sequenciaAtual: resumo.sequenciaAtual, maiorSequencia: resumo.maiorSequencia },
    topJogos: resumo.topJogos, topParceiros: parceiros,
    conquistas: medalhas.situacao(id),
    // Secretas: o nome aparece para todos; como foi ganha, só para quem ganhou.
    secretas: conquistas.SECRETAS.filter((s) => x.secretas.includes(s.id)).map((s) => ({ id: s.id, titulo: s.titulo, desc: meu ? s.desc : '' })),
    totalSecretas: conquistas.SECRETAS.length,
    temporada: conquistas.TEMPORADA.map((t) => ({ id: t.id, titulo: t.titulo, desc: t.desc, quando: t.quando, vezes: x.temporada[t.id] || [] })),
    pioneiro: x.pioneiro, fundador: x.fundador, ...medalhas.visual(id, x),
  });
}));

app.get('/perfil/:id/resumo', rota((req, res, usuario) => {
  if (idPessoa(req.params.id) !== usuario) throw new ErroRegra(403, 'O resumo é só seu.');
  const r = estatisticas.resumoPeriodo(usuario, String(req.query.periodo || ''));
  if (!r) throw new ErroRegra(400, 'Período inválido.');
  const total = estatisticas.resumoCompleto(usuario);
  r.topParceiros = total.topParceiros.map((p) => ({ nome: nomeSemId(p.usuario), s: p.s }));
  res.json({ resumo: r });
}));

// Medalhas ganhas por cada membro (a lista da direita mostra embaixo do nome). Perfil privado não aparece.
const cacheConquistas = new Map(); // servidorId -> { ate, pessoas }
app.get('/servidores/:id/conquistas', rota((req, res, usuario) => {
  const servidor = repo.obter(req.params.id, usuario); // 403 se não for membro
  const c = cacheConquistas.get(servidor.id);
  if (c && c.ate > Date.now()) return res.json(c.dados);
  const pessoas = {};
  // Cargos do Estrivisor (aparecem junto das medalhas, mesmo com perfil privado): fundador = administrador, e moderador.
  // O dono do servidor o app já sabe pela lista de membros.
  const cargos = {};
  for (const m of servidor.membros) {
    if (acesso.ehAdmin(m.usuario)) cargos[m.usuario] = ['fundador'];
    else if (ehEquipe(m.usuario)) cargos[m.usuario] = ['moderador'];
  }
  // Raridade: quantas pessoas deste servidor têm cada medalha. Quem tem perfil privado não entra.
  const quantos = {}; const situacoes = new Map(); const visuais = {};
  for (const m of servidor.membros) {
    const privado = estatisticas.ehPrivado(m.usuario);
    const x = medalhas.direitos(m.usuario);
    const v = medalhas.visual(m.usuario, x);
    if (privado) { if (x.fundador && v.moldura === 'fundador') visuais[m.usuario] = { moldura: 'fundador', cor: 'fundador' }; continue; }
    // vivos = emotes que ela já tem de prata para cima (aparecem animados)
    const vivos = medalhas.emotesDe(x).filter((e) => e.nivel >= 2).map((e) => e.id);
    if (v.moldura || x.pioneiro || v.destaque || v.cor || vivos.length) visuais[m.usuario] = { moldura: v.moldura || undefined, pioneiro: x.pioneiro || undefined, cor: v.cor || undefined, destaque: v.destaque || undefined, destaqueNivel: x.niveis[v.destaque] || undefined, vivos: vivos.length ? vivos : undefined };
    const lista = medalhas.situacao(m.usuario).filter((c2) => c2.ganha).map((c2) => ({ id: c2.id, nivel: c2.nivel, unico: c2.niveis === 1 || undefined, icone: c2.icone, titulo: c2.titulo, desc: c2.desc }))
      .concat(x.secretas.map((id) => ({ id, nivel: 0, secreta: true, icone: '👻', titulo: TITULOS_MEDALHAS[id] })).filter((c2) => c2.titulo))
      .concat(Object.keys(x.temporada).map((id) => ({ id, nivel: 0, temporada: true, icone: '🎖️', titulo: TITULOS_MEDALHAS[id], desc: (conquistas.TEMPORADA.find((t) => t.id === id) || {}).desc })).filter((c2) => c2.titulo));
    lista.forEach((c2) => { quantos[c2.id] = (quantos[c2.id] || 0) + 1; });
    if (lista.length) situacoes.set(m.usuario, { lista, vitrine: v.vitrine });
  }
  // As escolhidas pela pessoa primeiro; depois as de maior nível e as mais raras. "Casca quebrada" fica por último.
  const peso = (c2) => (c2.secreta || c2.temporada ? 2.5 : c2.id === 'novato' ? 0 : c2.id === 'amanhecer' ? 2 : c2.nivel);
  for (const [u, { lista, vitrine }] of situacoes) {
    const vez = (c2) => { const n = vitrine.indexOf(c2.id); return n < 0 ? 99 : n; };
    pessoas[u] = lista.sort((a, b) => vez(a) - vez(b) || peso(b) - peso(a) || quantos[a.id] - quantos[b.id]);
  }
  const dados = { pessoas, cargos, quantos, visuais };
  cacheConquistas.set(servidor.id, { ate: Date.now() + 60000, dados });
  if (cacheConquistas.size > 200) cacheConquistas.delete(cacheConquistas.keys().next().value);
  res.json(dados);
}));

// Aviso de medalha nova, com o texto pronto. A secreta conta ao dono como foi ganha.
function avisoPublico(a) {
  if (a.temporada) { const t = conquistas.TEMPORADA.find((x) => x.id === a.id) || {}; return { id: a.id, nivel: 0, temporada: true, titulo: `${t.titulo || a.id}`, desc: t.desc || '' }; }
  const c = a.secreta ? conquistas.SECRETAS.find((x) => x.id === a.id) : conquistas.LISTA.find((x) => x.id === a.id);
  return { id: a.id, nivel: a.nivel, secreta: a.secreta || undefined, unico: a.unico || undefined, titulo: c ? c.titulo : a.id, desc: !c ? '' : a.secreta ? c.desc : c.desc(c.metas[Math.max(0, a.nivel - 1)]) };
}
// Tudo que é da pessoa: o que ganhou, o que pode usar e o que escolheu (tela "Medalhas" e seletor de emotes).
function minhasMedalhas(usuario) {
  const x = medalhas.direitos(usuario);
  const meus = medalhas.moldurasDe(x);
  const emotes = Object.fromEntries(medalhas.emotesDe(x).map((e) => [e.id, e.nivel]));
  return {
    molduras: conquistas.MOLDURAS.filter((k) => k.id !== 'fundador' || x.fundador).map((k) => ({ id: k.id, titulo: k.titulo, como: k.como, tem: meus.includes(k.id) })),
    emotes: conquistas.EMOTES.filter((e) => e.id !== 'chefe' || x.fundador).map((e) => ({ id: e.id, titulo: e.titulo, de: TITULOS_MEDALHAS[e.de] || { secreta: 'uma medalha secreta', fundador: 'Fundador' }[e.de], nivel: emotes[e.id] || 0 })),
    cores: conquistas.CORES_NOME.filter((k) => k.id !== 'fundador' || x.fundador).map((k) => ({ id: k.id, titulo: k.titulo, como: k.como, tem: medalhas.coresDe(x).includes(k.id) })),
    ...medalhas.visual(usuario, x),
  };
}
app.get('/conta/medalhas', rota((req, res, usuario) => { res.json(minhasMedalhas(usuario)); }));
app.post('/conta/medalhas', rota((req, res, usuario) => {
  const b = req.body || {};
  if (!medalhas.escolher(usuario, { moldura: b.moldura === undefined ? undefined : String(b.moldura), vitrine: b.vitrine, destaque: b.destaque === undefined ? undefined : String(b.destaque), cor: b.cor === undefined ? undefined : String(b.cor) })) throw new ErroRegra(400, 'Você ainda não tem essa medalha ou moldura.');
  for (const s of repo.servidoresDe(usuario)) cacheConquistas.delete(s.id);
  res.json(minhasMedalhas(usuario));
}));
app.post('/conta/medalhas/vistas', rota((req, res, usuario) => { medalhas.avisosVistos(usuario, (req.body || {}).quantas); res.json({ ok: true }); }));
// O som do soundboard toca direto entre os apps: o app avisa que tocou. Vale só em chamada com mais alguém.
app.post('/servidores/:id/tocou-som', rota((req, res, usuario) => {
  const servidor = repo.obter(req.params.id, usuario);
  const eu = (presenca.get(servidor.id) || new Map()).get(usuario);
  if (eu && eu.canalVoz && eu.ultimo > Date.now() - TTL_PRESENCA_MS && quantosNoCanal(servidor.id, eu.canalVoz, usuario) > 0) medalhas.som(usuario);
  res.json({ ok: true });
}));

// Destaques da semana (esta e a passada) e a meta do mês.
app.get('/servidores/:id/semana', rota((req, res, usuario) => {
  const servidor = repo.obter(req.params.id, usuario);
  conferirMeta(servidor, true); // antes de responder: se bateu agora, o aviso sai no chat
  const membros = servidor.membros.map((m) => m.usuario);
  const comNome = (s) => ({ ...s, destaques: s.destaques.map((d) => ({ ...d, nome: (servidor.membros.find((m) => m.usuario === d.usuario) || {}).nome || '?', avatar: avatarConhecido(d.usuario) })) });
  res.json({ esta: comNome(medalhas.semana(membros, 0)), passada: comNome(medalhas.semana(membros, 1)), meta: medalhas.meta(membros) });
}));

// ---- Pioneiros: o servidor sugere por ordem de entrada e o administrador confirma ----
app.get('/admin/pioneiros', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  const datas = new Map();
  const ver = (u, t) => { if (u && t > 0 && (!datas.has(u) || t < datas.get(u))) datas.set(u, t); };
  for (const s of repo.listarTodos()) for (const m of repo.servidorPorId(s.id).membros) ver(m.usuario, m.entrouEm);
  for (const [u, p] of estatisticas.todas()) ver(u, p.desde);
  const sugestao = [...datas].filter(([, t]) => t < conquistas.PIONEIRO_ATE)
    .sort((a, b) => Number(acesso.ehAdmin(b[0])) - Number(acesso.ehAdmin(a[0])) || a[1] - b[1]).slice(0, 200)
    .map(([u, desde]) => ({ usuario: u, nome: nomeEAvatar(u).nome || u, desde }));
  res.json({ confirmados: medalhas.pioneiros().map((x) => ({ ...x, nome: nomeEAvatar(x.usuario).nome || x.usuario })), sugestao, ate: conquistas.PIONEIRO_ATE });
}));
app.post('/admin/pioneiros', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  const lista = (req.body || {}).usuarios;
  if (!Array.isArray(lista) || lista.length > 200 || new Set(lista).size !== lista.length) throw new ErroRegra(400, 'Lista inválida.');
  const ids = lista.map(idPessoa);
  medalhas.definirPioneiros(ids);
  cacheConquistas.clear();
  auditar(usuario, 'pioneiros', '', `${ids.length} pessoas`);
  res.json({ confirmados: medalhas.pioneiros() });
}));

// ---- Prévia de links (o servidor abre a página; veja previa.js) ----
const previaLinks = criarPrevia();
const pedidosPrevia = new Map(); // usuario -> [horários]
app.post('/previa', rota(async (req, res, usuario) => {
  if (!adminExtra.recursoLigado('previas')) return res.json({ previa: null }); // desligada pelo administrador
  const t = Date.now();
  const recentes = (pedidosPrevia.get(usuario) || []).filter((x) => t - x < 60000);
  if (recentes.length >= 20) throw new ErroRegra(429, 'Muitas prévias de uma vez.');
  recentes.push(t); pedidosPrevia.set(usuario, recentes);
  const url = (req.body || {}).url;
  if (typeof url !== 'string' || url.length > 600) throw new ErroRegra(400, 'Link inválido.');
  const previa = await previaLinks.obter(url);
  if (previa) metricas.contar('previasLink');
  res.json({ previa: previa || null });
}));
setInterval(() => { const t = Date.now(); for (const [u, l] of pedidosPrevia) if (!l.some((x) => t - x < 60000)) pedidosPrevia.delete(u); }, 60000).unref();

// ---- Amigos ----
app.get('/amigos', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  visto.set(usuario, Date.now());
  const l = amigos.listar(usuario);
  res.json({
    codigo: amigos.meuCodigo(usuario),
    amigos: l.amigos.map((p) => ({ ...p, online: online(p.usuario), emVoz: online(p.usuario) && emVoz(p.usuario), ultimaDm: conversas.ultimaSeq(chaveDm(usuario, p.usuario)) })),
    recebidos: l.recebidos,
    enviados: l.enviados,
  });
}));

app.post('/amigos/codigo/trocar', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  res.json({ codigo: amigos.trocarCodigo(usuario) });
}));

app.post('/amigos/pedir', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  const { codigo } = req.body || {};
  const alvoDireto = typeof (req.body || {}).usuario === 'string' ? idPessoa(req.body.usuario) : undefined;
  let alvo = null;
  if (typeof codigo === 'string' && codigo.trim()) {
    alvo = amigos.porCodigo(codigo);
  } else if (typeof alvoDireto === 'string') {
    // Pelo menu de uma pessoa: só vale pra quem divide um servidor com você.
    const emComum = repo.listarMeus(usuario).some((s) => s.membros.some((m) => m.usuario === alvoDireto));
    if (!emComum) throw new ErroRegra(403, 'Você só pode adicionar quem está num servidor com você.');
    alvo = alvoDireto;
  }
  if (!alvo) throw new ErroRegra(404, 'Não encontrei ninguém com esse código.');
  const resultado = amigos.pedir(usuario, alvo);
  if (resultado === 'amigos') metricas.contar('amizades');
  res.json({ resultado, pessoa: amigos.pessoa(alvo) });
}));

app.post('/amigos/aceitar', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  amigos.aceitar(usuario, idPessoa((req.body || {}).usuario));
  metricas.contar('amizades');
  res.json({ ok: true });
}));

app.post('/amigos/recusar', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  amigos.recusar(usuario, idPessoa((req.body || {}).usuario));
  res.json({ ok: true });
}));

app.delete('/amigos/:outro', rota(async (req, res, usuario, sessao) => {
  exigirSessao(sessao);
  const outro = idPessoa(req.params.outro);
  amigos.remover(usuario, outro);
  // Deixaram de ser amigos: a ligação entre as duas (tocando ou em andamento) acaba na hora.
  const salas = chamadas.encerrarDe(usuario, outro);
  res.json({ ok: true });
  for (const u of [usuario, outro]) desconectar(salas, u);
}));

// ---- Ligações entre amigos ("📞 Ligar") ----
// A outra pessoa fica sabendo pelo app (que pergunta a cada poucos segundos) e, no celular, por notificação.
// Se ninguém atender, fica "📞 Chamada perdida" na conversa das duas.
const chamadas = criarChamadas({
  aoTerminarSemAtender: (c) => {
    try {
      if (!amigos.saoAmigos(c.de, c.para)) return;
      const p = amigos.pessoa(c.de) || {};
      conversas.enviar(chaveDm(c.de, c.para), { usuario: c.de, nome: c.deNome || p.nome || c.de, avatar: p.avatar || '', texto: '📞 Chamada perdida' });
    } catch (e) { console.error('[chamadas]', e.message); }
  },
});
const ultimaLigacao = new Map(); // usuario -> horário (freio: uma ligação nova a cada 3 s)
setInterval(() => {
  chamadas.varrer();
  const t = Date.now();
  for (const [u, h] of ultimaLigacao) if (t - h > 60000) ultimaLigacao.delete(u); // o freio só precisa dos últimos segundos
}, 5000).unref();

app.post('/chamadas', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  const para = idPessoa((req.body || {}).amigo);
  exigirAmigo(usuario, para);
  const t = Date.now();
  if (t - (ultimaLigacao.get(usuario) || 0) < 3000) throw new ErroRegra(429, 'Espere um pouco antes de ligar de novo.');
  ultimaLigacao.set(usuario, t);
  const alvo = amigos.pessoa(para) || {};
  const c = chamadas.ligar(usuario, para, { deNome: sessao.perfil.nome || usuario, paraNome: alvo.nome || '' });
  res.status(201).json({ chamada: c });
  if (notificacoes.ativo()) {
    notificacoes.avisar({ tipo: 'chamada', para, autor: usuario, autorNome: c.deNome })
      .catch((e) => console.error('[notificações]', e.message));
  }
}));

app.get('/chamadas', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  const s = chamadas.situacaoDe(usuario);
  // Foto de quem está ligando (vem da conta, nunca do que o app mandou).
  const recebendo = s.recebendo.map((c) => ({ ...c, deAvatar: (amigos.pessoa(c.de) || {}).avatar || '' }));
  // Esta consulta rápida também avisa se tem uma mensagem de susto esperando (só o id).
  // ...e se alguém da equipe (ou o dono do servidor) mandou a pessoa pra outro canal de voz.
  let mover = null;
  const m = movimentos.get(usuario);
  // Só o aparelho que está na chamada recebe (com PC e celular abertos, o outro pegava o aviso e ninguém trocava de canal).
  const naSala = m && (presenca.get(m.servidorId) || new Map()).get(usuario);
  const outroAparelho = naSala && naSala.canalVoz && naSala.aparelho && naSala.aparelho !== sessao.hash;
  if (m && !outroAparelho) { movimentos.delete(usuario); if (Date.now() - m.ts <= VALIDADE_MOVIMENTO_MS) mover = { servidorId: m.servidorId, canalId: m.canalId, por: m.por }; }
  res.json({ recebendo, minhas: s.minhas, susto: sustos.pendenteDe(usuario), mover });
}));

// ---- Mensagem de susto (só a equipe manda; cada pessoa pode desligar) ----
const sustos = criarSustos({ arquivo: path.join(path.dirname(ARQUIVO_DADOS), 'sustos.json') });
const ultimoSusto = new Map(); // quem mandou -> horário (freio: um a cada 5 s)
app.post('/admin/sustos', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  exigirEquipe(usuario);
  const b = req.body || {};
  const para = idPessoa(b.para);
  if (!para || acesso.situacao(para).estado !== 'ok') throw new ErroRegra(404, 'Pessoa não encontrada ou sem acesso.');
  const t = Date.now();
  if (t - (ultimoSusto.get(usuario) || 0) < 5000) throw new ErroRegra(429, 'Espere uns segundos antes de mandar outro susto.');
  sustos.enviar(usuario, para, { imagem: b.imagem, som: b.som, deNome: sessao.perfil.nome || '' });
  ultimoSusto.set(usuario, t);
  auditar(usuario, 'susto', para, b.som ? 'imagem com som' : 'imagem');
  res.json({ ok: true, online: online(para) });
}));
app.get('/sustos/:id', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  res.json(sustos.pegar(String(req.params.id), usuario));
}));
app.post('/servidores/:id/mover', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  const servidor = repo.obter(req.params.id, usuario); // 403 se não for membro
  if (!servidor.souDono && !ehEquipe(usuario)) throw new ErroRegra(403, 'Só o dono do servidor, administradores e moderadores podem mover pessoas.');
  const alvo = idPessoa((req.body || {}).usuario);
  const canalId = String((req.body || {}).canal || '');
  const canal = servidor.canais.find((c) => c.id === canalId && c.tipo === 'voz');
  if (!canal) throw new ErroRegra(404, 'Canal de voz não encontrado.');
  if (!servidor.membros.some((m) => m.usuario === alvo)) throw new ErroRegra(404, 'Essa pessoa não é deste servidor.');
  const p = presenca.has(servidor.id) ? presenca.get(servidor.id).get(alvo) : null;
  if (!p || !p.canalVoz || p.ultimo < Date.now() - TTL_PRESENCA_MS) throw new ErroRegra(409, 'Essa pessoa não está num canal de voz deste servidor.');
  if (p.canalVoz === canal.id) throw new ErroRegra(409, 'Essa pessoa já está nesse canal.');
  movimentos.set(alvo, { servidorId: servidor.id, canalId: canal.id, por: (sessao.perfil.nome || '').slice(0, 40), ts: Date.now() });
  passesMovimento.set(`${alvo}|${salaDoCanal(servidor.id, canal.id)}`, Date.now() + VALIDADE_MOVIMENTO_MS);
  if (!servidor.souDono) auditar(usuario, 'mover', alvo, `${servidor.nome} → ${canal.nome}`);
  res.json({ ok: true });
}));

// ---- Prévia da transmissão: uma "foto" pequena do que a pessoa está transmitindo ----
// Quem transmite manda uma imagem pequena (JPEG) a cada ~15 s; quem é do servidor vê no menu da pessoa.
// Fica só na memória e some em 1 minuto (ou quando a transmissão para).
const previasTela = new Map(); // `${servidorId}|${usuario}` -> { imagem: Buffer, ts }
const VALIDADE_PREVIA_MS = 60 * 1000;
setInterval(() => { const t = Date.now(); for (const [k, v] of previasTela) if (t - v.ts > VALIDADE_PREVIA_MS) previasTela.delete(k); }, 20000).unref();
app.post('/servidores/:id/previa-tela', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  const servidor = repo.obter(req.params.id, usuario);
  const texto = (req.body || {}).imagem;
  if (texto === null) { previasTela.delete(`${servidor.id}|${usuario}`); return res.json({ ok: true }); }
  // Freio: o app manda uma a cada 10 s; mais rápido que 3 s é ignorado (sem gastar memória nem processador).
  const anterior = previasTela.get(`${servidor.id}|${usuario}`);
  if (anterior && Date.now() - anterior.ts < 3000) return res.json({ ok: true });
  if (typeof texto !== 'string' || texto.length > 160000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(texto)) throw new ErroRegra(400, 'Prévia inválida.');
  const b = Buffer.from(texto, 'base64');
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) throw new ErroRegra(415, 'A prévia precisa ser JPEG.');
  previasTela.set(`${servidor.id}|${usuario}`, { imagem: b, ts: Date.now() });
  res.json({ ok: true });
}));
app.get('/servidores/:id/previa-tela/:usuario', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  const servidor = repo.obter(req.params.id, usuario); // só quem é do servidor
  const alvo = idPessoa(req.params.usuario);
  const v = previasTela.get(`${servidor.id}|${alvo}`);
  const p = presenca.has(servidor.id) ? presenca.get(servidor.id).get(alvo) : null;
  if (!v || Date.now() - v.ts > VALIDADE_PREVIA_MS || !p || !p.transmitindo) throw new ErroRegra(404, 'Sem prévia.');
  // Canal com aprovação (o dono escolhe quem entra): a prévia é só de quem está nele, do dono e da equipe.
  // Sem isso, qualquer membro do servidor via o que passava num canal fechado.
  const canalDele = servidor.canais.find((c) => c.id === p.canalVoz);
  if (alvo !== usuario && canalDele && canalDele.aprovacao === true && !servidor.souDono && !ehEquipe(usuario)) {
    const eu = presenca.get(servidor.id).get(usuario);
    if (!eu || eu.canalVoz !== p.canalVoz || eu.ultimo < Date.now() - TTL_PRESENCA_MS) {
      throw new ErroRegra(403, 'Esse canal precisa de aprovação: a prévia é só pra quem está nele.');
    }
  }
  res.json({ imagem: `data:image/jpeg;base64,${v.imagem.toString('base64')}`, ts: v.ts });
}));

// A foto do Discord fica guardada desde o login. Quando a pessoa troca a foto no Discord, o app
// (que vê o Discord aberto no PC) manda o código da foto nova; o servidor só aceita se o link
// dessa foto existe de verdade no Discord pra ESTA conta (ninguém usa a foto de outra pessoa).
const ultimaFoto = new Map(); // usuario -> horário (uma conferência por minuto)
app.post('/conta/avatar', rota(async (req, res, usuario, sessao) => {
  exigirSessao(sessao);
  const m = /^discord:(\d{5,25})$/.exec(usuario);
  if (sessao.tipo !== 'discord' || !m) throw new ErroRegra(400, 'Só contas do Discord têm foto do Discord.');
  const hash = (req.body || {}).avatar;
  if (hash !== null && (typeof hash !== 'string' || !/^(a_)?[0-9a-f]{32}$/.test(hash))) throw new ErroRegra(400, 'Foto inválida.');
  const perfil = montarPerfilDiscord({ id: m[1], global_name: sessao.perfil.nome || 'x', avatar: hash });
  if (!perfil) throw new ErroRegra(400, 'Foto inválida.');
  if (perfil.avatar === sessao.perfil.avatar) return res.json({ avatar: perfil.avatar });
  const agora = Date.now();
  if (agora - (ultimaFoto.get(usuario) || 0) < 60 * 1000) throw new ErroRegra(429, 'Espere um pouco.');
  ultimaFoto.set(usuario, agora);
  if (hash) {
    let ok = false;
    try {
      const r = await fetch(perfil.avatar, { redirect: 'error', signal: AbortSignal.timeout(5000) });
      ok = r.status === 200 && /^image\//.test(r.headers.get('content-type') || '');
      try { await r.body?.cancel(); } catch (e) { /* só precisava saber se existe */ }
    } catch (e) { ok = false; }
    if (!ok) throw new ErroRegra(422, 'O Discord não confirmou essa foto.');
  }
  sessoes.atualizarAvatar(usuario, perfil.avatar);
  amigos.registrar(usuario, { nome: sessao.perfil.nome, avatar: perfil.avatar });
  res.json({ avatar: perfil.avatar });
}));

app.get('/conta/sustos', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  res.json({ receber: sustos.recebe(usuario) });
}));
app.post('/conta/sustos', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  const receber = (req.body || {}).receber;
  if (typeof receber !== 'boolean') throw new ErroRegra(400, 'Valor inválido.');
  sustos.definirReceber(usuario, receber);
  res.json({ receber: sustos.recebe(usuario) });
}));

// Perfil privado: a escolha fica na conta e vale para todos os aparelhos. "naConta" = a pessoa já escolheu por aqui
// (enquanto não, o app novo traz para a conta a marcação que estava guardada só no aparelho).
app.get('/conta/privacidade', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  res.json(estatisticas.privacidade(usuario));
}));
app.post('/conta/privacidade', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  const { perfilPrivado } = req.body || {};
  if (typeof perfilPrivado !== 'boolean') throw new ErroRegra(400, 'Valor inválido.');
  estatisticas.definirPrivado(usuario, perfilPrivado);
  for (const s of repo.servidoresDe(usuario)) cacheConquistas.delete(s.id); // as medalhas somem (ou voltam) na hora
  res.json(estatisticas.privacidade(usuario));
}));

// Atender, entrar (quem ligou, depois que atenderam), recusar e desligar.
async function tokenDaChamada(sala, usuario, sessao) {
  return { token: await criarToken(usuario, sala, sessao.perfil.nome || usuario, sessao.perfil.avatar || '', sessao.perfil.nome), url: LIVEKIT_URL };
}
app.post('/chamadas/:id/aceitar', rota(async (req, res, usuario, sessao) => {
  exigirSessao(sessao);
  exigirAmigo(usuario, chamadas.quemLigou(req.params.id, usuario)); // confere antes de mudar a ligação
  const c = chamadas.aceitar(req.params.id, usuario);
  res.json({ chamada: { ...c, sala: undefined }, ...(await tokenDaChamada(c.sala, usuario, sessao)) });
}));
app.post('/chamadas/:id/entrar', rota(async (req, res, usuario, sessao) => {
  exigirSessao(sessao);
  const sala = chamadas.salaPara(req.params.id, usuario);
  res.json(await tokenDaChamada(sala, usuario, sessao));
}));
app.post('/chamadas/:id/recusar', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  res.json({ chamada: chamadas.recusar(req.params.id, usuario) });
}));
app.post('/chamadas/:id/encerrar', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  res.json({ chamada: chamadas.encerrar(req.params.id, usuario) });
}));

// ---- Mensagens diretas (só entre amigos) ----
app.get('/dm/:outro/mensagens', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao); exigirAmigo(usuario, req.params.outro);
  res.json(listarMensagens(chaveDm(usuario, req.params.outro), req));
}));

app.post('/dm/:outro/mensagens', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao); exigirAmigo(usuario, req.params.outro);
  exigirRitmo(usuario);
  exigirEmote(usuario, (req.body || {}).texto, 3);
  const msg = conversas.enviar(chaveDm(usuario, req.params.outro), {
    usuario, nome: nomeDoAutor(req, sessao, usuario), avatar: sessao.perfil.avatar || '', texto: (req.body || {}).texto,
  });
  metricas.contar('msgDm');
  estatisticas.contarMensagem(usuario);
  medalhas.mensagem(usuario);
  res.status(201).json({ mensagem: mensagemPublica(msg) });
  avisarDm(usuario, req.params.outro, msg);
}));

app.post('/dm/:outro/imagens', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao); exigirAmigo(usuario, req.params.outro);
  const r = enviarComImagem(chaveDm(usuario, req.params.outro), usuario, sessao, req);
  res.status(201).json({ mensagem: r.publica });
  avisarDm(usuario, req.params.outro, r.msg);
}));
app.get('/dm/:outro/mensagens/:seq/imagem', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao); exigirAmigo(usuario, req.params.outro);
  entregarImagem(chaveDm(usuario, req.params.outro), inteiro(req.params.seq), res);
}));

app.patch('/dm/:outro/mensagens/:seq', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao); exigirAmigo(usuario, req.params.outro);
  exigirEmote(usuario, (req.body || {}).texto, 3);
  const msg = conversas.editar(chaveDm(usuario, req.params.outro), inteiro(req.params.seq), usuario, (req.body || {}).texto);
  metricas.contar('msgEditadas');
  res.json({ mensagem: mensagemPublica(msg) });
}));

app.post('/dm/:outro/mensagens/:seq/reacao', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao); exigirAmigo(usuario, req.params.outro);
  exigirRitmo(usuario);
  exigirReacao(chaveDm(usuario, req.params.outro), inteiro(req.params.seq), usuario, (req.body || {}).emoji);
  const msg = conversas.reagir(chaveDm(usuario, req.params.outro), inteiro(req.params.seq), usuario, (req.body || {}).emoji);
  metricas.contar('reacoes');
  if ((msg.reacoes && msg.reacoes[(req.body || {}).emoji] || []).includes(usuario)) { estatisticas.contarReacao(usuario); medalhas.reacao(usuario, `${chaveDm(usuario, req.params.outro)}#${msg.seq}`); }
  res.json({ mensagem: mensagemPublica(msg) });
}));

app.delete('/dm/:outro/mensagens/:seq', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao); exigirAmigo(usuario, req.params.outro);
  const r = conversas.apagar(chaveDm(usuario, req.params.outro), inteiro(req.params.seq), usuario, false);
  metricas.contar('msgApagadas');
  res.json(r);
}));


// ============================================================
// Termos de uso (aceite) e denúncias — qualquer pessoa liberada
// ============================================================
app.get('/termos', rota((req, res, usuario) => {
  res.json({ versao: VERSAO_TERMOS, aceito: acesso.aceitou(usuario, VERSAO_TERMOS), exigido: EXIGIR_ACEITE });
}, { semAceite: true }));

app.post('/termos/aceitar', rota((req, res, usuario) => {
  const { versao, maior18 } = req.body || {};
  if (maior18 !== true) throw new ErroRegra(400, 'É preciso confirmar que você tem 18 anos ou mais.');
  if (versao !== VERSAO_TERMOS) throw new ErroRegra(409, 'Os termos mudaram. Atualize o Estrivisor para a versão mais nova.');
  acesso.aceitar(usuario, VERSAO_TERMOS);
  res.json({ ok: true });
}, { semAceite: true }));

app.post('/denuncias', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  const b = req.body || {};
  const eu = sessao.perfil.nome || usuario;
  const nomeDe = (u) => (amigos.pessoa(u) || {}).nome || u;
  let alvo; let origem = null; let contexto = [];
  if (b.tipo === 'pessoa') {
    alvo = String(b.alvo || '');
    if (!/^(discord|local):[A-Za-z0-9-]{1,40}$/.test(alvo) || !amigos.existe(alvo)) throw new ErroRegra(404, 'Pessoa não encontrada.');
  } else if (b.tipo === 'mensagem') {
    const seq = inteiro(b.seq);
    if (!seq) throw new ErroRegra(400, 'Mensagem inválida.');
    let chave;
    if (b.origem === 'dm') {
      const outro = String(b.outro || '');
      exigirAmigo(usuario, outro);
      chave = chaveDm(usuario, outro);
      origem = { tipo: 'dm', chave, seq, outro, outroNome: nomeDe(outro) };
    } else {
      const servidor = exigirCanalTexto(String(b.servidorId || ''), String(b.canalId || ''), usuario);
      chave = chaveCanal(servidor.id, b.canalId);
      const canal = servidor.canais.find((c) => c.id === b.canalId);
      origem = { tipo: 'canal', chave, seq, servidorId: servidor.id, servidorNome: servidor.nome, canalId: canal.id, canalNome: canal.nome };
    }
    contexto = conversas.contexto(chave, seq, 5);
    if (!contexto) throw new ErroRegra(404, 'Essa mensagem não existe mais.');
    alvo = contexto.find((m) => m.seq === seq).usuario;
  } else {
    throw new ErroRegra(400, 'Denúncia inválida.');
  }
  if (acesso.ehAdmin(alvo)) throw new ErroRegra(400, 'Esta pessoa é administradora do Estrivisor. Se há um problema, escreva para estrivisor@gmail.com.');
  moderacao.denunciar({
    de: usuario, deNome: eu, alvo, alvoNome: nomeDe(alvo), motivo: b.motivo, detalhe: limparTexto(b.detalhe, 500), origem, contexto,
  });
  metricas.contar('denuncias');
  res.json({ ok: true });
}));

// ============================================================
// Administração (só administradores)
// ============================================================
// Equipe = administrador ou moderador. O moderador cuida só de pedidos de acesso, denúncias e advertências.
// Moderador só vale com o acesso em dia (banido, suspenso ou removido não modera, mesmo que o cargo tenha ficado).
const ehEquipe = (usuario) => acesso.ehAdmin(usuario) || (adminExtra.ehModerador(usuario) && acesso.situacao(usuario).estado === 'ok');
function exigirEquipe(usuario) {
  if (!ehEquipe(usuario)) throw new ErroRegra(403, 'Só a administração do Estrivisor pode fazer isso.');
}
function exigirAdmin(usuario) {
  if (!acesso.ehAdmin(usuario)) throw new ErroRegra(403, 'Só o administrador do Estrivisor pode fazer isso.');
}
const nomeConhecido = (u) => (amigos.pessoa(u) || {}).nome || u;
function auditar(usuario, acao, alvo, detalhe) {
  moderacao.registrar({ por: usuario, porNome: nomeConhecido(usuario), acao, alvo: alvo || '', alvoNome: alvo ? nomeConhecido(alvo) : '', detalhe });
}
// Tira a pessoa de tudo que está ligado agora (presença e chamadas de voz).
async function cortarAcesso(usuario) {
  tirarPresencaDeTodos(usuario);
  const salas = repo.servidoresDe(usuario).flatMap((s) => s.canais.map((c) => salaDoCanal(s.id, c.id)));
  salas.push(...chamadas.encerrarDe(usuario)); // ligações entre amigos também acabam
  await desconectar(salas, usuario);
}
function exigirAlvoPunivel(usuario, alvo) {
  if (!/^(discord|local):[A-Za-z0-9-]{1,40}$/.test(String(alvo || ''))) throw new ErroRegra(400, 'Pessoa inválida.');
  if (acesso.ehAdmin(alvo)) throw new ErroRegra(400, 'Administradores não podem ser punidos.');
  if (alvo === usuario) throw new ErroRegra(400, 'Você não pode fazer isso consigo mesmo.');
  if (adminExtra.ehModerador(alvo) && !acesso.ehAdmin(usuario)) throw new ErroRegra(403, 'Só o administrador pode punir um moderador.');
}
async function aplicarPunicao(usuario, { alvo, tipo, dias, motivo }) {
  exigirAlvoPunivel(usuario, alvo);
  if (!acesso.ehAdmin(usuario) && adminExtra.ehModerador(alvo)) throw new ErroRegra(403, 'Moderadores não podem punir outros moderadores. Fale com o administrador.');
  // Moderador não pode trocar uma punição mais forte por uma mais leve (ex.: um ban do administrador por 1 dia de suspensão).
  if (!acesso.ehAdmin(usuario)) {
    const atual = acesso.punicao(alvo);
    if (atual) throw new ErroRegra(409, atual.tipo === 'ban' ? 'Essa pessoa já está banida.' : 'Essa pessoa já está suspensa. Só o administrador pode mudar a punição.');
  }
  const texto = limparTexto(motivo, 200);
  if (!texto) throw new ErroRegra(400, 'Escreva o motivo.');
  let ate = null;
  if (tipo === 'suspensao') {
    const d = Number(dias);
    if (!Number.isFinite(d) || d < 1 || d > 365) throw new ErroRegra(400, 'A suspensão deve ser de 1 a 365 dias.');
    ate = Date.now() + Math.round(d) * 24 * 3600 * 1000;
  } else if (tipo !== 'ban') {
    throw new ErroRegra(400, 'Tipo de punição inválido.');
  }
  acesso.punir(alvo, { tipo, ate, motivo: texto, por: usuario, nome: nomeConhecido(alvo) });
  auditar(usuario, tipo === 'ban' ? 'banir' : 'suspender', alvo, `${texto}${ate ? ' (até ' + quando(ate) + ')' : ''}`);
  if (adminExtra.tirarModerador(alvo, { avisar: false })) auditar(usuario, 'tirar-moderador', alvo, 'perdeu o cargo junto com a punição');
  await cortarAcesso(alvo);
}

app.get('/admin/acesso', rota((req, res, usuario) => {
  exigirEquipe(usuario);
  res.json({ restrito: ACESSO_RESTRITO, ...acesso.listar(), denunciasAbertas: moderacao.abertas(), papel: acesso.ehAdmin(usuario) ? 'admin' : 'moderador' });
}));

// Resumo do painel do app: o que precisa de atenção, quem está usando agora e se está tudo funcionando.
// O moderador recebe só pedidos, denúncias e números; versões e funcionamento são do administrador.
// A versão mais nova já lançada (null se o GitHub não respondeu ainda ou se a consulta está desligada).
function versaoPublicada() {
  const v = downloads.obter().versoes.find((x) => !x.preRelease && /^\d+\.\d+\.\d+$/.test(x.versao));
  return v ? v.versao : null;
}
app.get('/admin/resumo', rota((req, res, usuario) => {
  exigirEquipe(usuario);
  const limite = Date.now() - TTL_PRESENCA_MS;
  const emChamada = new Set(); const salas = new Set(); const telas = new Set();
  for (const [sid, mapa] of presenca) for (const [u, p] of mapa) if (p.canalVoz && p.ultimo > limite) { emChamada.add(u); salas.add(sid + '|' + p.canalVoz); if (p.transmitindo) telas.add(u); }
  const saida = {
    pedidos: acesso.listar().pedidos, denunciasAbertas: moderacao.abertas(),
    agora: { online: presencaAgora().online, emChamada: emChamada.size, chamadas: salas.size, transmitindo: telas.size },
  };
  if (acesso.ehAdmin(usuario)) {
    const v = metricas.versoesPorPessoa(30);
    const comAcesso = v.pessoas.filter((p) => acesso.situacao(p.usuario).estado === 'ok');
    // A versão "nova" é a publicada no GitHub: quando você abria uma versão ainda não lançada, todo mundo virava atrasado.
    const nova = versaoPublicada() || v.nova;
    saida.versoes = { nova, total: comAcesso.length, atrasados: comAcesso.filter((p) => compararVersoes(p.versao, nova) < 0).map((p) => ({ usuario: p.usuario, nome: nomeConhecido(p.usuario) || p.usuario, versao: p.versao })) };
    const foto = metricas.amostrasRecentes(1).pop();
    saida.funcionamento = { ...rotasDoPainel.situacao(), voz: foto ? { ok: foto.livekitOk === true || foto.livekitOk === 1, latencia: foto.latencia, ts: foto.ts } : null };
  }
  res.json(saida);
}));

app.post('/admin/acesso/autorizar', rota((req, res, usuario) => {
  exigirEquipe(usuario);
  // Aceita "discord:123..." (botão do pedido) ou só os números do ID do Discord (liberar sem a pessoa ter pedido).
  let alvo = String((req.body || {}).usuario || '').trim();
  if (/^\d{5,25}$/.test(alvo)) alvo = 'discord:' + alvo;
  if (!/^discord:\d{5,25}$/.test(alvo)) throw new ErroRegra(400, 'ID do Discord inválido (são só números, de 17 a 20 dígitos).');
  const nome = limparTexto((req.body || {}).nome, 40);
  const temPedido = acesso.listar().pedidos.some((p) => p.usuario === alvo);
  // Moderador libera quem PEDIU; liberar alguém que nunca pediu (pelo ID) é só do administrador.
  if (!temPedido && !acesso.ehAdmin(usuario)) throw new ErroRegra(403, 'Moderadores só liberam quem está na lista de pedidos. Para liberar pelo ID, fale com o administrador.');
  if (!temPedido && nome) acesso.autorizarPorId(alvo, nome, usuario); else acesso.autorizar(alvo, usuario);
  auditar(usuario, temPedido ? 'liberar' : 'liberar-por-id', alvo, !temPedido && nome ? nome : '');
  res.json({ ok: true });
}));

app.post('/admin/acesso/negar', rota((req, res, usuario) => {
  exigirEquipe(usuario);
  const alvo = idPessoa((req.body || {}).usuario);
  acesso.negar(alvo);
  auditar(usuario, 'negar', alvo, '');
  res.json({ ok: true });
}));

app.delete('/admin/acesso/:alvo', rota(async (req, res, usuario) => {
  exigirAdmin(usuario);
  const alvo = idPessoa(req.params.alvo);
  if (acesso.ehAdmin(alvo)) throw new ErroRegra(400, 'Administradores não podem ser removidos por aqui.');
  acesso.revogar(alvo);
  auditar(usuario, 'remover-acesso', alvo, '');
  if (adminExtra.tirarModerador(alvo, { avisar: false })) auditar(usuario, 'tirar-moderador', alvo, 'perdeu o cargo junto com o acesso');
  await cortarAcesso(alvo);
  res.json({ ok: true });
}));

app.post('/admin/punir', rota(async (req, res, usuario) => {
  exigirAdmin(usuario);
  const b = req.body || {};
  await aplicarPunicao(usuario, { alvo: String(b.usuario || ''), tipo: b.tipo, dias: b.dias, motivo: b.motivo });
  res.json({ ok: true });
}));

app.post('/admin/desfazer-punicao', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  const alvo = idPessoa((req.body || {}).usuario);
  if (!acesso.desfazerPunicao(alvo)) throw new ErroRegra(404, 'Esta pessoa não está punida.');
  auditar(usuario, 'desfazer-punicao', alvo, '');
  // Cargo que sobrou (ex.: banido pela linha de comando): quem volta não volta moderador sem alguém decidir.
  if (adminExtra.tirarModerador(alvo, { avisar: false })) auditar(usuario, 'tirar-moderador', alvo, 'cargo antigo removido ao voltar');
  res.json({ ok: true });
}));

app.get('/admin/pessoas', rota((req, res, usuario) => {
  exigirEquipe(usuario);
  const l = acesso.listar();
  const ids = new Set([...ADMINS, ...l.autorizados.map((a) => a.usuario), ...l.punidos.map((p) => p.usuario)]);
  const pessoas = [...ids].map((u) => {
    const dir = amigos.pessoa(u) || {};
    const aut = l.autorizados.find((a) => a.usuario === u) || {};
    const sit = acesso.situacao(u);
    const aceite = acesso.aceiteDe(u);
    return {
      usuario: u, nome: dir.nome || aut.nome || u, avatar: dir.avatar || '', admin: acesso.ehAdmin(u), moderador: adminExtra.ehModerador(u),
      desde: aut.desde || null, ultimaVez: visto.get(u) || acesso.ultimaVez(u), online: online(u),
      servidores: repo.servidoresDe(u).map((s) => s.nome),
      aceite: aceite ? { versao: aceite.versao, ts: aceite.ts } : null,
      estado: sit.estado === 'nao-liberado' ? 'removido' : sit.estado,
      punicao: sit.punicao ? { tipo: sit.punicao.tipo, ate: sit.punicao.ate, motivo: sit.punicao.motivo, ts: sit.punicao.ts } : null,
    };
  }).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  res.json({ versaoTermos: VERSAO_TERMOS, pessoas });
}));

app.get('/admin/servidores', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  res.json({ servidores: repo.listarTodos().map((s) => ({ ...s, donoNome: nomeConhecido(s.dono) || s.donoNome })) });
}));

app.delete('/admin/servidores/:id', rota(async (req, res, usuario) => {
  exigirAdmin(usuario);
  const { salas, nome, dono } = repo.apagarComoAdmin(req.params.id);
  presenca.delete(req.params.id);
  conversas.apagarPrefixo(`c:${req.params.id}:`);
  sonsDoServidor.apagarServidor(req.params.id);
  await desconectar(salas, null);
  auditar(usuario, 'apagar-servidor', dono, `Servidor "${nome}"`);
  res.json({ ok: true });
}));

app.get('/admin/denuncias', rota((req, res, usuario) => {
  exigirEquipe(usuario);
  res.json({ denuncias: moderacao.listarDenuncias() });
}));

app.post('/admin/denuncias/:id/resolver', rota(async (req, res, usuario) => {
  exigirEquipe(usuario);
  const b = req.body || {};
  // A ação só vale como texto exato: ["banir"] (lista) passava pelas checagens do moderador e virava "banir" depois.
  const acao = typeof b.acao === 'string' ? b.acao : '';
  if (!['ignorar', 'remover-mensagem', 'suspender', 'banir'].includes(acao)) throw new ErroRegra(400, 'Ação inválida.');
  const d = moderacao.denuncia(req.params.id);
  if (!d) throw new ErroRegra(404, 'Denúncia não encontrada.');
  // Denúncia já resolvida não se resolve de novo (senão dava pra trocar a decisão de outra pessoa).
  if (d.estado !== 'aberta') throw new ErroRegra(409, 'Esta denúncia já foi resolvida.');
  if (!acesso.ehAdmin(usuario)) { // moderador: pode ignorar, remover a mensagem e suspender por até 7 dias
    if (acao === 'banir') throw new ErroRegra(403, 'Só o administrador pode banir. Você pode suspender por até 7 dias.');
    if (acao === 'suspender' && !(Number(b.dias) >= 1 && Number(b.dias) <= 7)) throw new ErroRegra(403, 'Moderadores podem suspender por até 7 dias.');
    // Denúncia contra ele mesmo ou contra outro moderador fica pro administrador.
    if (d.alvo === usuario || adminExtra.ehModerador(d.alvo)) throw new ErroRegra(403, 'Denúncias contra moderadores (inclusive você) ficam com o administrador.');
  }
  let nota = '';
  if (acao === 'remover-mensagem') {
    if (!d.origem || !d.origem.chave) throw new ErroRegra(400, 'Esta denúncia não é de uma mensagem.');
    try { conversas.apagar(d.origem.chave, d.origem.seq, usuario, true); } catch (e) { /* já tinha sido apagada */ }
    nota = 'mensagem removida';
  } else if (acao === 'suspender' || acao === 'banir') {
    await aplicarPunicao(usuario, { alvo: d.alvo, tipo: acao === 'banir' ? 'ban' : 'suspensao', dias: b.dias, motivo: b.motivo });
    nota = acao === 'banir' ? 'banido' : `suspenso por ${Number(b.dias)} dia(s)`;
  } else if (acao !== 'ignorar') {
    throw new ErroRegra(400, 'Ação inválida.');
  }
  moderacao.resolverDenuncia(d.id, { acao, por: usuario, nota });
  auditar(usuario, `denuncia-${acao}`, d.alvo, `Denúncia #${d.id} (${d.motivo})`);
  res.json({ ok: true });
}));

// ============================================================
// Administração, parte 2 (veja adminextra.js): ficha da pessoa, notas, advertências, aviso geral,
// chamadas ao vivo, gerenciar um servidor por dentro, espaço, configurações ao vivo, interruptores e moderadores.
// ============================================================
// O que cada app pergunta de tempos em tempos: advertências pra ler, aviso geral e modo manutenção.
app.get('/conta/avisos', rota((req, res, usuario) => {
  const c = adminExtra.config();
  res.json({
    advertencias: adminExtra.advertenciasPendentes(usuario),
    aviso: adminExtra.avisoAtual(),
    manutencao: c.manutencao ? (c.manutencaoTexto || 'O Estrivisor está em manutenção. Volte daqui a pouco.') : null,
    recursos: adminExtra.recursos(),
    // Cargo atual (o app mostra/esconde "Administração" sem precisar reiniciar) e o aviso de mudança, se houver.
    papel: acesso.ehAdmin(usuario) ? 'admin' : adminExtra.ehModerador(usuario) ? 'moderador' : null,
    cargo: adminExtra.cargoPendente(usuario),
  });
}, { semAceite: true }));
app.post('/conta/cargo/:id/visto', rota((req, res, usuario) => {
  adminExtra.marcarCargoVisto(usuario, String(req.params.id || ''));
  res.json({ ok: true });
}, { semAceite: true }));
app.post('/conta/advertencias/:id/lida', rota((req, res, usuario) => {
  adminExtra.marcarLida(usuario, String(req.params.id || ''));
  res.json({ ok: true });
}, { semAceite: true }));

// ---- Encerrar as sessões de uma pessoa (ela precisa entrar de novo em todos os aparelhos) ----
app.post('/admin/sessoes/encerrar', rota(async (req, res, usuario) => {
  exigirAdmin(usuario);
  const alvo = idPessoa((req.body || {}).usuario);
  if (acesso.ehAdmin(alvo) && alvo !== usuario) throw new ErroRegra(400, 'Não dá para encerrar as sessões de outro administrador.');
  const antes = sessoes.resumoDe(alvo).aparelhos;
  if (alvo !== usuario) await cortarAcesso(alvo);
  sessoes.revogarDe(alvo);
  auditar(usuario, 'encerrar-sessoes', alvo, `${antes} aparelho(s)`);
  res.json({ ok: true, aparelhos: antes });
}));

// ---- Ficha da pessoa ----
app.get('/admin/pessoas/:id', rota((req, res, usuario) => {
  exigirEquipe(usuario);
  const u = idPessoa(req.params.id);
  const dir = amigos.existe(u) ? amigos.pessoa(u) : { nome: '', avatar: '' };
  const lista = acesso.listar();
  const aut = lista.autorizados.find((a) => a.usuario === u) || {};
  const sit = acesso.situacao(u);
  const aceite = acesso.aceiteDe(u);
  const uso = estatisticas.resumoCompleto(u);
  const app_ = metricas.dadosDe(u);
  const denuncias = moderacao.listarDenuncias();
  const q = chaves.nivelDe(u, acesso.ehAdmin(u));
  res.json({
    pessoa: {
      usuario: u, nome: dir.nome || aut.nome || u, avatar: dir.avatar || '', admin: acesso.ehAdmin(u), moderador: adminExtra.ehModerador(u),
      estado: sit.estado === 'nao-liberado' ? 'removido' : sit.estado,
      punicao: sit.punicao ? { tipo: sit.punicao.tipo, ate: sit.punicao.ate, motivo: sit.punicao.motivo, ts: sit.punicao.ts } : null,
      online: online(u), ultimaVez: visto.get(u) || acesso.ultimaVez(u), liberadoEm: aut.desde || null, liberadoPor: aut.por ? nomeConhecido(aut.por) : null,
      aceite: aceite ? { versao: aceite.versao, ts: aceite.ts } : null,
    },
    servidores: repo.servidoresDe(u).map((s) => ({ id: s.id, nome: s.nome, papel: s.dono === u ? 'dono' : 'membro', apelido: (s.membros.find((m) => m.usuario === u) || {}).nome || '' })),
    amigos: amigos.amigosDe(u).length,
    sessoes: sessoes.resumoDe(u),
    app: { versao: app_.versaoDoAppUsada, primeiroDia: app_.primeiroDiaDeUso, diasAtivos31: app_.diasDeUsoNosUltimos31Dias.length },
    uso: { vozSegundos: uso.voz, telaSegundos: uso.tela, mensagens: uso.msgs, reacoes: uso.reacoes, diasAtivos: uso.diasAtivos },
    qualidade: { nome: q.nome, ate: q.ate },
    denuncias: { contra: denuncias.filter((d) => d.alvo === u).length, contraAbertas: denuncias.filter((d) => d.alvo === u && d.estado === 'aberta').length, feitas: denuncias.filter((d) => d.de === u).length },
    historico: moderacao.historico(1000).filter((h) => h.alvo === u).slice(0, 30),
    notas: adminExtra.notasDe(u).reverse(),
    advertencias: adminExtra.advertenciasDe(u).reverse().map((a) => ({ id: a.id, ts: a.ts, texto: a.texto, lidaEm: a.lidaEm, porNome: a.por ? nomeConhecido(a.por) : '' })),
  });
}));
app.post('/admin/pessoas/:id/notas', rota((req, res, usuario) => {
  exigirEquipe(usuario);
  const u = idPessoa(req.params.id);
  res.status(201).json({ nota: adminExtra.anotar(u, (req.body || {}).texto, usuario, nomeConhecido(usuario)) });
}));
app.delete('/admin/pessoas/:id/notas/:nota', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  if (!adminExtra.apagarNota(idPessoa(req.params.id), String(req.params.nota || ''))) throw new ErroRegra(404, 'Nota não encontrada.');
  res.json({ ok: true });
}));

// ---- Advertência (aviso formal: a pessoa precisa ler e clicar em "Entendi") ----
app.post('/admin/advertir', rota((req, res, usuario) => {
  exigirEquipe(usuario);
  const alvo = String((req.body || {}).usuario || '');
  exigirAlvoPunivel(usuario, alvo);
  if (!acesso.ehAdmin(usuario) && adminExtra.ehModerador(alvo)) throw new ErroRegra(403, 'Moderadores não podem advertir outros moderadores. Fale com o administrador.');
  const adv = adminExtra.advertir(alvo, (req.body || {}).texto, usuario);
  auditar(usuario, 'advertir', alvo, adv.texto.slice(0, 120));
  res.status(201).json({ ok: true });
}));

// ---- Aviso geral (aparece pra todo mundo no app) ----
app.get('/admin/aviso', rota((req, res, usuario) => { exigirAdmin(usuario); res.json({ aviso: adminExtra.avisoAtual() }); }));
app.post('/admin/aviso', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  const a = adminExtra.definirAviso((req.body || {}).texto, (req.body || {}).horas, usuario);
  auditar(usuario, 'aviso-geral', '', a.texto.slice(0, 120));
  res.status(201).json({ aviso: adminExtra.avisoAtual() });
}));
app.delete('/admin/aviso', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  if (adminExtra.tirarAviso()) auditar(usuario, 'tirar-aviso-geral', '', '');
  res.json({ ok: true });
}));

// ---- Chamadas ao vivo ----
app.get('/admin/chamadas', rota(async (req, res, usuario) => {
  exigirAdmin(usuario);
  let rooms;
  try { rooms = await comPrazo(roomService.listRooms()); }
  catch (e) { throw new ErroRegra(503, 'O servidor de voz (LiveKit) não respondeu.'); }
  const chamadas = [];
  // Pergunta de todas as salas ao mesmo tempo (uma sala lenta não atrasa as outras).
  const ativas = (rooms || []).filter((x) => Number(x.numParticipants) > 0).slice(0, 60);
  const respostas = await Promise.all(ativas.map((r) => comPrazo(roomService.listParticipants(r.name)).catch(() => null)));
  for (let i = 0; i < ativas.length; i++) {
    const r = ativas[i];
    const participantes = respostas[i] || [];
    if (!participantes.length) continue;
    const alvo = interpretarSala(r.name);
    const srv = alvo ? repo.servidorPorId(alvo.servidorId) : null;
    const canal = srv ? srv.canais.find((c) => c.id === alvo.canalId) : null;
    chamadas.push({
      sala: r.name,
      servidor: srv ? srv.nome : (String(r.name).startsWith('chamada_') ? '📞 Ligação entre amigos' : '(servidor apagado)'),
      canal: canal ? canal.nome : (alvo ? alvo.canalId : (String(r.name).startsWith('chamada_') ? 'particular' : r.name)),
      pessoas: participantes.map((p) => ({
        usuario: p.identity, nome: limparTexto(String(p.name || ''), 40) || p.identity, conta: nomeConhecido(p.identity),
        transmitindo: (p.tracks || []).some((f) => faixaEhDe(f, FAIXA.TELA) && !f.muted),
        microfone: (p.tracks || []).some((f) => faixaEhDe(f, FAIXA.MICROFONE) && !f.muted),
      })),
    });
  }
  res.json({ chamadas });
}));
app.post('/admin/chamadas/remover', rota(async (req, res, usuario) => {
  exigirAdmin(usuario);
  const sala = String((req.body || {}).sala || '');
  if (!interpretarSala(sala) && !chamadas.ehSalaDeLigacao(sala)) throw new ErroRegra(400, 'Sala inválida.');
  const alvo = idPessoa((req.body || {}).usuario);
  try { await comPrazo(roomService.removeParticipant(sala, alvo)); }
  catch (e) { throw new ErroRegra(404, 'Essa pessoa não está mais nessa chamada.'); }
  auditar(usuario, 'tirar-da-chamada', alvo, sala);
  res.json({ ok: true });
}));

// ---- Gerenciar um servidor por dentro ----
function servidorParaAdmin(id) {
  const s = repo.servidorPorId(String(id || ''));
  if (!s) throw new ErroRegra(404, 'Servidor não encontrado.');
  return s;
}
app.get('/admin/servidores/:id', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  const s = servidorParaAdmin(req.params.id);
  const t = Date.now();
  res.json({ servidor: {
    id: s.id, nome: s.nome, criadoEm: s.criadoEm, dono: s.dono,
    membros: s.membros.map((m) => ({ usuario: m.usuario, apelido: m.nome, conta: nomeConhecido(m.usuario), dono: m.usuario === s.dono, entrouEm: m.entrouEm, online: online(m.usuario) })),
    canais: s.canais.map((c) => ({ id: c.id, nome: c.nome, tipo: c.tipo, aprovacao: c.aprovacao === true, mensagens: c.tipo === 'texto' ? conversas.ultimaSeq(chaveCanal(s.id, c.id)) : undefined })),
    banidos: (s.banidos || []).map((b) => ({ usuario: b.usuario, nome: b.nome, ts: b.ts })),
    convitesAtivos: (s.convites || []).filter((c) => c.expiraEm > t).length,
  } });
}));
app.post('/admin/servidores/:id/expulsar', rota(async (req, res, usuario) => {
  exigirAdmin(usuario);
  const s = servidorParaAdmin(req.params.id);
  const alvo = idPessoa((req.body || {}).alvo);
  const { salas } = repo.expulsar(s.id, s.dono, alvo);
  tirarPresenca(s.id, alvo);
  await desconectar(salas, alvo);
  auditar(usuario, 'expulsar-do-servidor', alvo, `Servidor "${s.nome}"`);
  res.json({ ok: true });
}));
app.delete('/admin/servidores/:id/banidos/:alvo', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  const s = servidorParaAdmin(req.params.id);
  const alvo = idPessoa(req.params.alvo);
  repo.desbanir(s.id, s.dono, alvo);
  auditar(usuario, 'liberar-volta-ao-servidor', alvo, `Servidor "${s.nome}"`);
  res.json({ ok: true });
}));
app.post('/admin/servidores/:id/transferir', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  const s = servidorParaAdmin(req.params.id);
  const novoDono = idPessoa((req.body || {}).novoDono);
  repo.transferir(s.id, s.dono, novoDono);
  auditar(usuario, 'trocar-dono-do-servidor', novoDono, `Servidor "${s.nome}"`);
  res.json({ ok: true });
}));

// ---- Espaço em disco (imagens e sons), por servidor ----
app.get('/admin/espaco', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  const total = imagensDoChat.situacao();
  let somaServidores = 0;
  const servidores = repo.listarTodos().map((s) => {
    const bruto = repo.servidorPorId(s.id);
    const img = { bytes: 0, originais: 0, compactadas: 0 };
    for (const c of bruto.canais.filter((x) => x.tipo === 'texto')) {
      const u = imagensDoChat.usoDe(chaveCanal(s.id, c.id));
      img.bytes += u.bytes; img.originais += u.originais; img.compactadas += u.compactadas;
    }
    somaServidores += img.bytes;
    const sons = sonsDoServidor.listar(s.id);
    return { id: s.id, nome: s.nome, imagens: img, sons: { quantidade: sons.length, bytes: sons.reduce((n, x) => n + (x.bytes || 0), 0) }, mensagens: conversas.resumoPorPrefixo(`c:${s.id}:`).reduce((n, x) => n + x.mensagens, 0) };
  }).sort((a, b) => (b.imagens.bytes + b.sons.bytes) - (a.imagens.bytes + a.sons.bytes));
  res.json({ total, tetoGB: IMAGENS_MAX_GB, conversasPrivadas: { bytes: Math.max(0, total.bytes - somaServidores) }, servidores });
}));
app.post('/admin/espaco/compactar', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  const s = servidorParaAdmin((req.body || {}).servidorId);
  let feitas = 0; let liberado = 0;
  for (const c of s.canais.filter((x) => x.tipo === 'texto')) {
    const r = imagensDoChat.compactarConversa(chaveCanal(s.id, c.id));
    feitas += r.feitas; liberado += r.liberado;
  }
  auditar(usuario, 'compactar-imagens', '', `Servidor "${s.nome}": ${feitas} imagem(ns), ${Math.round(liberado / 1048576)} MB liberados`);
  res.json({ ok: true, feitas, liberado });
}));

// ---- Sistema: configurações ao vivo, interruptores e moderadores ----
function situacaoDoSistema() {
  return {
    config: adminExtra.config(),
    valendo: { versaoMinima: versaoMinimaAtual() || null, maxPorSala: maxPorSalaAtual() },
    doArquivo: { versaoMinima: String(process.env.APP_VERSAO_MINIMA || '').trim() || null, maxPorSala: MAX_POR_SALA },
    recursos: adminExtra.recursos(),
    moderadores: adminExtra.listarModeradores().map((m) => ({ usuario: m.usuario, nome: nomeConhecido(m.usuario), desde: m.desde })),
    aviso: adminExtra.avisoAtual(),
  };
}
app.get('/admin/sistema', rota((req, res, usuario) => { exigirAdmin(usuario); res.json(situacaoDoSistema()); }));
app.post('/admin/sistema/config', rota(async (req, res, usuario) => {
  exigirAdmin(usuario);
  // Trava contra se trancar pra fora: a versão mínima não pode ser mais nova que o app de quem está mudando
  // (essa checagem vale antes do login, então nem o administrador conseguiria voltar pra desfazer).
  const pedida = (req.body || {}).versaoMinima;
  if (typeof pedida === 'string' && pedida.trim() && versaoAntiga(req.get('x-app-versao'), pedida.trim())) {
    throw new ErroRegra(400, `O seu próprio app está numa versão mais antiga que ${pedida.trim()}: você ficaria trancado pra fora. Atualize o seu app antes.`);
  }
  // Nem mais nova que a última lançada: ninguém teria para o que atualizar. (Acabou de lançar? Pergunta ao GitHub de novo.)
  const naoLancada = () => { const nova = versaoPublicada(); return nova && compararVersoes(pedida.trim(), nova) > 0 ? nova : null; };
  if (typeof pedida === 'string' && /^\d+\.\d+\.\d+$/.test(pedida.trim()) && naoLancada()) {
    const consulta = await downloads.atualizar(); const nova = naoLancada();
    if (consulta.ok && nova) throw new ErroRegra(400, `A versão ${pedida.trim()} ainda não foi lançada (a mais nova é a ${nova}): todo mundo ficaria sem conseguir entrar.`);
  }
  const antes = adminExtra.config();
  const depois = adminExtra.definirConfig(req.body || {});
  const mudou = Object.keys(depois).filter((k) => depois[k] !== antes[k]).map((k) => `${k}: ${depois[k] === null ? 'padrão' : depois[k]}`);
  if (mudou.length) auditar(usuario, 'mudar-configuracao', '', mudou.join(' · ').slice(0, 200));
  res.json(situacaoDoSistema());
}));
app.post('/admin/sistema/recurso', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  const { nome, ligado } = req.body || {};
  adminExtra.definirRecurso(String(nome || ''), ligado === true);
  auditar(usuario, ligado === true ? 'ligar-recurso' : 'desligar-recurso', '', String(nome));
  res.json(situacaoDoSistema());
}));
app.post('/admin/moderadores', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  const alvo = idPessoa((req.body || {}).usuario);
  if (acesso.ehAdmin(alvo)) throw new ErroRegra(400, 'Essa pessoa já é administradora.');
  if (acesso.situacao(alvo).estado !== 'ok') throw new ErroRegra(400, 'Só quem tem acesso liberado pode ser moderador.');
  adminExtra.tornarModerador(alvo, usuario);
  auditar(usuario, 'tornar-moderador', alvo, '');
  res.status(201).json(situacaoDoSistema());
}));
app.delete('/admin/moderadores/:alvo', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  const alvo = idPessoa(req.params.alvo);
  if (!adminExtra.tirarModerador(alvo)) throw new ErroRegra(404, 'Essa pessoa não é moderadora.');
  auditar(usuario, 'tirar-moderador', alvo, '');
  res.json(situacaoDoSistema());
}));

// ---- Qualidade da transmissão (chaves) ----
// Todo mundo transmite até 720p30. Uma chave gerada pelo administrador libera um nível maior na conta.
const qualidadeDe = (usuario) => chaves.nivelDe(usuario, acesso.ehAdmin(usuario));

// Freio contra tentativa de adivinhar chaves: 5 erros por pessoa a cada 15 minutos.
const errosChave = new Map(); // usuario -> { n, desde }
function chaveBloqueada(usuario) {
  const e = errosChave.get(usuario);
  if (!e) return false;
  if (Date.now() - e.desde > 15 * 60 * 1000) { errosChave.delete(usuario); return false; }
  return e.n >= 5;
}
function registrarErroChave(usuario) {
  const e = errosChave.get(usuario);
  if (!e || Date.now() - e.desde > 15 * 60 * 1000) errosChave.set(usuario, { n: 1, desde: Date.now() });
  else e.n++;
}

app.get('/qualidade', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  res.json({ qualidade: qualidadeDe(usuario), niveis: chaves.listar().niveis });
}));

app.post('/qualidade/resgatar', rota((req, res, usuario, sessao) => {
  exigirSessao(sessao);
  if (chaveBloqueada(usuario)) {
    return res.status(429).json({ erro: 'Muitas tentativas erradas. Tente de novo em alguns minutos.' });
  }
  const { chave } = req.body || {};
  if (typeof chave !== 'string' || chave.length > 64) throw new ErroChave(404, 'Chave inválida ou já usada.');
  try {
    const r = chaves.resgatar(usuario, chave, acesso.ehAdmin(usuario));
    auditar(usuario, 'ativar-chave', '', `chave ${r.chaveId} → ${r.nivel.nome}`);
    res.json({ qualidade: r.nivel });
  } catch (err) {
    if (err instanceof ErroChave && err.status === 404) registrarErroChave(usuario);
    throw err;
  }
}));

app.get('/admin/chaves', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  const l = chaves.listar();
  res.json({ ...l, concedidos: l.concedidos.map((c) => ({ ...c, nome: nomeConhecido(c.usuario) })),
    chaves: l.chaves.map((c) => ({ ...c, usadaPorNome: c.usadaPor ? nomeConhecido(c.usadaPor) : null })) });
}));

app.post('/admin/chaves', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  const { nivel, validadeDias, quantidade, nota } = req.body || {};
  const criadas = chaves.gerar({ nivel, validadeDias, quantidade, nota, por: usuario });
  auditar(usuario, 'gerar-chaves', '', `${criadas.length}× ${nivel}${validadeDias ? ' · ' + validadeDias + ' dias' : ' · permanente'}${criadas[0].nota ? ' · ' + criadas[0].nota : ''}`);
  res.status(201).json({ chaves: criadas });
}));

app.delete('/admin/chaves/:id', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  chaves.apagar(req.params.id);
  auditar(usuario, 'apagar-chave', '', req.params.id);
  res.json({ ok: true });
}));

app.delete('/admin/qualidade/:alvo', rota((req, res, usuario) => {
  exigirAdmin(usuario);
  const alvo = idPessoa(req.params.alvo);
  if (!chaves.revogar(alvo)) throw new ErroRegra(404, 'Essa pessoa não tem qualidade liberada por chave.');
  auditar(usuario, 'revogar-qualidade', alvo, '');
  res.json({ ok: true });
}));

app.get('/admin/historico', rota((req, res, usuario) => {
  exigirEquipe(usuario);
  res.json({ historico: moderacao.historico(200) });
}));

// Limpeza geral de tempos em tempos (servidores sem ninguém avisando).
setInterval(() => {
  for (const id of [...presenca.keys()]) {
    listarOnline(id);
    if (!presenca.get(id).size) presenca.delete(id);
  }
}, 60000).unref();

// ============================================================
// Painel de monitoramento (no navegador): https://api.SEU-DOMINIO/painel
// ============================================================
// PAINEL_REDIRECT_URI = https://api.SEU-DOMINIO/painel/retorno (cadastrado também no Discord
// Developer Portal > OAuth2 > Redirects). Sem ela, o painel abre mas o login fica desligado.
const PAINEL_REDIRECT_URI = String(process.env.PAINEL_REDIRECT_URI || '').trim();
if (PAINEL_REDIRECT_URI && !/^https:\/\/[A-Za-z0-9.-]+\/painel\/retorno$/.test(PAINEL_REDIRECT_URI)) {
  console.warn('[aviso] PAINEL_REDIRECT_URI deveria ser https://api.SEU-DOMINIO/painel/retorno (o login do painel pode falhar).');
}
// Quedas, máquinas (notebook e VPS) e avisos no Discord. Veja quedas.js, maquinas.js, vigia.js e avisos.js.
const PASTA_BACKUPS = String(process.env.BACKUP_DIR || '').trim() || null;
const quedas = criarQuedas({ arquivo: path.join(path.dirname(ARQUIVO_DADOS), 'quedas.json') });
const maquinas = criarMaquinas({
  arquivo: path.join(path.dirname(ARQUIVO_DADOS), 'maquinas.json'), pasta: PASTA_BACKUPS ? path.join(PASTA_BACKUPS, 'monitor') : null,
  limiteTrafegoGB: Number(process.env.VPS_TRAFEGO_GB) > 0 ? Number(process.env.VPS_TRAFEGO_GB) : 4000,
});
const avisos = criarAvisos({
  arquivo: path.join(path.dirname(ARQUIVO_DADOS), 'avisos.json'), endereco: process.env.AVISOS_DISCORD_WEBHOOK,
  mencionar: String(process.env.ADMIN_DISCORD_IDS || '').split(',')[0].trim(),
});
let certificado = null; // { ate, em }: até quando vale o certificado do endereço das calls
let ultimasSalas = [];  // [{ sala, pessoas, telas, desde }] da última foto

// O que está errado agora (vigia.js decide). Usado pelo topo do painel e pelos avisos.
function problemasAgora() {
  const t = Date.now(); const s = rotasDoPainel.situacao(); const nova = versaoPublicada();
  const calls = quedas.aberta('calls'); const semInternet = quedas.aberta('internet');
  return avaliar({
    agora: t, callsFora: calls ? calls.inicio : null, semInternet: semInternet ? semInternet.inicio : null,
    estragados: s.estragados, backup: s.backup, disco: s.disco, temperaturaC: s.temperaturaC,
    maquinas: maquinas.resumo(), medias: { notebook: maquinas.mediaRecente('notebook', 10), vps: maquinas.mediaRecente('vps', 10) },
    certificado: certificado ? { dias: (certificado.ate - t) / 86400000 } : null,
    erros10min: metricas.amostrasRecentes(1).filter((a) => a.ts >= t - 600000).reduce((n, a) => n + a.erros, 0),
    pedidos: acesso.listar().pedidos.length, denuncias: moderacao.abertas(), nova,
    atrasados: nova ? metricas.versoesPorPessoa(30).pessoas.filter((p) => compararVersoes(p.versao, nova) < 0 && acesso.situacao(p.usuario).estado === 'ok').length : 0,
    avisosLigados: avisos.ligado,
  });
}
// Em que servidor e canal as pessoas estão falando agora. Só a quantidade, sem os nomes.
function salasAgora() {
  return ultimasSalas.map((s) => {
    const x = interpretarSala(s.sala); const srv = x ? repo.servidorPorId(x.servidorId) : null; const canal = srv ? (srv.canais || []).find((c) => c.id === x.canalId) : null;
    return { servidor: srv ? srv.nome : null, canal: canal ? canal.nome : null, pessoas: s.pessoas, telas: s.telas, desde: s.desde };
  }).sort((a, b) => b.pessoas - a.pessoas);
}
const rotasDoPainel = criarPainel({
  metricas, conversas, sessoes, repo, acesso, amigos, moderacao, chaves, downloads,
  quedas, maquinas, avisos, problemas: problemasAgora, salasAgora, versaoPublicada, online, certificado: () => certificado,
  ehAdmin: (u) => acesso.ehAdmin(u),
  contaDoCodigo,
  buscarDiscord: () => buscarNoDiscord,
  clientId: DISCORD_CLIENT_ID, clientSecret: DISCORD_CLIENT_SECRET, redirectUri: PAINEL_REDIRECT_URI,
  ipDe,
  auditar: (usuario, nome, acao, detalhe) => moderacao.registrar({ por: usuario, porNome: nome, acao, detalhe }),
  nomeConhecido,
  presencaAgora,
  acessoRestrito: ACESSO_RESTRITO, exigirAceite: EXIGIR_ACEITE, versaoTermos: VERSAO_TERMOS,
  versaoMinima: () => versaoMinimaAtual(), maxPorSala: () => maxPorSalaAtual(),
  pastaDados: path.dirname(ARQUIVO_DADOS),
  pastaBackups: PASTA_BACKUPS,
  imagens: () => imagensDoChat.situacao(),
});
app.use('/painel', rotasDoPainel);

// Uma foto por minuto pro painel: quem está com o app aberto, quantos estão em chamada e
// quantos estão transmitindo a tela (perguntando ao LiveKit). Também mede se o LiveKit responde.
// O app já respeita o limite de qualidade da conta; aqui o servidor confere, porque um app modificado não respeitaria.
// O LiveKit informa o tamanho da imagem. Por enquanto só anota no Histórico (uma vez por dia por pessoa).
// Com QUALIDADE_TRAVAR=1 no server.env, a transmissão acima do permitido também é parada.
const QUALIDADE_TRAVAR = process.env.QUALIDADE_TRAVAR === '1';
const acimaDoLimite = new Map(); // usuario -> { vezes, ultima, dia }
async function conferirQualidade(sala, p) {
  const usuario = String(p.identity || '');
  const l = chaves.nivelDe(usuario, acesso.ehAdmin(usuario)).limites;
  const faixa = (p.tracks || []).find((f) => faixaEhDe(f, FAIXA.TELA) && !f.muted && Number(f.width) * Number(f.height) > l.largura * l.altura * 1.15); // folga: telas de outro formato
  const c = acimaDoLimite.get(usuario) || { vezes: 0, dia: '' };
  if (!faixa) { if (c.dia === diaDe(Date.now())) c.vezes = 0; else acimaDoLimite.delete(usuario); return; } // guarda o dia: parar e voltar não anota de novo
  c.vezes++; acimaDoLimite.set(usuario, c);
  if (c.vezes < 2) return; // duas conferências seguidas: a primeira pode ser a tela ainda se ajustando
  const hoje = diaDe(Date.now());
  if (c.dia !== hoje) { c.dia = hoje; moderacao.registrar({ por: 'sistema', porNome: 'Estrivisor', acao: 'qualidade-acima', alvo: usuario, alvoNome: nomeConhecido(usuario), detalhe: `transmitindo em ${Number(faixa.width)}×${Number(faixa.height)}, o permitido é ${l.largura}×${l.altura}${QUALIDADE_TRAVAR ? ' (parada)' : ' (só anotado)'}` }); }
  if (QUALIDADE_TRAVAR) await comPrazo(roomService.mutePublishedTrack(sala, usuario, faixa.sid, true)).catch(() => {});
}
let fotografando = false;
// Devolve { livekitOk }, ou null se pulou.
async function fotografar() {
  if (fotografando) return null; // a anterior ainda não terminou (LiveKit lento): pula esta
  fotografando = true;
  try {
    const requisicoes = pedidosNoMinuto; const erros = errosNoMinuto;
    pedidosNoMinuto = 0; errosNoMinuto = 0;
    let voz = 0; let salas = 0; let telas = 0; let livekitOk = true; let latencia = null;
    const inicio = Date.now();
    try {
      const rooms = await comPrazo(roomService.listRooms());
      latencia = Date.now() - inicio;
      const comGente = (rooms || []).filter((r) => Number(r.numParticipants) > 0);
      salas = comGente.length;
      voz = comGente.reduce((n, r) => n + Number(r.numParticipants || 0), 0);
      const antes = new Map(ultimasSalas.map((s) => [s.sala, s.desde]));
      const agoraSalas = comGente.map((r) => ({ sala: String(r.name), pessoas: Number(r.numParticipants), telas: 0, desde: antes.get(String(r.name)) || Date.now() }));
      for (const [i, r] of comGente.slice(0, 50).entries()) {
        try {
          const participantes = await comPrazo(roomService.listParticipants(r.name));
          agoraSalas[i].telas = participantes.filter((p) => (p.tracks || []).some((f) => faixaEhDe(f, FAIXA.TELA) && !f.muted)).length;
          telas += agoraSalas[i].telas;
          for (const p of participantes) await conferirQualidade(r.name, p);
        } catch (e) { /* a sala fechou no meio */ }
      }
      ultimasSalas = agoraSalas;
    } catch (e) {
      livekitOk = false; ultimasSalas = [];
    }
    metricas.amostra({ online: presencaAgora().online, voz, salas, telas, livekitOk, latencia, requisicoes, erros });
    return { livekitOk };
  } finally {
    fotografando = false;
  }
}

// O LiveKit não respondeu: foi ele ou foi a internet de casa? Pergunta para dois endereços que nunca caem juntos.
let temInternet = async () => {
  const chega = async (url) => { await fetch(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(5000) }); return true; };
  try { return await Promise.any([chega('https://www.cloudflare.com/cdn-cgi/trace'), chega('https://discord.com/api/v10/gateway')]); } catch (e) { return false; }
};
// Uma vez por minuto: mede, anota se algo caiu ou voltou, lê o monitor das máquinas e manda os avisos.
async function minuto() {
  const foto = await fotografar();
  if (foto) {
    const internet = foto.livekitOk ? true : await temInternet();
    quedas.observar({ internet, calls: internet ? foto.livekitOk : null }); // sem internet não dá para saber das calls
  }
  quedas.bater();
  maquinas.ler();
  quedas.importar(maquinas.quedasDeFora());
  await avisos.passar(problemasAgora().filter((p) => p.avisar));
  await avisos.resumoDaSemana(textoDaSemana);
}
// Resumo de segunda-feira: só totais, nenhum nome.
function textoDaSemana() {
  const dias = metricas.serie(15).slice(0, -1); const agora7 = dias.slice(7); const antes = dias.slice(0, 7); const comparar = antes.every((d) => d.ativos !== null && d.minutosVoz !== null);
  const soma = (l, f) => l.reduce((n, d) => n + f(d), 0); const horas = (min) => `${Math.round(min / 60)} h`;
  const linha = (nome, f, mostrar = String) => { const a = soma(agora7, f); const b = soma(antes, f); return `**${mostrar(a)}** ${nome}${comparar && b > 0 ? ` (na anterior, ${mostrar(b)})` : ''}`; };
  const q = quedas.resumo(7); const d7 = q.disponibilidade.app.d7; const doApp = q.lista.filter((x) => x.tipo !== 'calls').length;
  return [
    `**${metricas.pessoasEntre(1, 7)}** pessoas usaram o app (na anterior, ${metricas.pessoasEntre(8, 14)})`,
    linha('mensagens', (d) => (d.msgCanal || 0) + (d.msgDm || 0)), linha('em call, somando todo mundo', (d) => d.minutosVoz || 0, horas),
    `${doApp ? `**${doApp}** ${doApp === 1 ? 'queda' : 'quedas'}` : '**Nenhuma** queda'}${d7 ? `, ${d7.pct.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% do tempo no ar` : ''}`,
  ].join('\n');
}
// Até quando vale o certificado HTTPS do endereço das calls (só olha, não manda nada).
function conferirCertificado() {
  let u; try { u = new URL(LIVEKIT_URL.replace(/^ws/, 'http')); } catch (e) { return; }
  if (u.protocol !== 'https:') return;
  const s = tls.connect({ host: u.hostname, port: Number(u.port) || 443, servername: u.hostname, rejectUnauthorized: false, timeout: 10000 }, () => {
    const ate = Date.parse((s.getPeerCertificate() || {}).valid_to); if (Number.isFinite(ate)) certificado = { ate, em: Date.now() };
    s.end();
  });
  s.on('error', () => {}); s.on('timeout', () => s.destroy());
}

// Pedido com JSON quebrado ou grande demais: responde curto, sem mostrar detalhes internos.
// (Fica por último, depois de todas as rotas.)
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ erro: 'Pedido inválido.' });
  if (err && err.type === 'entity.too.large') return res.status(413).json({ erro: 'Pedido grande demais.' });
  console.error('Erro interno:', err);
  res.status(500).json({ erro: 'Erro interno do servidor.' });
});

module.exports = {
  app, repo, sessoes, conversas, amigos, acesso, chamadas, moderacao, chaves, metricas, downloads, adminExtra,
  _trocarRoomService: (novo) => { roomService = novo; },
  _trocarBuscaDiscord: (nova) => { buscarNoDiscord = nova; },
  _trocarBuscaSteam: (nova) => { buscarNaSteam = nova; },
  notificacoes,
  _trocarEnviadorNotificacoes: (novo) => { enviadorFcm = novo; },
  _fotografar: fotografar, _conferirSaidas: conferirSaidas, _estatisticas: estatisticas,
  _minuto: minuto, _quedas: quedas, _maquinas: maquinas, _avisos: avisos, _textoDaSemana: textoDaSemana, _trocarSondaInternet: (nova) => { temInternet = nova; },
};

// Ao desligar (docker stop / reiniciar), grava na hora o que ainda estava esperando pra ir pro disco.
function gravarTudoEsair() {
  try { quedas.bater({ limpo: true }); conversas.gravarAgora(); amigos.gravarAgora(); metricas.gravarAgora(); estatisticas.gravarAgora(); maquinas.gravarAgora(); } catch (e) { console.error(e); }
  process.exit(0);
}

if (require.main === module) {
  process.on('SIGTERM', gravarTudoEsair);
  process.on('SIGINT', gravarTudoEsair);
  // Estatísticas: foto a cada minuto e o total de downloads do GitHub a cada 3 horas.
  const medicoes = metricas.amostrasRecentes(24);
  quedas.semear(medicoes); // primeira vez: aproveita as medições que já existem
  const fora = quedas.iniciar(medicoes.length ? medicoes[medicoes.length - 1].ts : null);
  // Quem avisa que o servidor caiu e voltou é a VPS (vigia.sh). Aqui vai só o que ela não sabe: o motivo.
  if (fora && (fora.m === 'luz' || fora.m === 'travou')) avisos.avulso('info', 'Por que o servidor ficou fora', `${fora.m === 'luz' ? 'O notebook desligou de repente. Pode ter faltado luz, ou ele travou.' : 'O servidor parou sozinho, com o notebook ligado, e o Docker ligou de novo.'}\n\nFicou fora ${duracao(fora.f - fora.i)}.`).catch(() => {});
  setTimeout(conferirCertificado, 20 * 1000).unref(); setInterval(conferirCertificado, 12 * 60 * 60 * 1000).unref();
  const tirarFoto = () => { minuto().catch((e) => console.error('[painel] medição do minuto falhou:', e && e.message)); };
  setTimeout(tirarFoto, 5 * 1000).unref();
  setInterval(tirarFoto, 60 * 1000).unref();
  const anotarDownloads = () => downloads.atualizar().then((d) => { if (d.ok) metricas.registrarDownloads(d.total.instalador); }).catch(() => {});
  setTimeout(anotarDownloads, 3 * 1000).unref();
  setInterval(anotarDownloads, 3 * 60 * 60 * 1000).unref();
  app.listen(PORT, () => {
    console.log(`Servidor do Estrivisor ativo na porta ${PORT} (login obrigatório)`);
  });
}
