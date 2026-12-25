'use strict';
// ============================================================
// Notificações no celular (Android), pelo Firebase Cloud Messaging (FCM) do Google.
//
// - Cada celular, ao entrar, manda o "endereço de notificação" dele (token do FCM) e o que quer receber:
//   mensagens diretas, menções (@nome) e/ou tudo dos canais de texto. Guardado em aparelhos.json.
// - Quando chega uma mensagem, o servidor decide quem avisa e pede ao Google para entregar.
// - O texto da notificação é curto (até 120 letras). Imagem vira "📷 Imagem".
// - Sem a chave do Firebase no servidor, nada é enviado (o resto funciona igual).
// ============================================================
const fs = require('fs');
const path = require('path');
const { lerComCopia } = require('./lerdados');
const crypto = require('crypto');

const TOKEN = /^[A-Za-z0-9_:.\-]{20,4096}$/;
const MAX_APARELHOS = 5;            // por pessoa (celular novo, reinstalação...)
const MAX_PESSOAS = 5000;
const ESPERA_MESMA_CONVERSA_MS = 4000; // não avisa a mesma pessoa da mesma conversa mais de 1x a cada 4 s
const VALIDADE_APARELHO_MS = 60 * 24 * 60 * 60 * 1000; // aparelho que não aparece há 60 dias sai da lista

const semAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const cortar = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// "@Mateus" (ou "@mateus") no texto menciona quem se chama Mateus naquele servidor.
function mencionou(texto, nome) {
  const n = semAcento(nome).trim();
  if (!n || !texto) return false;
  const t = semAcento(texto);
  let i = t.indexOf('@' + n);
  while (i >= 0) {
    const depois = t[i + 1 + n.length];
    if (depois === undefined || !/[a-z0-9_]/.test(depois)) return true;
    i = t.indexOf('@' + n, i + 1);
  }
  return false;
}

// podeReceber(usuario, aparelho): o servidor diz se aquele celular ainda pode receber avisos
// (a pessoa tem acesso e a sessão de login daquele celular ainda vale). Sem isso, quem foi banido,
// teve as sessões encerradas ou saiu da conta sem internet continuaria recebendo o texto das mensagens.
function criarNotificacoes({ arquivo = null, log = console, agora = () => Date.now(), enviador = null, podeReceber = null } = {}) {
  function tentarLer(caminho) {
    try {
      const l = JSON.parse(fs.readFileSync(caminho, 'utf8'));
      if (l && l.aparelhos && typeof l.aparelhos === 'object') return { aparelhos: l.aparelhos };
    } catch (e) { /* tenta a cópia */ }
    return null;
  }
  const dados = lerComCopia(arquivo, tentarLer, log) || { aparelhos: {} }; // usuario -> [{ token, dm, mencoes, canais, visto, sessao }]
  function gravar() {
    if (!arquivo) return;
    try {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true });
      const tmp = arquivo + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(dados));
      if (fs.existsSync(arquivo)) fs.copyFileSync(arquivo, arquivo + '.bak');
      fs.renameSync(tmp, arquivo);
    } catch (e) { log.error('[notificações] não consegui gravar:', e.message); }
  }

  function registrar(usuario, { token, dm = true, mencoes = true, canais = false, sessao = null } = {}) {
    if (typeof usuario !== 'string' || !usuario) return false;
    if (typeof token !== 'string' || !TOKEN.test(token)) return false;
    // O mesmo celular pode trocar de conta: o token sai de quem tinha antes.
    for (const [u, lista] of Object.entries(dados.aparelhos)) {
      if (u === usuario) continue;
      const resto = lista.filter((a) => a.token !== token);
      if (resto.length !== lista.length) { if (resto.length) dados.aparelhos[u] = resto; else delete dados.aparelhos[u]; }
    }
    if (!dados.aparelhos[usuario] && Object.keys(dados.aparelhos).length >= MAX_PESSOAS) return false;
    const lista = (dados.aparelhos[usuario] || []).filter((a) => a.token !== token);
    const item = { token, dm: dm !== false, mencoes: mencoes !== false, canais: canais === true, visto: agora() };
    if (typeof sessao === 'string' && /^[0-9a-f]{64}$/.test(sessao)) item.sessao = sessao; // qual login deste celular
    lista.push(item);
    dados.aparelhos[usuario] = lista.slice(-MAX_APARELHOS);
    gravar();
    return true;
  }
  function remover(usuario, token) {
    const lista = dados.aparelhos[usuario];
    if (!lista) return;
    const resto = lista.filter((a) => a.token !== token);
    if (resto.length) dados.aparelhos[usuario] = resto; else delete dados.aparelhos[usuario];
    gravar();
  }
  function removerToken(token) {
    let mudou = false;
    for (const [u, lista] of Object.entries(dados.aparelhos)) {
      const resto = lista.filter((a) => a.token !== token);
      if (resto.length !== lista.length) { mudou = true; if (resto.length) dados.aparelhos[u] = resto; else delete dados.aparelhos[u]; }
    }
    if (mudou) gravar();
  }
  function apagarDe(usuario) { if (dados.aparelhos[usuario]) { delete dados.aparelhos[usuario]; gravar(); } }
  function aparelhosDe(usuario) {
    const t = agora();
    return (dados.aparelhos[usuario] || []).filter((a) => t - (a.visto || 0) < VALIDADE_APARELHO_MS);
  }
  // Só os celulares que ainda podem receber (veja podeReceber lá em cima).
  const aparelhosLiberados = (usuario) => aparelhosDe(usuario).filter((a) => !podeReceber || podeReceber(usuario, a));

  // Quem recebe o quê. Devolve [{ usuario, token, titulo, corpo, dados, tag }].
  function planejar(evento) {
    const corpoMsg = evento.temImagem && !String(evento.texto || '').trim() ? '📷 Imagem' : cortar(evento.texto, 120) || '📷 Imagem';
    const envios = [];
    if (evento.tipo === 'dm') {
      for (const a of aparelhosLiberados(evento.para)) {
        if (!a.dm) continue;
        envios.push({ usuario: evento.para, token: a.token, titulo: cortar(evento.autorNome, 40), corpo: corpoMsg,
          dados: { tipo: 'dm', amigo: evento.autor }, tag: 'dm:' + evento.autor });
      }
    } else if (evento.tipo === 'chamada') {
      // Ligação: avisa mesmo com "mensagens diretas" desligado (é alguém tentando falar com você agora).
      for (const a of aparelhosLiberados(evento.para)) {
        envios.push({ usuario: evento.para, token: a.token, titulo: cortar('📞 ' + (evento.autorNome || 'Alguém'), 44), corpo: 'está te ligando no Estrivisor',
          dados: { tipo: 'dm', amigo: evento.autor }, tag: 'chamada:' + evento.autor });
      }
    } else if (evento.tipo === 'canal') {
      for (const m of evento.membros || []) {
        if (!m || m.usuario === evento.autor) continue;
        const marcado = mencionou(evento.texto, m.nome);
        for (const a of aparelhosLiberados(m.usuario)) {
          if (!a.canais && !(a.mencoes && marcado)) continue;
          envios.push({
            usuario: m.usuario, token: a.token,
            titulo: cortar(`${marcado ? '@ ' : ''}${evento.autorNome} em #${evento.canalNome}`, 60),
            corpo: corpoMsg,
            dados: { tipo: 'canal', servidor: evento.servidorId, canal: evento.canalId, servidorNome: cortar(evento.servidorNome, 40) },
            tag: `canal:${evento.servidorId}:${evento.canalId}`
          });
        }
      }
    }
    return envios;
  }

  // enviador pode ser o objeto ou uma função que devolve o objeto (pra trocar sem reiniciar / nos testes)
  const enviadorAtual = () => (typeof enviador === 'function' ? enviador() : enviador);
  const ultimoAviso = new Map(); // "usuario|tag" -> horário
  async function avisar(evento) {
    const env = enviadorAtual();
    if (!env) return { enviados: 0 };
    const t = agora();
    let enviados = 0;
    for (const e of planejar(evento)) {
      const chave = e.usuario + '|' + e.tag + '|' + e.token;
      if (ultimoAviso.has(chave) && t - ultimoAviso.get(chave) < ESPERA_MESMA_CONVERSA_MS) continue;
      ultimoAviso.set(chave, t);
      const r = await env.enviar(e.token, { titulo: e.titulo, corpo: e.corpo, dados: e.dados, tag: e.tag });
      if (r === 'invalido') removerToken(e.token);
      else if (r === 'ok') enviados++;
    }
    if (ultimoAviso.size > 20000) for (const [k, v] of ultimoAviso) if (t - v > 60000) ultimoAviso.delete(k);
    return { enviados };
  }

  return { registrar, remover, removerToken, apagarDe, aparelhosDe, planejar, avisar, ativo: () => Boolean(enviadorAtual()),
    _pessoas: () => Object.keys(dados.aparelhos).length };
}

// ---------- Envio pelo Google (FCM HTTP v1), sem bibliotecas extras ----------
// credenciais = o .json da "conta de serviço" do Firebase (project_id, client_email, private_key).
function criarEnviadorFcm({ credenciais, buscar = fetch, agora = () => Date.now(), log = console }) {
  if (!credenciais || !credenciais.project_id || !credenciais.client_email || !credenciais.private_key) {
    throw new Error('Arquivo da conta de serviço do Firebase incompleto (precisa de project_id, client_email e private_key).');
  }
  let acesso = null; // { token, vence }
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  async function tokenDeAcesso() {
    if (acesso && acesso.vence - agora() > 60000) return acesso.token;
    const iat = Math.floor(agora() / 1000);
    const cabecalho = b64({ alg: 'RS256', typ: 'JWT' });
    const corpo = b64({ iss: credenciais.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 });
    const assinatura = crypto.createSign('RSA-SHA256').update(`${cabecalho}.${corpo}`).sign(credenciais.private_key, 'base64url');
    const r = await buscar('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${cabecalho}.${corpo}.${assinatura}` }).toString()
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error('o Google recusou a chave do Firebase (' + (j.error_description || j.error || r.status) + ')');
    acesso = { token: j.access_token, vence: agora() + (Number(j.expires_in) || 3600) * 1000 };
    return acesso.token;
  }
  async function enviar(token, { titulo, corpo, dados = {}, tag }) {
    try {
      const strDados = {};
      for (const [k, v] of Object.entries(dados)) if (v !== undefined && v !== null) strDados[k] = String(v);
      const r = await buscar(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(credenciais.project_id)}/messages:send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${await tokenDeAcesso()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: {
          token,
          notification: { title: titulo, body: corpo },
          data: strDados,
          android: { priority: 'HIGH', notification: { channel_id: 'mensagens', tag, sound: 'default' } }
        } })
      });
      if (r.ok) return 'ok';
      const j = await r.json().catch(() => ({}));
      const codigos = JSON.stringify(j && j.error ? j.error : {});
      if (r.status === 404 || /UNREGISTERED|registration-token-not-registered/i.test(codigos)
        || (r.status === 400 && /INVALID_ARGUMENT/.test(codigos) && /token/i.test(codigos))) return 'invalido';
      if (r.status === 401) acesso = null;
      log.error('[notificações] o Google não entregou:', r.status, codigos.slice(0, 200));
      return 'erro';
    } catch (e) {
      log.error('[notificações] falha ao enviar:', e.message);
      return 'erro';
    }
  }
  return { enviar };
}

module.exports = { criarNotificacoes, criarEnviadorFcm, mencionou };
