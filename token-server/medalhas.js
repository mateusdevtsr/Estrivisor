'use strict';
// ============================================================
// Contagens das medalhas (as regras e textos estão em conquistas.js).
// Tudo é medido pelo SERVIDOR com os avisos de presença (a cada ~10 s) e com o que passa por ele.
// Exceções: som do soundboard, sala de cinema e microfone desligado, que só o app sabe. Como o prêmio é só
// visual, basta conferir que a pessoa está mesmo em chamada e limitar por dia.
//
// Guarda dentro da pessoa em estatisticas.json: p.m (contagens), p.niveis (o maior nível já alcançado),
// p.secretas, p.avisos (medalhas novas que o app ainda não mostrou), p.escolhas e p.pioneiro.
// ============================================================
const { LISTA, SECRETAS, TEMPORADA, CORES_NOME, MOLDURAS, EMOTES, metaDoMes, META_MINIMO_S, avaliar } = require('./conquistas');
const { diaDe, horaDe } = require('./estatisticas');

const MIN = 60 * 1000;
const FUSO_MS = -3 * 60 * MIN; // horário de Brasília
const MAX_DT_MS = 40 * 1000;       // igual ao das estatísticas: buraco maior que isso não conta
const TOLERANCIA_MS = 5 * MIN;     // internet caiu e voltou: a sequência continua
const POR_DIA = { msgs: 100, reacoes: 30, sons: 30, cinema: 3 };
const CINEMA_S = 20 * 60;
const VERIFICAR_MS = 30 * 1000;
const MAX_AVISOS = 20;

const local = (ts) => new Date(ts + FUSO_MS);
const minutoDoDia = (ts) => { const d = local(ts); return d.getUTCHours() * 60 + d.getUTCMinutes(); };

function criarMedalhas({ estatisticas, agora = () => Date.now(), ehFundador = () => false, inicioDe = () => 0, aoGanhar = () => {}, aquecimentoMs = 0 } = {}) {
  const nasceu = agora();
  const ligacoes = new Map();  // usuario|servidor -> { t, canal }
  const seq = new Map();       // usuario -> sequência em chamada { s, inicio, ultimo }
  const cine = new Map();      // usuario -> { s, ultimo, contou }
  const mudo = new Map();      // usuario -> { s, ultimo }
  const sozinho = new Map();   // usuario -> { s, ultimo }
  const entradas = new Map();  // usuario -> [{ canal, t }]
  const chegadas = new Map();  // canal -> { u, t }
  const saidas = new Map();    // canal -> [{ u, t }]
  const reagidas = new Map();  // usuario -> Set("chave#seq")
  const verificado = new Map();

  // Contagens da pessoa. Na primeira vez, começa com o que ela já tinha: ninguém perde nada.
  function contas(p) {
    if (!p.m) p.m = { voz: p.voz || 0, noite: p.noite || 0, maiorSessao: p.maiorSessao || 0, msgs: p.msgs || 0, reacoes: p.reacoes || 0, sons: 0, cinema: 0, casaCheia: 0, amanhecer: 0, chefe: 0 };
    return p.m;
  }
  function contarNoDia(p, campo) {
    const d = diaDe(agora());
    if (!p.m.hoje || p.m.hoje.d !== d) p.m.hoje = { d };
    if ((p.m.hoje[campo] || 0) >= POR_DIA[campo]) return false;
    p.m.hoje[campo] = (p.m.hoje[campo] || 0) + 1;
    p.m[campo] = (p.m[campo] || 0) + 1;
    return true;
  }
  // Soma tempo seguido num mapa; buraco maior que "folga" recomeça. Devolve o estado.
  function seguir(mapa, u, t, dt, folga) {
    let e = mapa.get(u);
    if (!e || t - e.ultimo > folga) { e = { s: 0, inicio: t - dt, ultimo: t }; mapa.set(u, e); }
    e.s += dt / 1000; e.ultimo = t;
    return e;
  }

  function secreta(usuario, id) {
    const p = estatisticas.pessoaDe(usuario);
    if (!p.secretas) p.secretas = {};
    if (p.secretas[id]) return false;
    p.secretas[id] = agora();
    anotarAviso(usuario, p, { id, nivel: 0, secreta: true });
    estatisticas.marcarSujo();
    return true;
  }
  // Medalha de temporada: "vez" é o ano ("2026") ou o mês da meta ("2026-12"). Pode ganhar de novo no ano seguinte.
  function temporada(usuario, id, vez) {
    const p = estatisticas.pessoaDe(usuario);
    if (!p.temporada) p.temporada = {};
    const vezes = p.temporada[id] || [];
    if (vezes.includes(vez)) return false;
    p.temporada[id] = [...vezes, vez].slice(-60);
    anotarAviso(usuario, p, { id, nivel: 0, temporada: true, vez });
    estatisticas.marcarSujo();
    return true;
  }
  function anotarAviso(usuario, p, aviso) {
    p.avisos = [...(p.avisos || []), aviso].slice(-MAX_AVISOS);
    try { aoGanhar(usuario, aviso); } catch (e) { /* o aviso no chat é opcional */ }
  }

  // Cada aviso de presença. ctx: { canal, parceiros: [ids], cinemaCom: n, mudo, transmitindo: n na sala, eu transmito,
  // membros: [ids do servidor] }
  function presenca(usuario, servidorId, ctx) {
    const t = agora();
    const chave = usuario + '|' + servidorId;
    const ant = ligacoes.get(chave);
    const canal = ctx.canal ? servidorId + '/' + ctx.canal : null; // salas de servidores diferentes podem ter o mesmo id
    if (canal) ligacoes.set(chave, { t, canal }); else ligacoes.delete(chave);
    if (!canal) { if (ant) saiu(usuario, ant.canal, t, ctx.sobraram || 0); return; }
    if (!ant || ant.canal !== canal) { if (ant) saiu(usuario, ant.canal, t, 1); entrou(usuario, canal, t); }
    if (!ant || ant.canal !== canal) return;
    const dt = t - ant.t;
    if (dt <= 0 || dt > MAX_DT_MS) return;

    const p = estatisticas.pessoaDe(usuario);
    const m = contas(p);
    const parceiros = ctx.parceiros || [];
    const s = dt / 1000;
    if (Array.isArray(p.viradas) && p.viradas.length) secreta(usuario, 's_anonovo');
    if (parceiros.length) {
      m.voz += s;
      if (horaDe(t) < 6) m.noite += s;
      const dm = diaDe(t);
      for (const k of TEMPORADA) if (k.dias.includes(dm.slice(5))) temporada(usuario, k.id, dm.slice(0, 4));
      if (p.dias && p.dias[dm]) p.dias[dm].va = Math.round(((p.dias[dm].va === undefined ? p.dias[dm].voz || 0 : p.dias[dm].va) + s) * 10) / 10; // tempo do dia com mais alguém (destaques e meta)
      const e = seguir(seq, usuario, t, dt, TOLERANCIA_MS);
      if (e.s > m.maiorSessao) m.maiorSessao = e.s;
      // 6h da manhã, tendo entrado antes da meia-noite
      if (horaDe(ant.t) === 5 && horaDe(t) === 6 && diaDe(e.inicio) < diaDe(t)) m.amanhecer = 1;
      const minuto = 13 * 60 + 13;
      const dia = local(t);
      if (dia.getUTCDay() === 5 && dia.getUTCDate() === 13 && minutoDoDia(ant.t) <= minuto && minutoDoDia(t) >= minuto) secreta(usuario, 's_sexta13');
      if (parceiros.length === 1 && ehFundador(parceiros[0]) && !ehFundador(usuario)) { m.chefe = (m.chefe || 0) + s; if (m.chefe >= 3600) secreta(usuario, 's_chefe'); }
      const membros = ctx.membros || [];
      const naSala = new Set([usuario, ...parceiros]);
      if ((membros.length >= 3 && membros.every((x) => naSala.has(x))) || naSala.size >= 6) {
        const hoje = diaDe(t);
        if (m.casaDia !== hoje) { m.casaDia = hoje; m.casaCheia = (m.casaCheia || 0) + 1; }
      }
      if (ctx.transmito && ctx.transmitindo >= 3) secreta(usuario, 's_central');
      if (ctx.mudo === true) { if (seguir(mudo, usuario, t, dt, MAX_DT_MS).s >= 2 * 3600) secreta(usuario, 's_mudo'); } else mudo.delete(usuario);
      sozinho.delete(usuario);
      if (ctx.cinemaCom > 0) {
        const c = seguir(cine, usuario, t, dt, TOLERANCIA_MS);
        if (!c.contou && c.s >= CINEMA_S) { c.contou = true; contarNoDia(p, 'cinema'); }
      }
    } else {
      mudo.delete(usuario);
      if (seguir(sozinho, usuario, t, dt, MAX_DT_MS).s >= 3600) secreta(usuario, 's_sozinho');
    }
    estatisticas.marcarSujo();
    if (t - (verificado.get(usuario) || 0) >= VERIFICAR_MS) conferir(usuario);
  }

  function entrou(usuario, canal, t) {
    // O servidor acabou de ligar: quem já estava em chamada "entra" de novo, todo mundo junto. Não vale.
    if (t - nasceu < aquecimentoMs) return;
    const lista = [...(entradas.get(usuario) || []), { canal, t }].filter((x) => t - x.t <= 10 * MIN);
    entradas.set(usuario, lista);
    if (lista.filter((x) => x.canal === canal).length >= 5) secreta(usuario, 's_javolto');
    const outra = chegadas.get(canal);
    if (outra && outra.u !== usuario && t - outra.t < 3000) { secreta(usuario, 's_telepatia'); secreta(outra.u, 's_telepatia'); }
    chegadas.set(canal, { u: usuario, t });
    const desde = inicioDe(usuario);
    if (desde) {
      const a = diaDe(desde); const h = diaDe(t);
      if (h.slice(5) === a.slice(5) && h.slice(0, 4) > a.slice(0, 4)) secreta(usuario, 's_parabens');
    }
  }
  // sobraram = quantas pessoas continuam na sala
  function saiu(usuario, canal, t, sobraram) {
    const lista = [...(saidas.get(canal) || []).filter((x) => t - x.t <= MIN && x.u !== usuario), { u: usuario, t }];
    saidas.set(canal, lista);
    if (!sobraram && lista.length >= 3) { lista.forEach((x) => secreta(x.u, 's_fuga')); saidas.delete(canal); }
  }
  // Fechou o app ou saiu do servidor sem o aviso normal.
  function desligou(usuario, servidorId, sobraram = 0) {
    const chave = usuario + '|' + servidorId;
    const ant = ligacoes.get(chave);
    ligacoes.delete(chave);
    if (ant && agora() - ant.t <= 60000) saiu(usuario, ant.canal, agora(), sobraram);
  }

  function mensagem(usuario) { const p = estatisticas.pessoaDe(usuario); contas(p); contarNoDia(p, 'msgs'); estatisticas.marcarSujo(); conferir(usuario); }
  // Uma reação por mensagem: tirar e colocar de novo não conta.
  function reacao(usuario, alvo) {
    const vistas = reagidas.get(usuario) || new Set();
    if (vistas.has(alvo)) return;
    vistas.add(alvo);
    if (vistas.size > 1000) vistas.delete(vistas.values().next().value);
    reagidas.set(usuario, vistas);
    const p = estatisticas.pessoaDe(usuario); contas(p); contarNoDia(p, 'reacoes'); estatisticas.marcarSujo(); conferir(usuario);
  }
  function som(usuario) { const p = estatisticas.pessoaDe(usuario); contas(p); if (contarNoDia(p, 'sons')) { estatisticas.marcarSujo(); conferir(usuario); } }

  // Resumo completo + contagens das medalhas, pronto para avaliar().
  function resumo(usuario) {
    const r = estatisticas.resumoCompleto(usuario);
    const p = estatisticas.lerPessoa(usuario);
    const m = p && p.m ? p.m : { voz: r.voz, noite: r.noite, maiorSessao: r.maiorSessao, msgs: r.msgs, reacoes: r.reacoes, sons: 0, cinema: 0, casaCheia: 0, amanhecer: 0 };
    const desde = inicioDe(usuario) || 0;
    return { ...r, m, diasDeCasa: desde ? Math.floor((agora() - desde) / 86400000) : 0 };
  }
  function situacao(usuario) {
    const p = estatisticas.lerPessoa(usuario) || {};
    return avaliar(resumo(usuario), p.niveis || {});
  }
  // Compara com o maior nível já guardado. A primeira vez só anota (senão choveria aviso do que a pessoa já tinha).
  function conferir(usuario) {
    verificado.set(usuario, agora());
    const p = estatisticas.pessoaDe(usuario);
    const primeira = !p.niveis;
    const antes = p.niveis || {};
    const lista = situacao(usuario);
    const novos = {};
    for (const c of lista) {
      if (c.nivel) novos[c.id] = c.nivel;
      if (!primeira && c.nivel > (antes[c.id] || 0)) anotarAviso(usuario, p, { id: c.id, nivel: c.nivel, unico: c.niveis === 1 });
    }
    if (primeira || JSON.stringify(novos) !== JSON.stringify(antes)) { p.niveis = novos; estatisticas.marcarSujo(); }
    const s = Object.keys(p.secretas || {}).filter((x) => x !== 's_cacador' && x !== 's_colecao');
    if (s.length >= 5) secreta(usuario, 's_cacador');
    if (lista.every((c) => c.nivel > 0)) secreta(usuario, 's_colecao');
  }

  // ---- Prêmios e escolhas ----
  function direitos(usuario) {
    const p = estatisticas.lerPessoa(usuario) || {};
    const niveis = {}; let ouros = 0;
    for (const c of situacao(usuario)) { niveis[c.id] = c.nivel; if (c.niveis === 3 && c.nivel === 3) ouros++; }
    return { niveis, ouros, pioneiro: Number(p.pioneiro) || 0, fundador: ehFundador(usuario) === true, secretas: Object.keys(p.secretas || {}), temporada: p.temporada || {} };
  }
  const moldurasDe = (x) => MOLDURAS.filter((k) => k.pode(x)).map((k) => k.id);
  function emotesDe(x) {
    const nivel = (de) => (de === 'fundador' ? (x.fundador ? 3 : 0) : de === 'secreta' ? (x.secretas.length ? 3 : 0) : de === 'novato' ? (x.niveis.novato ? 1 : 0) : x.niveis[de] || 0);
    return EMOTES.map((e) => ({ id: e.id, nivel: nivel(e.de) })).filter((e) => e.nivel > 0);
  }
  function possuidas(x) {
    return new Set([...Object.keys(x.niveis).filter((k) => x.niveis[k] > 0), ...x.secretas, ...Object.keys(x.temporada || {}), ...(x.pioneiro ? ['pioneiro'] : []), ...(x.fundador ? ['fundador'] : [])]);
  }
  // O que os outros veem: moldura em uso e as escolhas ainda válidas.
  function visual(usuario, x = direitos(usuario)) {
    const p = estatisticas.lerPessoa(usuario) || {};
    const e = p.escolhas || {};
    const minhas = moldurasDe(x); const tem = possuidas(x);
    const moldura = e.moldura === 'nenhuma' ? '' : minhas.includes(e.moldura) ? e.moldura : (minhas[0] || '');
    // Medalha ao lado do nome (escolha da pessoa) e cor do nome (a melhor que ela tem, ou a escolhida).
    const destaque = tem.has(e.destaque) && !['fundador', 'pioneiro'].includes(e.destaque) ? e.destaque : '';
    const cores = coresDe(x);
    const cor = e.cor === 'nenhuma' ? '' : cores.includes(e.cor) ? e.cor : (cores[0] || '');
    return { moldura, destaque, cor, vitrine: (Array.isArray(e.vitrine) ? e.vitrine : []).filter((id) => tem.has(id)).slice(0, 5) };
  }
  const coresDe = (x) => CORES_NOME.filter((k) => k.pode(x)).map((k) => k.id);
  function escolher(usuario, { moldura, vitrine, destaque, cor } = {}) {
    const x = direitos(usuario);
    const p = estatisticas.pessoaDe(usuario);
    const e = { ...(p.escolhas || {}) };
    if (moldura !== undefined) {
      if (moldura !== 'nenhuma' && !moldurasDe(x).includes(moldura)) return null;
      e.moldura = moldura;
    }
    if (destaque !== undefined) {
      if (destaque !== '' && !possuidas(x).has(destaque)) return null;
      e.destaque = destaque;
    }
    if (cor !== undefined) {
      if (cor !== 'nenhuma' && !coresDe(x).includes(cor)) return null;
      e.cor = cor;
    }
    if (vitrine !== undefined) {
      const tem = possuidas(x);
      if (!Array.isArray(vitrine) || vitrine.length > 5 || new Set(vitrine).size !== vitrine.length || !vitrine.every((id) => tem.has(id))) return null;
      e.vitrine = [...vitrine];
    }
    p.escolhas = e; estatisticas.marcarSujo();
    return visual(usuario);
  }
  function pendentes(usuario) { return ((estatisticas.lerPessoa(usuario) || {}).avisos || []).slice(); }
  function avisosVistos(usuario, quantos) {
    const p = estatisticas.lerPessoa(usuario);
    if (!p || !p.avisos) return;
    p.avisos = p.avisos.slice(Math.max(0, Math.min(MAX_AVISOS, Number(quantos) || 0)));
    if (!p.avisos.length) delete p.avisos;
    estatisticas.marcarSujo();
  }

  // ---- Destaques da semana e meta do grupo (somam os dias que o servidor já guarda) ----
  const DIA_MS = 86400000;
  // Tempo do dia com mais alguém; antes desta versão só existia o total.
  const horasDoDia = (d) => (d.va !== undefined ? Math.max(d.va, 0) : d.voz || 0);
  function segundaDe(ts) { const d = local(ts); return diaDe(ts - ((d.getUTCDay() + 6) % 7) * DIA_MS); }
  function somar(usuario, de, ate) {
    const p = estatisticas.lerPessoa(usuario); const r = { voz: 0, tela: 0, reacoes: 0 };
    for (const [k, d] of Object.entries((p && p.dias) || {})) if (k >= de && k <= ate) { r.voz += horasDoDia(d); r.tela += d.tela || 0; r.reacoes += d.reacoes || 0; }
    return r;
  }
  // semanas = 0 (esta) ou 1 (a passada). Quem tem perfil privado não entra.
  function semana(membros, semanas = 0) {
    const de = segundaDe(agora() - semanas * 7 * DIA_MS);
    const ate = diaDe(Date.parse(de + 'T12:00:00Z') + 6 * DIA_MS);
    const linhas = membros.filter((u) => !estatisticas.ehPrivado(u)).map((u) => ({ usuario: u, ...somar(u, de, ate) }));
    const melhor = (campo, minimo) => { const l = linhas.filter((x) => x[campo] >= minimo).sort((a, b) => b[campo] - a[campo]); return l[0] ? { tipo: campo, usuario: l[0].usuario, valor: Math.round(l[0][campo]) } : null; };
    return { de, ate, destaques: [melhor('voz', 60), melhor('tela', 60), melhor('reacoes', 1)].filter(Boolean) };
  }
  // A meta soma todo mundo (é só o total do grupo). Bateu: ganha quem ajudou.
  function meta(membros) {
    const mes = diaDe(agora()).slice(0, 7);
    const horas = membros.map((u) => [u, somar(u, mes + '-01', mes + '-31').voz]);
    const feito = Math.round(horas.reduce((t, [, s]) => t + s, 0)); const alvo = metaDoMes(membros.length);
    if (membros.length >= 2 && feito >= alvo) for (const [u, s] of horas) if (s >= META_MINIMO_S) temporada(u, 't_meta', mes);
    return { mes, feito, alvo };
  }

  // ---- Pioneiros: a lista é confirmada pelo administrador (nº por ordem) e fecha depois ----
  const pioneiros = () => estatisticas.todas().filter(([, p]) => p.pioneiro > 0).map(([usuario, p]) => ({ usuario, numero: p.pioneiro })).sort((a, b) => a.numero - b.numero);
  function definirPioneiros(lista) {
    for (const [, p] of estatisticas.todas()) delete p.pioneiro;
    lista.forEach((u, i) => { estatisticas.pessoaDe(u).pioneiro = i + 1; });
    estatisticas.marcarSujo();
    return pioneiros();
  }

  function esquecer(usuario) {
    for (const mapa of [seq, cine, mudo, sozinho, entradas, reagidas, verificado]) mapa.delete(usuario);
    for (const k of [...ligacoes.keys()]) if (k.startsWith(usuario + '|')) ligacoes.delete(k);
    for (const [c, x] of chegadas) if (x.u === usuario) chegadas.delete(c);
    for (const [c, l] of saidas) saidas.set(c, l.filter((x) => x.u !== usuario));
  }
  function faxina() {
    const t = agora();
    for (const mapa of [seq, cine, mudo, sozinho]) for (const [k, v] of mapa) if (t - v.ultimo > 2 * TOLERANCIA_MS) mapa.delete(k);
    for (const [k, v] of ligacoes) if (t - v.t > TOLERANCIA_MS) ligacoes.delete(k);
    for (const [k, l] of entradas) if (!l.some((x) => t - x.t <= 10 * MIN)) entradas.delete(k);
    for (const [k, l] of saidas) if (!l.some((x) => t - x.t <= MIN)) saidas.delete(k);
    for (const [k, v] of chegadas) if (t - v.t > MIN) chegadas.delete(k);
  }
  const intervalo = setInterval(faxina, 5 * MIN); if (intervalo.unref) intervalo.unref();

  return { temporada, coresDe, semana, meta, presenca, desligou, mensagem, reacao, som, secreta, resumo, situacao, conferir, direitos, moldurasDe, emotesDe, visual, escolher, pendentes, avisosVistos, pioneiros, definirPioneiros, esquecer, faxina };
}

const TITULOS = Object.fromEntries([...LISTA, ...SECRETAS, ...TEMPORADA].map((c) => [c.id, c.titulo]));
module.exports = { criarMedalhas, TITULOS };
