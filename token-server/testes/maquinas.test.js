'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarMaquinas, lerColeta } = require('../maquinas');

const MIN = 60000; const DIA = 24 * 60 * MIN; const T0 = Date.UTC(2026, 11, 20, 15);
const calado = { error() {}, warn() {}, log() {} };
const texto = (o) => Object.entries(o).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => `${k}=${x}`) : [`${k}=${v}`])).join('\n') + '\n';
function montar(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maquinas-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pasta = path.join(dir, 'monitor'); fs.mkdirSync(pasta); const s = { agora: T0, arquivo: path.join(dir, 'maquinas.json'), n: 0 };
  s.abrir = () => { s.m = criarMaquinas({ arquivo: s.arquivo, pasta, agora: () => s.agora, log: calado, limiteTrafegoGB: 4000 }); }; s.abrir();
  s.medir = (nome, o = {}) => { const f = path.join(pasta, nome + '.txt'); fs.writeFileSync(f, typeof o === 'string' ? o : texto({ quando: Math.floor(s.agora / 1000), ligado: 5000, cpu: '0 0 0 0 0 0 0 0', mem: '1000000 600000', disco: '100000000 40000000', ...o })); s.n++; fs.utimesSync(f, 1e9 + s.n, 1e9 + s.n); s.m.ler(); return s.m.resumo()[nome]; };
  return s;
}

test('lê só o que está no formato certo', () => {
  const c = lerColeta(texto({ quando: 1798200000, ligado: '123.45', cpu: '1 2 3 4 5 6 7 8 9', nucleos: 2, mem: '100 900', disco: 'x y', kernel: '6.8.0-163-generic', reinicio: 1, atualizacoes: '13 2', bateria: '250 0', container: ['a|running|Up 2 hours (healthy)', 'b|<b>|x', 'c|exited|<script>'], queda: ['1798100000 1798100300', '1798100000 abc'], erro: 'ssh: sem resposta', '__proto__': 'x' }));
  assert.equal(c.quando, 1798200000000); assert.equal(c.cpu.length, 8); assert.deepEqual(c.mem, { totalKB: 100, livreKB: 100 }); assert.equal(c.disco, undefined); assert.deepEqual(c.bateria, { pct: 100, naTomada: false }); assert.deepEqual(c.containers, [{ nome: 'a', estado: 'running', detalhe: 'Up 2 hours (healthy)' }]); assert.equal(c.quedas.length, 1); assert.deepEqual(c.atualizacoes, { total: 13, seguranca: 2 });
  for (const lixo of ['', null, 'abc', 'quando=\n', 'quando=-5', 'mem=1 1']) assert.equal(lerColeta(lixo), null);
  assert.ok(lerColeta('quando=1798200000\n' + 'container=a|b|c\n'.repeat(5000)).containers.length <= 20);
});

test('processador: a diferença entre duas medições; reiniciar a máquina recomeça a conta', (t) => {
  const s = montar(t); assert.deepEqual(s.m.resumo().notebook, { instalado: false });
  assert.equal(s.medir('notebook', { cpu: '1000 0 500 8000 100 0 0 0' }).cpuPct, null, 'com uma só medição não dá para saber');
  s.agora += 2 * MIN; let r = s.medir('notebook', { ligado: 5120, cpu: '1100 0 550 8700 150 0 0 100' }); assert.equal(r.cpuPct, 25); // 250 ocupados (com o tempo roubado pelo provedor) de 1000
  assert.equal(r.memoria.pct, 40); assert.equal(r.disco.pct, 60); assert.ok(Math.abs(r.disco.livreGB - 40.96) < 0.01);
  s.agora += 2 * MIN; r = s.medir('notebook', { ligado: 60, cpu: '10 0 5 80 1 0 0 0' }); assert.equal(r.cpuPct, null); s.agora += 2 * MIN; assert.equal(s.medir('notebook', { ligado: 180, cpu: '20 0 5 170 1 0 0 0' }).cpuPct, 10);
});

test('tráfego do mês: soma o que passou, aguenta reinício e recomeça no mês novo', (t) => {
  const s = montar(t); const G = 1e9; const rede = (e, x, lig) => s.medir('vps', { rede: `${e * G} ${x * G}`, ligado: lig });
  // A VPS ligou no mês passado: o que está no contador não é todo deste mês, então começa do zero.
  let r = rede(500, 900, 40 * 86400); assert.equal(r.trafego.totalGB, 0); assert.equal(r.trafego.projecaoGB, null);
  s.agora += 2 * DIA; r = rede(510, 930, 42 * 86400); assert.equal(Math.round(r.trafego.entrouGB), 10); assert.equal(Math.round(r.trafego.saiuGB), 30); assert.equal(r.trafego.pct, 1);
  assert.ok(r.trafego.projecaoGB > 150 && r.trafego.projecaoGB < 250, String(r.trafego.projecaoGB)); // 20 GB por dia, faltando uns 9 dias
  s.agora += DIA; r = rede(2, 3, 3600); assert.equal(Math.round(r.trafego.totalGB), 45, 'o contador zerou no reinício');
  s.agora = Date.UTC(2027, 0, 1, 4); r = rede(4, 6, 90000); assert.equal(Math.round(r.trafego.totalGB), 5); assert.equal(r.trafego.desde, Date.UTC(2027, 0, 1, 3)); // meia-noite de Brasília
  // Ligou neste mês: o contador inteiro vale.
  const s2 = montar(t); assert.equal(Math.round(s2.medir('vps', { rede: `${7 * G} ${3 * G}`, ligado: 3 * 86400 }).trafego.totalGB), 10); assert.equal(s2.m.resumo().notebook.trafego, undefined);
});

test('avisa quando a medição ficou velha, ignora medição do futuro e repetida', (t) => {
  const s = montar(t); assert.equal(s.medir('vps').velho, false); s.agora += 9 * MIN; assert.equal(s.m.resumo().vps.velho, false); s.agora += 2 * MIN; assert.equal(s.m.resumo().vps.velho, true);
  const em = s.m.resumo().vps.em; assert.equal(s.medir('vps', { quando: Math.floor((s.agora + 3600e3) / 1000) }).em, em); assert.equal(s.medir('vps', { quando: Math.floor((em - 60e3) / 1000) }).em, em); assert.equal(s.medir('vps', 'lixo'.repeat(50000)).em, em);
});

test('quedas vistas pela VPS: sem notícia dela, a que estava aberta para de contar', (t) => {
  const s = montar(t); const seg = Math.floor(T0 / 1000); s.medir('vps', { queda: [`${seg - 9000} ${seg - 8000}`, `${seg - 300} -`] });
  assert.deepEqual(s.m.quedasDeFora().map((q) => q.fim), [(seg - 8000) * 1000, null]); s.agora += 11 * MIN; assert.deepEqual(s.m.quedasDeFora().map((q) => q.fim), [(seg - 8000) * 1000, seg * 1000]);
});

test('histórico: 24 horas de perto e um mês por hora, guardados no disco', (t) => {
  const s = montar(t); for (let k = 0; k < 800; k++) { s.agora += 2 * MIN; s.medir('notebook', { ligado: 5000 + k * 120, cpu: `${k * 50} 0 0 ${k * 50} 0 0 0 0` }); }
  let r = s.m.resumo().notebook; assert.ok(r.finas.length >= 715 && r.finas.length <= 721, String(r.finas.length)); assert.equal(r.finas[5][1], 50); assert.equal(r.finas[5][2], 40); assert.ok(r.horas.length >= 26 && r.horas.length <= 28); assert.equal(r.horas[10][1], 50);
  assert.deepEqual(s.m.mediaRecente('notebook', 10), { cpu: 50, mem: 40 }); assert.deepEqual(s.m.mediaRecente('vps', 10), { cpu: null, mem: null });
  s.m.gravarAgora(); const n = r.finas.length; s.abrir(); r = s.m.resumo().notebook; assert.equal(r.finas.length, n); assert.equal(r.cpuPct, 50);
  fs.writeFileSync(s.arquivo, '{"maquinas":{"notebook":{"finas":[["x",1,2],[1,2],null],"horas":7,"trafego":{"mes":"x"}}}}'); s.abrir(); assert.deepEqual(s.m.resumo().notebook, { instalado: false });
});
