'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarAvisos, duracao, semanaDe } = require('../avisos');

const MIN = 60000; const DIA = 24 * 60 * MIN; const T0 = Date.UTC(2026, 11, 25, 15); // sexta, meio-dia em Brasília
const SEGREDO = 'segredo_'.repeat(8); const WEBHOOK = `https://discord.com/api/webhooks/123456789012345678/${SEGREDO}`;
function montar(t, { endereco = WEBHOOK, mencionar = '987654321098765432' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avisos-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const s = { agora: T0, msgs: [], log: [], resposta: () => new Response(null, { status: 204 }), arquivo: path.join(dir, 'avisos.json') };
  const anota = (...a) => s.log.push(a.join(' '));
  s.abrir = () => { s.a = criarAvisos({ arquivo: s.arquivo, endereco, mencionar, agora: () => s.agora, log: { error: anota, warn: anota, log: anota }, buscar: async (u, o) => { const r = await s.resposta(u); if (r.ok) s.msgs.push({ u, ...JSON.parse(o.body) }); return r; } }); }; s.abrir();
  s.passar = async (problemas, minutos = 1) => { for (let i = 0; i < minutos; i++) { await s.a.passar(problemas); s.agora += MIN; } };
  return s;
}
const problema = (extra = {}) => ({ id: 'calls', nivel: 'critico', titulo: 'As calls estão fora do ar', detalhe: 'Não responde.', fazer: 'Olhe a VPS.', esperaMin: 3, desde: null, voltou: 'As calls voltaram', ...extra });

test('sem webhook (ou com endereço estranho) nada é mandado, e o endereço não vai para o log', async (t) => {
  for (const endereco of ['', undefined, 'https://exemplo.com/api/webhooks/123456/' + SEGREDO, 'https://discord.com.exemplo.com/api/webhooks/123456789/' + SEGREDO, `${WEBHOOK}/../x`, `http${WEBHOOK.slice(5)}`]) {
    const s = montar(t, { endereco: endereco || '' }); assert.equal(s.a.ligado, false); await s.passar([problema({ esperaMin: 0 })], 3); assert.equal(s.msgs.length, 0); assert.ok(await s.a.testar()); assert.ok(!s.log.join().includes('segredo'));
  }
});

test('problema que já existia quando os avisos foram ligados também é avisado', async (t) => {
  const s = montar(t, { endereco: '' }); await s.passar([problema()], 10); const arquivo = s.arquivo; assert.equal(s.a.situacao().abertos, 0);
  const l = montar(t); l.arquivo = arquivo; l.agora = s.agora; l.abrir(); await l.passar([problema()], 5); assert.equal(l.msgs.length, 1);
});

test('avisa uma vez depois da espera, e avisa quando volta', async (t) => {
  const s = montar(t); await s.passar([problema()], 3); assert.equal(s.msgs.length, 0); await s.passar([problema()], 20); assert.equal(s.msgs.length, 1);
  const m = s.msgs[0]; assert.equal(m.u, WEBHOOK); assert.match(m.embeds[0].title, /^🔴 As calls estão fora do ar$/); assert.match(m.embeds[0].description, /Não responde\.\n\n\*\*O que fazer:\*\* Olhe a VPS\./); assert.equal(m.content, '<@987654321098765432>'); assert.deepEqual(m.allowed_mentions, { users: ['987654321098765432'] });
  assert.equal(s.a.situacao().abertos, 1); await s.passar([]); assert.equal(s.msgs.length, 2); assert.match(s.msgs[1].embeds[0].title, /^🟢 As calls voltaram$/); assert.match(s.msgs[1].embeds[0].description, /^Durou 23 min: das 12:00 às 12:23\.$/); assert.equal(s.msgs[1].content, undefined); assert.deepEqual(s.msgs[1].allowed_mentions, { parse: [] }); assert.equal(s.a.situacao().abertos, 0);
});

test('problema que passa sozinho antes da espera não incomoda; o que vai e volta espera mais', async (t) => {
  const s = montar(t); await s.passar([problema()], 2); await s.passar([], 2); assert.equal(s.msgs.length, 0);
  await s.passar([problema()], 5); await s.passar([]); assert.equal(s.msgs.length, 2); await s.passar([problema()], 6); assert.equal(s.msgs.length, 2, 'de novo em seguida: espera três vezes mais'); await s.passar([problema()], 5); assert.equal(s.msgs.length, 3);
});

test('piorou: avisa de novo. Continua por um dia: lembra uma vez por dia', async (t) => {
  const s = montar(t); const disco = (nivel, titulo) => problema({ id: 'disco-vps', nivel, titulo, esperaMin: 0 });
  await s.passar([disco('atencao', 'O disco está enchendo')], 5); assert.equal(s.msgs.length, 1); assert.equal(s.msgs[0].content, undefined, 'atenção não marca ninguém');
  await s.passar([disco('critico', 'O disco está quase cheio')], 5); assert.equal(s.msgs.length, 2); assert.match(s.msgs[1].embeds[0].title, /quase cheio/);
  s.agora += DIA; await s.passar([disco('critico', 'O disco está quase cheio')], 5); assert.equal(s.msgs.length, 3); assert.match(s.msgs[2].embeds[0].title, /^🔴 Continua: /); assert.match(s.msgs[2].embeds[0].description, /^Já são 1 dia\./);
});

test('sem resposta do Discord: fica na fila e sai depois; velho demais é descartado', async (t) => {
  const s = montar(t); s.resposta = () => { throw new Error('getaddrinfo ' + WEBHOOK); }; await s.passar([problema()], 10); assert.equal(s.a.situacao().naFila, 1); assert.equal(s.a.situacao().ultimo.ok, false);
  assert.ok(!s.log.join().includes('segredo') && !JSON.stringify(s.a.situacao()).includes('segredo') && !fs.readFileSync(s.arquivo, 'utf8').includes('segredo'), 'o endereço não aparece em lugar nenhum');
  s.abrir(); s.resposta = () => new Response(null, { status: 204 }); await s.passar([problema()]); assert.equal(s.msgs.length, 1, 'a fila sobrevive ao reinício do servidor'); await s.passar([problema()], 5); assert.equal(s.msgs.length, 1);
  s.resposta = () => new Response('', { status: 500 }); await s.a.avulso('info', 'Antigo', 'x'); s.agora += DIA + MIN; s.resposta = () => new Response(null, { status: 204 }); await s.a.avulso('info', 'Novo', 'y'); assert.deepEqual(s.msgs.map((m) => m.embeds[0].title).filter((x) => /Antigo|Novo/.test(x)), ['🔵 Novo']);
  for (let i = 0; i < 40; i++) { s.resposta = () => new Response('', { status: 429 }); await s.a.avulso('info', 'n' + i, ''); } assert.equal(s.a.situacao().naFila, 20);
});

test('teste: explica quando o webhook foi apagado', async (t) => {
  const s = montar(t); assert.equal(await s.a.testar(), null); assert.match(s.msgs[0].embeds[0].title, /Teste dos avisos/); s.resposta = () => new Response('', { status: 404 }); assert.match(await s.a.testar(), /foi apagado/);
});

test('resumo da semana: segunda depois das 9h, uma vez, e não na semana em que foi ligado', async (t) => {
  const s = montar(t); let vezes = 0; const texto = () => { vezes++; return 'x'.repeat(5000); }; assert.equal(semanaDe(T0), '2026-12-21');
  assert.equal(await s.a.resumoDaSemana(texto), false); s.agora = Date.UTC(2026, 11, 28, 11, 59); assert.equal(await s.a.resumoDaSemana(texto), false, 'segunda, 8h59'); s.agora += MIN; assert.equal(await s.a.resumoDaSemana(texto), true); assert.equal(await s.a.resumoDaSemana(texto), false); s.abrir(); assert.equal(await s.a.resumoDaSemana(texto), false);
  assert.equal(vezes, 1); assert.equal(s.msgs.length, 1); assert.equal(s.msgs[0].embeds[0].description.length, 1800);
  s.agora += 9 * DIA; assert.equal(await s.a.resumoDaSemana(texto), true, 'desligado na segunda: manda assim que ligar');
});

test('duração em palavras', () => { assert.deepEqual([5000, 89000, 59 * MIN, 60 * MIN, 135 * MIN, DIA, 2 * DIA + 180 * MIN].map(duracao), ['1 min', '1 min', '59 min', '1 h', '2 h 15 min', '1 dia', '2 dias 3 h']); });
