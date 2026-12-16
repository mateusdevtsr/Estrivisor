'use strict';
// ============================================================
// Ligações entre amigos ("📞 Ligar").
// - Quem liga cria a chamada; ela fica "tocando" até a outra pessoa atender, recusar ou passar o tempo.
// - Atendeu: as duas pessoas recebem acesso a uma sala de voz só delas (nome sorteado, ninguém adivinha).
// - Só as duas pessoas da chamada podem ver, atender, entrar ou encerrar.
// - Tudo fica só na memória: se o servidor reiniciar, as ligações em andamento acabam (como cair a linha).
// ============================================================
const crypto = require('crypto');

class ErroChamada extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}

const TEMPO_TOCANDO_MS = 40 * 1000;        // sem atender em 40 s: chamada perdida
const GUARDAR_FIM_MS = 10 * 60 * 1000;     // chamadas que acabaram somem da memória depois de 10 min
const DURACAO_MAXIMA_MS = 12 * 60 * 60 * 1000; // uma ligação "esquecida" aberta acaba em 12 h
const MAX_CHAMADAS = 500;
const ATIVAS = new Set(['tocando', 'aceita']);

function criarChamadas({ agora = () => Date.now(), tempoTocando = TEMPO_TOCANDO_MS, aoTerminarSemAtender = null } = {}) {
  const chamadas = new Map(); // id -> chamada

  const publica = (c) => ({ id: c.id, de: c.de, para: c.para, deNome: c.deNome, paraNome: c.paraNome, estado: c.estado, criadaEm: c.criadaEm });

  function terminar(c, estado) {
    const tocava = c.estado === 'tocando';
    c.estado = estado;
    c.terminouEm = agora();
    // Ninguém atendeu (passou o tempo ou quem ligou desistiu): avisa pra deixar "chamada perdida".
    if (tocava && (estado === 'perdida' || estado === 'cancelada') && aoTerminarSemAtender) {
      try { aoTerminarSemAtender(publica(c)); } catch (e) { /* o aviso não pode quebrar a ligação */ }
    }
  }

  // Passa o tempo: quem não atendeu vira "perdida", ligações velhas acabam e as terminadas somem.
  function varrer() {
    const t = agora();
    for (const c of chamadas.values()) {
      if (c.estado === 'tocando' && t - c.criadaEm >= tempoTocando) terminar(c, 'perdida');
      else if (c.estado === 'aceita' && t - c.criadaEm >= DURACAO_MAXIMA_MS) terminar(c, 'encerrada');
    }
    for (const [id, c] of chamadas) if (!ATIVAS.has(c.estado) && t - (c.terminouEm || c.criadaEm) >= GUARDAR_FIM_MS) chamadas.delete(id);
  }

  const ativaDe = (usuario) => [...chamadas.values()].find((c) => ATIVAS.has(c.estado) && (c.de === usuario || c.para === usuario));

  function ligar(de, para, { deNome = '', paraNome = '' } = {}) {
    varrer();
    if (typeof de !== 'string' || typeof para !== 'string' || !de || !para) throw new ErroChamada(400, 'Pessoa inválida.');
    if (de === para) throw new ErroChamada(400, 'Você não pode ligar pra você mesmo.');
    // Quem liga sai da ligação anterior (se tinha uma).
    const minha = ativaDe(de);
    if (minha) terminar(minha, minha.estado === 'tocando' ? (minha.de === de ? 'cancelada' : 'recusada') : 'encerrada');
    if (ativaDe(para)) throw new ErroChamada(409, `${paraNome || 'Essa pessoa'} já está em outra ligação.`);
    if (chamadas.size >= MAX_CHAMADAS) throw new ErroChamada(503, 'Muitas ligações ao mesmo tempo. Tente de novo daqui a pouco.');
    const c = {
      id: crypto.randomBytes(12).toString('hex'),
      sala: 'chamada_' + crypto.randomBytes(12).toString('hex'),
      de, para, deNome: String(deNome).slice(0, 40), paraNome: String(paraNome).slice(0, 40),
      estado: 'tocando', criadaEm: agora(), terminouEm: null,
    };
    chamadas.set(c.id, c);
    return publica(c);
  }

  function pegar(id, usuario) {
    varrer();
    const c = typeof id === 'string' ? chamadas.get(id) : null;
    // Pra quem não é da ligação, ela "não existe" (não dá pra descobrir ligações dos outros).
    if (!c || (c.de !== usuario && c.para !== usuario)) throw new ErroChamada(404, 'Ligação não encontrada.');
    return c;
  }

  function aceitar(id, usuario) {
    const c = pegar(id, usuario);
    if (c.para !== usuario) throw new ErroChamada(403, 'Só quem recebe a ligação pode atender.');
    if (c.estado !== 'tocando') throw new ErroChamada(409, c.estado === 'aceita' ? 'Essa ligação já foi atendida.' : 'Essa ligação já acabou.');
    // Quem atende sai de outra ligação que estivesse tocando pra ela (sem chance de duas ao mesmo tempo).
    for (const o of chamadas.values()) if (o !== c && ATIVAS.has(o.estado) && (o.de === usuario || o.para === usuario)) terminar(o, o.estado === 'tocando' ? (o.de === usuario ? 'cancelada' : 'recusada') : 'encerrada');
    c.estado = 'aceita';
    c.aceitaEm = agora();
    return { ...publica(c), sala: c.sala };
  }

  function recusar(id, usuario) {
    const c = pegar(id, usuario);
    if (c.para !== usuario) throw new ErroChamada(403, 'Só quem recebe a ligação pode recusar.');
    if (c.estado === 'tocando') terminar(c, 'recusada');
    return publica(c);
  }

  // Desligar: antes de atender = desistir (quem ligou) ou recusar (quem recebe); depois = encerrar.
  function encerrar(id, usuario) {
    const c = pegar(id, usuario);
    if (c.estado === 'tocando') terminar(c, c.de === usuario ? 'cancelada' : 'recusada');
    else if (c.estado === 'aceita') terminar(c, 'encerrada');
    return publica(c);
  }

  // Sala de voz da ligação: só as duas pessoas, e só depois de atender.
  function salaPara(id, usuario) {
    const c = pegar(id, usuario);
    if (c.estado !== 'aceita') throw new ErroChamada(409, c.estado === 'tocando' ? 'A ligação ainda não foi atendida.' : 'Essa ligação já acabou.');
    return c.sala;
  }

  // O que o app de cada pessoa precisa saber: quem está ligando pra ela e como estão as ligações dela.
  function situacaoDe(usuario) {
    varrer();
    const recebendo = [];
    const minhas = [];
    for (const c of chamadas.values()) {
      if (c.para === usuario && c.estado === 'tocando') recebendo.push(publica(c));
      if (c.de === usuario || (c.para === usuario && c.estado !== 'tocando')) minhas.push(publica(c));
    }
    return { recebendo: recebendo.slice(0, 5), minhas: minhas.slice(-10) };
  }

  // Conta apagada / acesso cortado: acaba com as ligações dessa pessoa e devolve as salas de voz delas
  // (pra tirar a pessoa de lá também). Com "outro", só as ligações entre as duas (amizade desfeita).
  function encerrarDe(usuario, outro = null) {
    const salas = [];
    for (const c of chamadas.values()) {
      if (!ATIVAS.has(c.estado) || (c.de !== usuario && c.para !== usuario)) continue;
      if (outro && c.de !== outro && c.para !== outro) continue;
      if (c.estado === 'aceita') salas.push(c.sala);
      terminar(c, c.estado === 'tocando' ? 'cancelada' : 'encerrada');
    }
    return salas;
  }

  // Quem ligou (sem mudar nada): pra conferir a amizade ANTES de atender.
  function quemLigou(id, usuario) { return pegar(id, usuario).de; }

  // Nome de sala de ligação (pra o administrador poder tirar alguém de uma ligação).
  const ehSalaDeLigacao = (sala) => typeof sala === 'string' && /^chamada_[0-9a-f]{24}$/.test(sala);

  return { ligar, aceitar, recusar, encerrar, salaPara, situacaoDe, encerrarDe, quemLigou, ehSalaDeLigacao, varrer, _todas: () => chamadas };
}

module.exports = { criarChamadas, ErroChamada, TEMPO_TOCANDO_MS };
