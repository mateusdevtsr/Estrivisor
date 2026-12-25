'use strict';
// ============================================================
// Histórico de quedas, só para o painel do administrador (/data/quedas.json).
//
// Tipos de queda:
//   servidor = o servidor do notebook ficou desligado (descoberto quando ele volta, pela última "batida")
//   internet = o servidor estava ligado, mas a internet de casa caiu
//   calls    = o LiveKit (VPS) não respondeu
//   acesso   = de fora ninguém conseguia chegar no servidor, mesmo com ele ligado (quem vê isso é a VPS)
//
// A "batida" é um arquivinho com a hora, escrito uma vez por minuto e na hora de desligar. Quando o servidor liga de
// novo, a diferença entre a batida e agora diz quanto tempo ele ficou fora e se foi desligado direito ou de repente.
// ============================================================
const fs = require('fs');
const os = require('os');
const path = require('path');
const { lerComCopia } = require('./lerdados');

const DIA_MS = 24 * 60 * 60 * 1000;
const FUSO_MS = -3 * 60 * 60 * 1000;      // horário de Brasília
const QUEDA_MIN_MS = 3 * 60 * 1000;       // menos do que isso desligado é só um reinício
const JUNTAR_MS = 5 * 60 * 1000;          // caiu de novo logo depois de voltar: é a mesma queda
const MAX_QUEDAS = 1000;
const MAX_REINICIOS = 200;
const TIPOS = Object.freeze(['servidor', 'internet', 'calls', 'acesso']);
const FORA_DO_APP = Object.freeze(['servidor', 'internet', 'acesso']); // nestas, ninguém consegue usar o app

const diaDe = (ts) => new Date(ts + FUSO_MS).toISOString().slice(0, 10);
const inicioDoDia = (dia) => Date.parse(dia + 'T00:00:00Z') - FUSO_MS;
const numeroOk = (x) => typeof x === 'number' && Number.isFinite(x) && x > 0;

// Tempo coberto por uma lista de intervalos, contando uma vez só o que se sobrepõe, dentro de [de, ate].
function tempoCoberto(intervalos, de, ate) {
  let total = 0; let fim = de;
  for (const [a, b] of intervalos.map(([x, y]) => [Math.max(x, de), Math.min(y, ate)]).filter(([x, y]) => y > x).sort((p, q) => p[0] - q[0])) {
    if (b <= fim) continue;
    total += b - Math.max(a, fim); fim = b;
  }
  return total;
}

function criarQuedas({ arquivo = null, agora = () => Date.now(), log = console, ligadoDaMaquinaSeg = () => os.uptime() } = {}) {
  const arquivoBatida = arquivo ? path.join(path.dirname(arquivo), 'batida.txt') : null;
  let dados = { versao: 1, desde: null, quedas: [], reinicios: [] };
  const falhas = {}; // tipo -> { vezes, primeira }

  function tentarLer(caminho) {
    try { const l = JSON.parse(fs.readFileSync(caminho, 'utf8')); if (l && Array.isArray(l.quedas)) return l; } catch (e) { /* tenta a cópia */ }
    return null;
  }
  const lido = lerComCopia(arquivo, tentarLer, log);
  if (lido) {
    dados.desde = numeroOk(lido.desde) ? lido.desde : null;
    dados.quedas = lido.quedas.filter((q) => q && TIPOS.includes(q.t) && numeroOk(q.i) && (q.f === null || (numeroOk(q.f) && q.f >= q.i)))
      .map((q) => ({ t: q.t, i: q.i, f: q.f, m: typeof q.m === 'string' ? q.m.slice(0, 20) : '' })).slice(-MAX_QUEDAS);
    dados.reinicios = (Array.isArray(lido.reinicios) ? lido.reinicios : []).filter((r) => r && numeroOk(r.ts)).map((r) => ({ ts: r.ts, seg: Math.max(0, Math.round(Number(r.seg) || 0)) })).slice(-MAX_REINICIOS);
  }

  function gravar() {
    if (!arquivo) return;
    try {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true });
      const tmp = arquivo + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(dados));
      if (fs.existsSync(arquivo)) fs.copyFileSync(arquivo, arquivo + '.bak');
      fs.renameSync(tmp, arquivo);
    } catch (e) { log.error('[quedas] não consegui gravar:', e.message); }
  }
  const aberta = (t) => dados.quedas.find((q) => q.t === t && q.f === null) || null;
  function abrir(t, i, m) {
    const ultima = dados.quedas.filter((q) => q.t === t).sort((a, b) => a.i - b.i).pop();
    if (ultima && ultima.f !== null && i - ultima.f < JUNTAR_MS) ultima.f = null;
    else dados.quedas.push({ t, i, f: null, m });
    if (dados.quedas.length > MAX_QUEDAS) dados.quedas.splice(0, dados.quedas.length - MAX_QUEDAS);
    gravar();
  }

  // ---------- batida ----------
  function lerBatida() {
    try { const m = /^(\d{12,14}) ([01])$/.exec(fs.readFileSync(arquivoBatida, 'utf8').trim()); return m ? { ts: Number(m[1]), limpo: m[2] === '1' } : null; } catch (e) { return null; }
  }
  // limpo = o servidor está sendo desligado do jeito certo (docker stop, reinício do notebook).
  function bater({ limpo = false } = {}) {
    if (!arquivoBatida) return;
    try { fs.writeFileSync(arquivoBatida + '.tmp', `${agora()} ${limpo ? 1 : 0}`); fs.renameSync(arquivoBatida + '.tmp', arquivoBatida); } catch (e) { /* a próxima tenta de novo */ }
  }

  // Uma vez, quando o servidor liga: quanto tempo ficou fora e por quê. Devolve a queda (ou null).
  // ultimaMedicao: a última foto por minuto. Se ela for mais nova que a batida, quem estava rodando era um servidor de
  // antes deste recurso (que não batia): vale ela, e o motivo conta como desligado do jeito certo.
  function iniciar(ultimaMedicao = null) {
    const t = agora(); let b = arquivoBatida ? lerBatida() : null; let queda = null;
    if (numeroOk(ultimaMedicao) && (!b || ultimaMedicao > b.ts + 2 * 60000)) b = { ts: ultimaMedicao, limpo: true };
    if (!dados.desde) dados.desde = b ? Math.min(b.ts, t) : t;
    if (b && b.ts < t) {
      const fora = t - b.ts;
      for (const q of dados.quedas) if (q.f === null) q.f = Math.max(q.i, b.ts); // o que estava aberto parou de ser medido aqui
      const reiniciou = ligadoDaMaquinaSeg() * 1000 < fora + 60000; // a máquina também acabou de ligar
      if (fora >= QUEDA_MIN_MS) {
        queda = { t: 'servidor', i: b.ts, f: t, m: b.limpo ? (reiniciou ? 'reiniciado' : 'parado') : (reiniciou ? 'luz' : 'travou') };
        dados.quedas.push(queda);
      } else dados.reinicios.push({ ts: t, seg: Math.round(fora / 1000) });
      if (dados.reinicios.length > MAX_REINICIOS) dados.reinicios.splice(0, dados.reinicios.length - MAX_REINICIOS);
    }
    gravar(); bater();
    return queda ? { ...queda } : null;
  }

  // Uma vez por minuto. true = respondeu, false = falhou, null = não dá para saber (não abre nem fecha queda).
  // Precisa falhar duas vezes seguidas: uma falha solta costuma ser só um soluço da rede.
  function observar(estado) {
    const t = agora();
    for (const [tipo, ok] of Object.entries(estado)) {
      if (!TIPOS.includes(tipo) || (ok !== true && ok !== false)) continue;
      if (ok) {
        delete falhas[tipo];
        const q = aberta(tipo); if (q) { q.f = t; gravar(); }
      } else {
        const x = falhas[tipo] || (falhas[tipo] = { vezes: 0, primeira: t }); x.vezes++;
        if (x.vezes >= 2 && !aberta(tipo)) abrir(tipo, x.primeira, tipo);
      }
    }
  }

  // Quedas que a VPS viu olhando de fora: [{ inicio, fim|null }]. As que o servidor já explicou (estava desligado, sem
  // internet ou só reiniciando nessa hora) não entram de novo.
  function importar(lista) {
    let mudou = false; const t = agora();
    for (const x of lista || []) {
      if (!x || !numeroOk(x.inicio) || (x.fim !== null && !(numeroOk(x.fim) && x.fim >= x.inicio)) || x.inicio > t + 60000) continue;
      const fim = x.fim === null ? t : x.fim;
      const mesma = dados.quedas.find((q) => q.t === 'acesso' && Math.abs(q.i - x.inicio) < 1000);
      const explicada = dados.quedas.some((q) => q !== mesma && (q.t === 'servidor' || q.t === 'internet') && q.i < fim + JUNTAR_MS && (q.f === null ? t : q.f) > x.inicio - JUNTAR_MS)
        || dados.reinicios.some((r) => { const ini = r.ts - r.seg * 1000; return ini < fim + 60000 && r.ts > x.inicio - 60000 && fim - x.inicio <= r.seg * 1000 + JUNTAR_MS; });
      if (explicada) { if (mesma) { dados.quedas.splice(dados.quedas.indexOf(mesma), 1); mudou = true; } continue; }
      if (mesma) { if (mesma.f !== x.fim) { mesma.f = x.fim; mudou = true; } continue; }
      dados.quedas.push({ t: 'acesso', i: x.inicio, f: x.fim, m: 'acesso' }); mudou = true;
    }
    if (mudou) { dados.quedas.sort((a, b) => a.i - b.i); if (dados.quedas.length > MAX_QUEDAS) dados.quedas.splice(0, dados.quedas.length - MAX_QUEDAS); gravar(); }
  }

  // Só na primeira vez: descobre as quedas das últimas 24 h pelas medições por minuto que já existiam.
  function semear(amostras) {
    if (dados.desde || !Array.isArray(amostras) || !amostras.length) return false;
    dados.desde = amostras[0].ts;
    let ruim = null;
    amostras.forEach((a, k) => {
      const antes = amostras[k - 1];
      if (antes) {
        const vao = a.ts - antes.ts;
        if (vao >= QUEDA_MIN_MS + 60000) dados.quedas.push({ t: 'servidor', i: antes.ts, f: a.ts, m: 'antigo' });
        else if (vao >= 100000) dados.reinicios.push({ ts: a.ts, seg: Math.round((vao - 60000) / 1000) });
      }
      if (!a.livekitOk) { if (!ruim) ruim = { i: a.ts, n: 0 }; ruim.n++; }
      else if (ruim) { if (ruim.n >= 2) dados.quedas.push({ t: 'calls', i: ruim.i, f: a.ts, m: 'calls' }); ruim = null; }
    });
    dados.quedas.sort((a, b) => a.i - b.i);
    gravar();
    return true;
  }

  // ---------- leitura para o painel ----------
  const intervalos = (tipos, t) => dados.quedas.filter((q) => tipos.includes(q.t)).map((q) => [q.i, q.f === null ? t : q.f]);
  function disponibilidade(tipos, nDias) {
    const t = agora(); const de = Math.max(dados.desde || t, t - nDias * DIA_MS); const total = t - de;
    if (total < 60 * 60 * 1000) return null; // menos de uma hora medida não diz nada
    const fora = tempoCoberto(intervalos(tipos, t), de, t);
    return { pct: 100 * (1 - fora / total), foraSeg: Math.round(fora / 1000), desde: de, completo: de <= t - nDias * DIA_MS + 60000 };
  }
  function resumo(nDias = 90) {
    const t = agora(); const hoje = diaDe(t); const dias = [];
    const app = intervalos(FORA_DO_APP, t); const calls = intervalos(['calls'], t);
    for (let i = nDias - 1; i >= 0; i--) {
      const ini = inicioDoDia(hoje) - i * DIA_MS; const fim = Math.min(ini + DIA_MS, t);
      const medido = Boolean(dados.desde) && fim > dados.desde;
      dias.push({ dia: diaDe(ini + 1), medido, app: medido ? Math.round(tempoCoberto(app, ini, fim) / 1000) : null, calls: medido ? Math.round(tempoCoberto(calls, ini, fim) / 1000) : null });
    }
    const daqui = t - nDias * DIA_MS;
    const lista = dados.quedas.filter((q) => (q.f === null ? t : q.f) >= daqui).sort((a, b) => b.i - a.i).slice(0, 200)
      .map((q) => ({ tipo: q.t, inicio: q.i, fim: q.f, motivo: q.m }));
    const doApp = dados.quedas.filter((q) => FORA_DO_APP.includes(q.t));
    return {
      desde: dados.desde, lista, reinicios: dados.reinicios.filter((r) => r.ts >= daqui).slice(-50).reverse(), dias,
      emAndamento: dados.quedas.filter((q) => q.f === null).map((q) => ({ tipo: q.t, inicio: q.i })),
      ultima: doApp.length ? Math.max(...doApp.map((q) => (q.f === null ? t : q.f))) : null,
      disponibilidade: {
        app: { d7: disponibilidade(FORA_DO_APP, 7), d30: disponibilidade(FORA_DO_APP, 30), d90: disponibilidade(FORA_DO_APP, 90) },
        calls: { d7: disponibilidade(['calls'], 7), d30: disponibilidade(['calls'], 30), d90: disponibilidade(['calls'], 90) },
      },
    };
  }

  return { iniciar, bater, observar, importar, semear, resumo, aberta: (t) => { const q = aberta(t); return q ? { tipo: q.t, inicio: q.i } : null; } };
}

module.exports = { criarQuedas, tempoCoberto, TIPOS };
