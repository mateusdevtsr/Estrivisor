'use strict';
// ============================================================
// Estatísticas de cada pessoa (perfil, conquistas e resumo do mês/ano).
//
// O tempo em chamada NÃO vem do app dizendo "fiquei 5 horas": o servidor mede sozinho, usando os avisos de
// presença que o app já manda a cada ~10 s. A cada aviso ele soma o tempo desde o aviso anterior, e só se os
// dois avisos diziam "estou numa chamada" (assim ninguém ganha horas de mentira, e o tempo parado entre
// dois avisos distantes não conta). Guarda totais e um resumo por dia (até ~2 anos), nunca conteúdo.
// ============================================================
const fs = require('fs');
const path = require('path');
const { lerComCopia } = require('./lerdados');

const MAX_DT_S = 40;              // aviso mais distante que isso = "perdi a pessoa": não soma o buraco
const MAX_DIAS = 800;
const MAX_JOGOS = 30;             // nomes diferentes por pessoa
const MAX_JOGOS_DIA = 6;
const MAX_PARCEIROS = 40;
const FUSO_MS = -3 * 60 * 60 * 1000; // horário de Brasília (sem horário de verão)
const GRAVAR_APOS_MS = 5000;

const diaDe = (ts) => new Date(ts + FUSO_MS).toISOString().slice(0, 10);
const horaDe = (ts) => new Date(ts + FUSO_MS).getUTCHours();
const PERIGOSOS = /[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g;
const limparJogo = (t) => (typeof t === 'string' ? t.replace(PERIGOSOS, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) : '');
const seguro = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);

function novaPessoa(t) {
  return { desde: t, privado: false, voz: 0, tela: 0, noite: 0, msgs: 0, reacoes: 0, maiorSessao: 0, jogos: {}, parceiros: {}, dias: {} };
}

function criarEstatisticas({ arquivo = null, agora = () => Date.now(), log = console, gravarApos = GRAVAR_APOS_MS } = {}) {
  let dados = { versao: 1, pessoas: Object.create(null) };
  let sujo = false; let relogio = null;
  const anterior = new Map(); // "usuario|servidor" -> { t, voz, tela }
  const sessao = new Map();   // usuario -> segundos seguidos em chamada
  const marcaram = new Map(); // usuario -> Map(aparelho -> quando avisou "perfil privado"), só para apps até a 3.17.1

  function tentarLer(caminho) {
    try {
      const lido = JSON.parse(fs.readFileSync(caminho, 'utf8'));
      if (lido && typeof lido === 'object' && lido.pessoas && typeof lido.pessoas === 'object') return lido;
    } catch (e) { /* tenta a cópia */ }
    return null;
  }
  const lido = lerComCopia(arquivo, tentarLer, log);
  if (lido) dados.pessoas = Object.assign(Object.create(null), lido.pessoas);
  function gravarAgora() {
    if (relogio) { clearTimeout(relogio); relogio = null; }
    if (!sujo || !arquivo) { sujo = false; return; }
    try {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true });
      const tmp = arquivo + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ versao: 1, pessoas: dados.pessoas }));
      if (fs.existsSync(arquivo)) fs.copyFileSync(arquivo, arquivo + '.bak');
      fs.renameSync(tmp, arquivo);
      sujo = false;
    } catch (e) {
      log.error('[estatisticas] não consegui gravar (tento de novo em 30 s):', e.message);
      if (!relogio) { relogio = setTimeout(gravarAgora, 30000); if (relogio.unref) relogio.unref(); }
    }
  }
  function marcarSujo() {
    sujo = true;
    if (!relogio && arquivo) { relogio = setTimeout(gravarAgora, gravarApos); if (relogio.unref) relogio.unref(); }
  }

  const pessoa = (u) => (seguro(dados.pessoas, u) ? dados.pessoas[u] : (dados.pessoas[u] = novaPessoa(agora())));
  function dia(p, t) {
    const d = diaDe(t);
    if (!seguro(p.dias, d)) {
      p.dias[d] = { voz: 0, tela: 0, msgs: 0, reacoes: 0, va: 0, j: {} }; // va = voz com mais alguém (medalhas.js)
      const chaves = Object.keys(p.dias);
      if (chaves.length > MAX_DIAS) chaves.sort().slice(0, chaves.length - MAX_DIAS).forEach((k) => delete p.dias[k]);
    }
    return p.dias[d];
  }
  function somarMapa(mapa, chave, s, max) {
    if (seguro(mapa, chave)) { mapa[chave] += s; return; }
    if (Object.keys(mapa).length >= max) {
      // cheio: troca o menor, só se o novo vai ocupar o lugar de alguém com menos tempo
      let menor = null;
      for (const k of Object.keys(mapa)) if (menor === null || mapa[k] < mapa[menor]) menor = k;
      if (mapa[menor] > s) return;
      delete mapa[menor];
    }
    mapa[chave] = s;
  }

  // Aviso de presença. voz = está numa sala de voz deste servidor; tela = está transmitindo;
  // jogo = nome (só se a pessoa ligou "registrar jogos"); parceiros = quem mais está na mesma sala.
  // Perfil privado: a escolha é da CONTA (definirPrivado) e aí os avisos não mexem mais nela.
  // Apps até a 3.17.1 guardavam a marcação em cada aparelho e mandavam em todo aviso: com o PC marcado e o celular não,
  // o perfil abria e fechava sem parar. Para eles: "privado" vale na hora, e só volta a ser público quando o mesmo
  // aparelho que marcou desmarca (e nenhum outro aberto está marcado).
  function privadoPeloAviso(usuario, privado, aparelho) {
    const p = seguro(dados.pessoas, usuario) ? dados.pessoas[usuario] : null;
    if (p && p.privadoNaConta) return;
    const quem = marcaram.get(usuario) || new Map(); const t = agora();
    if (privado) {
      quem.set(aparelho, t); marcaram.set(usuario, quem);
      if (!p || !p.privado) { pessoa(usuario).privado = true; marcarSujo(); }
      return;
    }
    if (!quem.delete(aparelho)) return;
    for (const [outro, quando] of quem) if (t - quando > 10 * 60 * 1000) quem.delete(outro); // fechado há tempo, ou um login antigo deste mesmo aparelho
    if (quem.size) return;
    marcaram.delete(usuario);
    if (p && p.privado) { p.privado = false; marcarSujo(); }
  }
  function aviso(usuario, servidorId, { voz = false, tela = false, jogo = '', parceiros = [], privado, aparelho = '' } = {}) {
    const t = agora();
    const chave = usuario + '|' + servidorId;
    const ant = anterior.get(chave);
    anterior.set(chave, { t, voz: !!voz, tela: !!(voz && tela) });
    if (typeof privado === 'boolean') privadoPeloAviso(usuario, privado, aparelho);
    // Quem está em 2 servidores avisa os dois: só zera a sequência se saiu da chamada DESTE.
    if (!voz) { if (ant && ant.voz) sessao.delete(usuario); return; }
    if (!ant || !ant.voz) return; // primeiro aviso na sala: ainda não sabe quanto tempo passou
    const dt = (t - ant.t) / 1000;
    if (dt <= 0 || dt > MAX_DT_S) { sessao.delete(usuario); return; }
    const p = pessoa(usuario);
    // Estava em chamada na virada do ano (um aviso antes e outro depois da meia-noite de Brasília).
    const ano = Number(diaDe(t).slice(0, 4));
    if (Number(diaDe(ant.t).slice(0, 4)) === ano - 1) {
      if (!Array.isArray(p.viradas)) p.viradas = [];
      if (!p.viradas.includes(ano)) p.viradas.push(ano);
    }
    const d = dia(p, t);
    p.voz += dt; d.voz += dt;
    if (horaDe(t) < 6) p.noite += dt;
    const seg = (sessao.get(usuario) || 0) + dt;
    sessao.set(usuario, seg);
    if (seg > p.maiorSessao) p.maiorSessao = seg;
    for (const outro of parceiros) {
      if (typeof outro === 'string' && outro !== usuario) somarMapa(p.parceiros, outro, dt, MAX_PARCEIROS);
    }
    if (tela && ant.tela) {
      p.tela += dt; d.tela += dt;
      const nome = limparJogo(jogo);
      if (nome) { somarMapa(p.jogos, nome, dt, MAX_JOGOS); somarMapa(d.j, nome, dt, MAX_JOGOS_DIA); }
    }
    marcarSujo();
  }

  function contar(usuario, campo) {
    const p = pessoa(usuario); const d = dia(p, agora());
    p[campo]++; d[campo]++; marcarSujo();
  }
  const contarMensagem = (u) => contar(u, 'msgs');
  const contarReacao = (u) => contar(u, 'reacoes');

  const ordenar = (mapa, n, chave) => Object.entries(mapa).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, s]) => ({ [chave]: k, s: Math.round(s) }));
  const ativo = (d) => d.voz > 0 || d.msgs > 0 || d.reacoes > 0;

  // Dias seguidos com atividade: a atual (até hoje ou ontem) e a maior de todas.
  function sequencias(p) {
    const dias = Object.keys(p.dias).filter((k) => ativo(p.dias[k])).sort();
    let maior = 0; let corrida = 0; let anteriorDia = null;
    const proximo = (s) => new Date(Date.parse(s + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);
    for (const k of dias) {
      corrida = anteriorDia && proximo(anteriorDia) === k ? corrida + 1 : 1;
      if (corrida > maior) maior = corrida;
      anteriorDia = k;
    }
    const hoje = diaDe(agora()); const ontem = diaDe(agora() - 86400000);
    const atual = anteriorDia && (anteriorDia === hoje || anteriorDia === ontem) ? corrida : 0;
    return { atual, maior, diasAtivos: dias.length };
  }

  // Tudo que o perfil e as conquistas precisam (números, sem conteúdo).
  function resumoCompleto(usuario) {
    if (!seguro(dados.pessoas, usuario)) return { desde: agora(), privado: false, voz: 0, tela: 0, noite: 0, msgs: 0, reacoes: 0, maiorSessao: 0, topJogos: [], topParceiros: [], parceirosFortes: 0, sequenciaAtual: 0, maiorSequencia: 0, diasAtivos: 0 };
    const p = dados.pessoas[usuario];
    const s = sequencias(p);
    return {
      desde: p.desde, privado: !!p.privado,
      voz: Math.round(p.voz), tela: Math.round(p.tela), noite: Math.round(p.noite), msgs: p.msgs, reacoes: p.reacoes, maiorSessao: Math.round(p.maiorSessao),
      topJogos: ordenar(p.jogos, 3, 'nome'), topParceiros: ordenar(p.parceiros, 3, 'usuario'),
      parceirosFortes: Object.values(p.parceiros).filter((x) => x >= 600).length,
      sequenciaAtual: s.atual, maiorSequencia: s.maior, diasAtivos: s.diasAtivos,
    };
  }

  // Resumo de um mês ("2026-11") ou de um ano ("2026").
  function resumoPeriodo(usuario, periodo) {
    if (typeof periodo !== 'string' || !/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(periodo)) return null;
    const vazio = { periodo, voz: 0, tela: 0, msgs: 0, reacoes: 0, diasAtivos: 0, melhorDia: null, topJogos: [], dadosCompletos: false };
    if (!seguro(dados.pessoas, usuario)) return vazio;
    const p = dados.pessoas[usuario];
    const r = { ...vazio }; const jogos = {};
    for (const [k, d] of Object.entries(p.dias)) {
      if (!k.startsWith(periodo)) continue;
      r.voz += d.voz; r.tela += d.tela; r.msgs += d.msgs; r.reacoes += d.reacoes;
      if (ativo(d)) r.diasAtivos++;
      if (d.voz > 0 && (!r.melhorDia || d.voz > r.melhorDia.voz)) r.melhorDia = { dia: k, voz: Math.round(d.voz) };
      for (const [n, s] of Object.entries(d.j || {})) jogos[n] = (jogos[n] || 0) + s;
    }
    r.voz = Math.round(r.voz); r.tela = Math.round(r.tela);
    r.topJogos = ordenar(jogos, 3, 'nome');
    // diz se a pessoa já usava o app antes do período começar (senão o "resumo" é só do pedaço que existe)
    r.dadosCompletos = diaDe(p.desde) <= periodo + (periodo.length === 4 ? '-01-01' : '-01');
    return r;
  }

  // A pessoa escolheu nas Configurações (3.17.2 em diante): vale para a conta toda, em qualquer aparelho.
  const definirPrivado = (usuario, valor) => { const p = pessoa(usuario); p.privado = !!valor; p.privadoNaConta = true; marcaram.delete(usuario); marcarSujo(); };
  const privacidade = (usuario) => { const p = seguro(dados.pessoas, usuario) ? dados.pessoas[usuario] : {}; return { perfilPrivado: !!p.privado, naConta: !!p.privadoNaConta }; };
  const ehPrivado = (usuario) => seguro(dados.pessoas, usuario) && !!dados.pessoas[usuario].privado;

  const exportarDe = (usuario) => (seguro(dados.pessoas, usuario) ? JSON.parse(JSON.stringify(dados.pessoas[usuario])) : null);
  function apagarDe(usuario) {
    let mudou = false;
    if (seguro(dados.pessoas, usuario)) { delete dados.pessoas[usuario]; mudou = true; }
    for (const p of Object.values(dados.pessoas)) if (seguro(p.parceiros, usuario)) { delete p.parceiros[usuario]; mudou = true; }
    for (const k of [...anterior.keys()]) if (k.startsWith(usuario + '|')) anterior.delete(k);
    sessao.delete(usuario); marcaram.delete(usuario);
    if (mudou) marcarSujo();
  }
  // Limpa o que ficou parado na memória (pessoas que saíram sem avisar).
  function faxina() {
    const limite = agora() - 5 * 60 * 1000;
    for (const [k, v] of anterior) if (v.t < limite) anterior.delete(k);
  }
  const intervalo = setInterval(faxina, 60000); if (intervalo.unref) intervalo.unref();

  // Para medalhas.js, que guarda as contagens dela dentro da mesma pessoa.
  const lerPessoa = (u) => (seguro(dados.pessoas, u) ? dados.pessoas[u] : null);
  const todas = () => Object.entries(dados.pessoas);

  return { pessoaDe: pessoa, lerPessoa, todas, marcarSujo, aviso, contarMensagem, contarReacao, resumoCompleto, resumoPeriodo, definirPrivado, privacidade, ehPrivado, exportarDe, apagarDe, gravarAgora, diaDe };
}

module.exports = { criarEstatisticas, limparJogo, diaDe, horaDe };
