'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarQuedas, tempoCoberto } = require('../quedas');

const MIN = 60000; const HORA = 60 * MIN; const DIA = 24 * HORA;
const T0 = Date.UTC(2026, 11, 25, 15, 0, 0); // meio-dia em Brasília
const calado = { error() {}, warn() {}, log() {} };
function montar(t, { ligadoSeg = 1e6 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quedas-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const r = { agora: T0, ligadoSeg, arquivo: path.join(dir, 'quedas.json') };
  r.abrir = () => { r.q = criarQuedas({ arquivo: r.arquivo, agora: () => r.agora, log: calado, ligadoDaMaquinaSeg: () => r.ligadoSeg }); return r.q; };
  r.abrir(); return r;
}

test('servidor desligado: descobre quanto tempo e o motivo pela última batida', (t) => {
  // [desligou direito?, a máquina também reiniciou?] -> motivo
  for (const [limpo, maquinaLigouAgora, motivo] of [[true, true, 'reiniciado'], [true, false, 'parado'], [false, true, 'luz'], [false, false, 'travou']]) {
    const r = montar(t); assert.equal(r.q.iniciar(), null, 'primeira vez não é queda');
    r.agora += 5 * MIN; r.q.bater({ limpo });
    r.agora += 10 * MIN; r.ligadoSeg = maquinaLigouAgora ? 40 : 1e6; r.abrir();
    const q = r.q.iniciar(); assert.equal(q.m, motivo); assert.equal(q.f - q.i, 10 * MIN);
    const x = r.q.resumo(90); assert.equal(x.lista.length, 1); assert.deepEqual([x.lista[0].tipo, x.lista[0].motivo, x.lista[0].fim], ['servidor', motivo, r.agora]);
  }
});

test('desligar por pouco tempo é só um reinício', (t) => {
  const r = montar(t); r.q.iniciar(); r.agora += MIN; r.q.bater({ limpo: true }); r.agora += 25000; r.abrir(); assert.equal(r.q.iniciar(), null);
  const x = r.q.resumo(); assert.equal(x.lista.length, 0); assert.deepEqual(x.reinicios, [{ ts: r.agora, seg: 25 }]);
});

test('voltar para um servidor antigo por uns dias não vira uma queda enorme', (t) => {
  const s = montar(t); s.q.iniciar(); s.q.bater({ limpo: true }); s.agora += 3 * DIA; s.abrir(); // três dias com o servidor antigo, que só tira as fotos por minuto
  assert.equal(s.q.iniciar(s.agora - 40000), null); assert.equal(s.q.resumo().lista.length, 0); assert.deepEqual(s.q.resumo().reinicios, [{ ts: s.agora, seg: 40 }]);
  s.q.bater(); s.agora += 10 * MIN; s.abrir(); assert.equal(s.q.iniciar(s.agora - 10 * MIN).m, 'travou', 'com as duas na mesma hora, vale a batida');
  const n = montar(t); assert.equal(n.q.iniciar(n.agora - 20000), null); assert.equal(n.q.resumo().reinicios[0].seg, 20); // primeira vez, sem batida nenhuma
});

test('uma falha solta não conta; duas seguidas abrem a queda na hora da primeira', (t) => {
  const s = montar(t); s.q.iniciar(); const passo = (estado) => { s.q.observar(estado); s.agora += MIN; };
  passo({ calls: false }); passo({ calls: true }); assert.equal(s.q.aberta('calls'), null);
  const inicio = s.agora; passo({ calls: false }); passo({ calls: null }); passo({ calls: false }); // "não sei" não atrapalha a conta
  assert.deepEqual(s.q.aberta('calls'), { tipo: 'calls', inicio }); assert.equal(s.q.resumo().emAndamento.length, 1);
  passo({ calls: true }); assert.equal(s.q.aberta('calls'), null); assert.equal(s.q.resumo().lista[0].fim, s.agora - MIN);
  // Caiu de novo logo depois: é a mesma queda.
  passo({ calls: false }); passo({ calls: false }); assert.equal(s.q.resumo().lista.length, 1); assert.equal(s.q.aberta('calls').inicio, inicio);
});

test('queda vista pela VPS: só entra se o servidor não souber explicar', (t) => {
  const s = montar(t); s.q.iniciar(); const h = (n) => T0 + n * MIN;
  s.agora = h(100); s.q.importar([{ inicio: h(10), fim: h(20) }]); let l = s.q.resumo().lista; assert.deepEqual([l.length, l[0].tipo, l[0].motivo], [1, 'acesso', 'acesso']);
  s.q.importar([{ inicio: h(10), fim: h(20) }]); assert.equal(s.q.resumo().lista.length, 1, 'a mesma não entra duas vezes');
  // Aberta e depois fechada.
  s.q.importar([{ inicio: h(90), fim: null }]); assert.equal(s.q.aberta('acesso').inicio, h(90)); s.agora = h(110); s.q.importar([{ inicio: h(90), fim: h(105) }]); assert.equal(s.q.aberta('acesso'), null); assert.equal(s.q.resumo().lista[0].fim, h(105));
  // O notebook reiniciou nessa hora: já está contado como queda do servidor.
  s.q.bater({ limpo: true }); s.agora = h(130); s.ligadoSeg = 30; s.abrir(); s.q.iniciar(); s.q.importar([{ inicio: h(111), fim: h(131) }]);
  l = s.q.resumo().lista; assert.equal(l.filter((x) => x.tipo === 'acesso').length, 2); assert.equal(l[0].tipo, 'servidor');
  // Um reinício rápido também explica (a VPS chega a ver dois minutos sem resposta)...
  s.agora = h(200); s.q.bater({ limpo: true }); s.agora = h(202); s.abrir(); s.q.iniciar(); s.q.importar([{ inicio: h(200), fim: h(203) }]); assert.equal(s.q.resumo().lista.filter((x) => x.tipo === 'acesso').length, 2);
  // ...mas não esconde uma queda longa que só começou junto com ele.
  s.agora = h(260); s.q.importar([{ inicio: h(200), fim: h(250) }]); assert.equal(s.q.resumo().lista.filter((x) => x.tipo === 'acesso').length, 3);
  // Lixo não derruba nem entra.
  s.q.importar(null); s.q.importar([null, {}, { inicio: 'x', fim: 1 }, { inicio: h(5), fim: h(1) }, { inicio: s.agora + DIA, fim: null }]); assert.equal(s.q.resumo().lista.filter((x) => x.tipo === 'acesso').length, 3);
});

test('disponibilidade: o que se sobrepõe conta uma vez só, e antes da primeira medição não conta', (t) => {
  assert.equal(tempoCoberto([[0, 10], [5, 15], [20, 30], [21, 22]], 0, 100), 25); assert.equal(tempoCoberto([[-50, 10], [90, 200]], 0, 100), 20); assert.equal(tempoCoberto([], 0, 100), 0);
  const s = montar(t); s.q.iniciar(); s.agora = T0 + 30 * MIN; assert.equal(s.q.resumo().disponibilidade.app.d7, null, 'menos de uma hora não diz nada');
  s.agora = T0 + 5 * DIA; s.q.importar([{ inicio: T0 + DIA, fim: T0 + DIA + HORA }, { inicio: T0 + DIA + 30 * MIN, fim: T0 + DIA + 90 * MIN }]);
  const x = s.q.resumo(90); const d7 = x.disponibilidade.app.d7; assert.equal(d7.foraSeg, 90 * 60); assert.equal(d7.completo, false); assert.ok(Math.abs(d7.pct - 100 * (1 - 1.5 / 120)) < 1e-9); assert.equal(x.disponibilidade.calls.d7.pct, 100);
  assert.equal(x.dias.length, 90); assert.equal(x.dias[89].dia, '2026-12-30'); assert.equal(x.dias.filter((d) => d.medido).length, 6); assert.equal(x.dias.find((d) => d.dia === '2026-12-26').app, 90 * 60); assert.equal(x.dias[0].app, null); assert.equal(x.dias.find((d) => d.dia === '2026-12-27').app, 0);
});

test('a queda que atravessa a meia-noite de Brasília conta em cada dia', (t) => {
  const s = montar(t); s.q.iniciar(); s.agora = T0 + 2 * DIA; const meiaNoite = Date.UTC(2026, 11, 26, 3); s.q.importar([{ inicio: meiaNoite - 20 * MIN, fim: meiaNoite + 40 * MIN }]);
  const d = Object.fromEntries(s.q.resumo().dias.map((x) => [x.dia, x.app])); assert.equal(d['2026-12-25'], 1200); assert.equal(d['2026-12-26'], 2400);
});

test('guarda no disco, volta pela cópia se o arquivo estragar, e fecha o que ficou aberto', (t) => {
  const s = montar(t); s.q.iniciar(); s.q.observar({ calls: false }); s.agora += MIN; s.q.observar({ calls: false }); s.q.bater();
  const inicio = s.q.aberta('calls').inicio; s.agora += 20 * MIN; s.abrir(); assert.equal(s.q.aberta('calls').inicio, inicio); s.q.iniciar(); assert.equal(s.q.aberta('calls'), null, 'desligado não dá para medir');
  fs.writeFileSync(s.arquivo, '{"versao":1,"quedas":[{'); s.abrir(); assert.ok(s.q.resumo().lista.some((x) => x.tipo === 'calls'));
  fs.writeFileSync(s.arquivo, JSON.stringify({ versao: 1, desde: 'x', quedas: [{ t: 'outra', i: 1, f: 2 }, { t: 'calls', i: 5, f: 3 }, { t: 'calls', i: T0, f: T0 + MIN, m: 9 }, null], reinicios: 'x' })); s.abrir(); assert.equal(s.q.resumo().lista.length, 1); assert.equal(s.q.resumo().desde, null);
});

test('primeira vez: aproveita as medições das últimas 24 horas', (t) => {
  const s = montar(t); const l = []; for (let k = 0; k < 200; k++) { if (k >= 50 && k < 60) continue; if (k === 100) continue; l.push({ ts: T0 - (200 - k) * MIN, livekitOk: !(k >= 150 && k < 155) && k !== 180 }); }
  assert.equal(s.q.semear(l), true); const x = s.q.resumo(); assert.deepEqual(x.lista.map((q) => [q.tipo, (q.fim - q.inicio) / MIN]), [['calls', 5], ['servidor', 11]]); assert.equal(x.reinicios.length, 1); assert.equal(x.desde, l[0].ts);
  assert.equal(s.q.semear(l), false, 'só na primeira vez');
});
