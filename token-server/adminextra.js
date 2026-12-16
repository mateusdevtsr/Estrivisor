'use strict';
// ============================================================
// Administração (parte 2): o que o administrador guarda e ajusta pelo app, sem mexer no server.env.
//  - moderadores (ajudantes com poderes limitados: pedidos de acesso e denúncias);
//  - notas internas sobre uma pessoa (só a administração vê);
//  - advertências (aviso formal que a pessoa precisa ler);
//  - aviso geral (uma mensagem pra todo mundo, com validade);
//  - configurações ao vivo (versão mínima do app, máximo por sala, modo manutenção);
//  - interruptores de recursos (imagens, prévia de links, sons do servidor).
// Não conhece HTTP: só guarda, confere e devolve. Gravação segura (temporário + .bak + troca).
// ============================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_NOTAS = 20;
const MAX_ADVERTENCIAS = 20;
const MAX_MODERADORES = 20;
const RECURSOS = ['imagens', 'previas', 'sons'];
const PERIGOSOS = /[\u0000-\u0009\u000b-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g;
const ID_PESSOA = /^(discord|local):[A-Za-z0-9-]{1,40}$/;

class ErroAdmin extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}

const limpar = (t, max) => (typeof t === 'string' ? t.replace(/\r\n?/g, '\n').replace(PERIGOSOS, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');
const pessoaOk = (u) => { if (typeof u !== 'string' || !ID_PESSOA.test(u)) throw new ErroAdmin(400, 'Pessoa inválida.'); return u; };

function criarAdminExtra({ arquivo = null, agora = () => Date.now(), log = console } = {}) {
  const vazio = () => ({ versao: 1, moderadores: {}, notas: {}, advertencias: {}, cargos: {}, aviso: null, config: { versaoMinima: null, maxPorSala: null, manutencao: false, manutencaoTexto: '' }, recursos: {} });
  let dados = vazio();

  function tentarLer(caminho) {
    try {
      const l = JSON.parse(fs.readFileSync(caminho, 'utf8'));
      if (l && typeof l === 'object' && l.versao === 1) {
        const b = vazio();
        for (const k of ['moderadores', 'notas', 'advertencias', 'cargos', 'recursos']) if (l[k] && typeof l[k] === 'object' && !Array.isArray(l[k])) b[k] = l[k];
        if (l.aviso && typeof l.aviso === 'object' && typeof l.aviso.texto === 'string') b.aviso = l.aviso;
        if (l.config && typeof l.config === 'object') b.config = { ...b.config, ...l.config };
        return b;
      }
    } catch (e) { /* tenta a cópia */ }
    return null;
  }
  if (arquivo && fs.existsSync(arquivo)) {
    const l = tentarLer(arquivo) || (fs.existsSync(arquivo + '.bak') ? tentarLer(arquivo + '.bak') : null);
    if (l) dados = l; else log.error('[admin] arquivo ilegível; as configurações da administração começam vazias.');
  }
  function gravar() {
    if (!arquivo) return;
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    const tmp = arquivo + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(dados, null, 1));
    if (fs.existsSync(arquivo)) fs.copyFileSync(arquivo, arquivo + '.bak');
    fs.renameSync(tmp, arquivo);
  }
  const tem = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);

  // ---------- Moderadores ----------
  const ehModerador = (usuario) => typeof usuario === 'string' && tem(dados.moderadores, usuario);
  function listarModeradores() {
    return Object.entries(dados.moderadores).map(([usuario, m]) => ({ usuario, desde: m.desde, por: m.por })).sort((a, b) => a.desde - b.desde);
  }
  function tornarModerador(usuario, por) {
    pessoaOk(usuario);
    if (!/^discord:\d{5,25}$/.test(usuario)) throw new ErroAdmin(400, 'Só contas do Discord podem ser moderadoras.');
    if (ehModerador(usuario)) throw new ErroAdmin(409, 'Essa pessoa já é moderadora.');
    if (Object.keys(dados.moderadores).length >= MAX_MODERADORES) throw new ErroAdmin(409, `No máximo ${MAX_MODERADORES} moderadores.`);
    dados.moderadores[usuario] = { desde: agora(), por: por || '' };
    dados.cargos[usuario] = { id: crypto.randomBytes(4).toString('hex'), tipo: 'entrou', ts: agora() };
    gravar();
  }
  // avisar=false: a pessoa perdeu o acesso (punida/removida) e não vai ver aviso nenhum.
  function tirarModerador(usuario, { avisar = true } = {}) {
    if (!ehModerador(usuario)) return false;
    delete dados.moderadores[usuario];
    if (avisar) dados.cargos[usuario] = { id: crypto.randomBytes(4).toString('hex'), tipo: 'saiu', ts: agora() };
    else delete dados.cargos[usuario];
    gravar();
    return true;
  }
  // Aviso de mudança de cargo que a pessoa ainda não viu (um só: o mais recente vale).
  function cargoPendente(usuario) {
    const c = tem(dados.cargos, usuario) ? dados.cargos[usuario] : null;
    return c ? { id: c.id, tipo: c.tipo, ts: c.ts } : null;
  }
  function marcarCargoVisto(usuario, id) {
    const c = tem(dados.cargos, usuario) ? dados.cargos[usuario] : null;
    if (!c || c.id !== id) return false;
    delete dados.cargos[usuario];
    gravar();
    return true;
  }

  // ---------- Notas internas ----------
  function notasDe(usuario) { return tem(dados.notas, usuario) ? dados.notas[usuario].map((n) => ({ ...n })) : []; }
  function anotar(usuario, texto, por, porNome) {
    pessoaOk(usuario);
    const t = limpar(texto, 300);
    if (!t) throw new ErroAdmin(400, 'Escreva a nota.');
    const lista = tem(dados.notas, usuario) ? dados.notas[usuario] : (dados.notas[usuario] = []);
    const nota = { id: crypto.randomBytes(4).toString('hex'), ts: agora(), por: por || '', porNome: String(porNome || '').slice(0, 40), texto: t };
    lista.push(nota);
    if (lista.length > MAX_NOTAS) lista.splice(0, lista.length - MAX_NOTAS);
    gravar();
    return { ...nota };
  }
  function apagarNota(usuario, id) {
    if (!tem(dados.notas, usuario)) return false;
    const antes = dados.notas[usuario].length;
    dados.notas[usuario] = dados.notas[usuario].filter((n) => n.id !== id);
    if (!dados.notas[usuario].length) delete dados.notas[usuario];
    if ((dados.notas[usuario] || []).length === antes) return false;
    gravar();
    return true;
  }

  // ---------- Advertências ----------
  function advertir(usuario, texto, por) {
    pessoaOk(usuario);
    const t = limpar(texto, 400);
    if (!t) throw new ErroAdmin(400, 'Escreva o texto da advertência.');
    const lista = tem(dados.advertencias, usuario) ? dados.advertencias[usuario] : (dados.advertencias[usuario] = []);
    const adv = { id: crypto.randomBytes(4).toString('hex'), ts: agora(), por: por || '', texto: t, lidaEm: null };
    lista.push(adv);
    if (lista.length > MAX_ADVERTENCIAS) lista.splice(0, lista.length - MAX_ADVERTENCIAS);
    gravar();
    return { ...adv };
  }
  function advertenciasDe(usuario) { return tem(dados.advertencias, usuario) ? dados.advertencias[usuario].map((a) => ({ ...a })) : []; }
  const advertenciasPendentes = (usuario) => advertenciasDe(usuario).filter((a) => !a.lidaEm).map((a) => ({ id: a.id, ts: a.ts, texto: a.texto }));
  function marcarLida(usuario, id) {
    const a = tem(dados.advertencias, usuario) ? dados.advertencias[usuario].find((x) => x.id === id) : null;
    if (!a) throw new ErroAdmin(404, 'Advertência não encontrada.');
    if (!a.lidaEm) { a.lidaEm = agora(); gravar(); }
    return true;
  }

  // ---------- Aviso geral ----------
  function definirAviso(texto, horas, por) {
    const t = limpar(texto, 300);
    if (!t) throw new ErroAdmin(400, 'Escreva o aviso.');
    const h = Number(horas);
    if (!Number.isFinite(h) || h < 1 || h > 24 * 30) throw new ErroAdmin(400, 'O aviso deve valer de 1 hora a 30 dias.');
    dados.aviso = { id: crypto.randomBytes(4).toString('hex'), texto: t, ts: agora(), ate: agora() + Math.round(h * 3600 * 1000), por: por || '' };
    gravar();
    return { ...dados.aviso };
  }
  function tirarAviso() { if (!dados.aviso) return false; dados.aviso = null; gravar(); return true; }
  function avisoAtual() {
    const a = dados.aviso;
    if (!a || !(a.ate > agora())) return null;
    return { id: a.id, texto: a.texto, ts: a.ts, ate: a.ate };
  }

  // ---------- Configurações ao vivo ----------
  // null = "usar o que está no server.env".
  function config() { return { ...dados.config }; }
  function definirConfig(novas) {
    const c = { ...dados.config };
    if (novas && tem(novas, 'versaoMinima')) {
      const v = novas.versaoMinima;
      if (v === null || v === '') c.versaoMinima = null;
      else if (typeof v === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v.trim())) c.versaoMinima = v.trim();
      else throw new ErroAdmin(400, 'Versão mínima inválida. Use o formato 3.15.0 (ou deixe em branco).');
    }
    if (novas && tem(novas, 'maxPorSala')) {
      const m = novas.maxPorSala;
      if (m === null || m === '') c.maxPorSala = null;
      else if ((typeof m === 'number' || (typeof m === 'string' && /^\d{1,3}$/.test(m.trim()))) && Number.isInteger(Number(m)) && Number(m) >= 0 && Number(m) <= 100) c.maxPorSala = Number(m);
      else throw new ErroAdmin(400, 'Máximo por sala inválido. Use um número de 0 (sem limite) a 100.');
    }
    if (novas && tem(novas, 'manutencao')) c.manutencao = novas.manutencao === true;
    if (novas && tem(novas, 'manutencaoTexto')) c.manutencaoTexto = limpar(novas.manutencaoTexto, 200);
    dados.config = c;
    gravar();
    return config();
  }

  // ---------- Interruptores de recursos (ligado por padrão) ----------
  const recursoLigado = (nome) => !(tem(dados.recursos, nome) && dados.recursos[nome] === false);
  function recursos() { const r = {}; for (const n of RECURSOS) r[n] = recursoLigado(n); return r; }
  function definirRecurso(nome, ligado) {
    if (!RECURSOS.includes(nome)) throw new ErroAdmin(400, 'Recurso inválido.');
    if (ligado === true) delete dados.recursos[nome]; else dados.recursos[nome] = false;
    gravar();
    return recursos();
  }

  // Conta apagada: tira o que é DELA (cargo e advertências). As notas internas ficam (registro de moderação).
  function apagarDe(usuario) {
    let mudou = false;
    if (ehModerador(usuario)) { delete dados.moderadores[usuario]; mudou = true; }
    if (tem(dados.advertencias, usuario)) { delete dados.advertencias[usuario]; mudou = true; }
    if (tem(dados.cargos, usuario)) { delete dados.cargos[usuario]; mudou = true; }
    if (mudou) gravar();
  }

  return {
    ehModerador, listarModeradores, tornarModerador, tirarModerador, cargoPendente, marcarCargoVisto,
    notasDe, anotar, apagarNota,
    advertir, advertenciasDe, advertenciasPendentes, marcarLida,
    definirAviso, tirarAviso, avisoAtual,
    config, definirConfig, recursos, recursoLigado, definirRecurso, apagarDe,
  };
}

module.exports = { criarAdminExtra, ErroAdmin, RECURSOS };
