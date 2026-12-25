'use strict';
const test = require('node:test'); const assert = require('node:assert');
const { criarJogos } = require('../jogos'); const { limparTexto } = require('../servidores');
function montar(respostas = {}) {
  const s = { agora: 1e12, pedidos: [] };
  s.j = criarJogos({ limparTexto, agora: () => s.agora, log: { error() {} }, buscar: async (u) => { s.pedidos.push(u); const id = /appids=(\d+)/.exec(u)[1]; const r = respostas[id]; if (r instanceof Error) throw r; return new Response(JSON.stringify({ [id]: r ? { success: true, data: r } : { success: false } })); } });
  s.esperar = () => new Promise((ok) => setTimeout(ok, 10)); return s;
}
const CP = { type: 'game', name: 'Cyberpunk 2077', header_image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1091500/abc/header.jpg?t=1734434803' };
test('jogo da Steam: o nome e a arte vêm da loja, e só aparece depois de conferido', async () => {
  const s = montar({ 1091500: CP }); s.j.avisar('a', { steam: 1091500, nome: 'nome falso' }); assert.equal(s.j.de('a'), undefined); await s.esperar();
  const x = s.j.de('a'); assert.equal(x.nome, 'Cyberpunk 2077'); assert.equal(x.artes.length, 2); assert.match(x.artes[1], /header\.jpg/); assert.equal(x.desde, 1e12);
  s.agora += 40000; s.j.avisar('a', { steam: 1091500 }); s.j.avisar('b', { steam: 1091500 }); assert.equal(s.j.de('a').desde, 1e12, 'o tempo continua'); assert.equal(s.pedidos.length, 1, 'pergunta uma vez só');
});
test('programa, jogo só para adultos, número que não existe e arte de outro site não passam', async () => {
  const s = montar({ 1: { ...CP, type: 'software' }, 2: { ...CP, content_descriptors: { ids: [3] } }, 4: { ...CP, header_image: 'https://mal.com/x.jpg")' }, 5: new Error('sem rede') });
  for (const id of [1, 2, 3, 5]) s.j.avisar('u' + id, { steam: id }); s.j.avisar('u4', { steam: 4 }); await s.esperar();
  for (const id of [1, 2, 3, 5]) assert.equal(s.j.de('u' + id), undefined, String(id)); assert.equal(s.j.de('u4').artes.length, 1);
});
test('para quando fecha, some sem aviso, e o celular não apaga o do PC', () => {
  const s = montar(); s.j.avisar('a', { nome: '  Valo\u202Erant ', cena: 'neon' }); assert.equal(s.j.de('a').cena, 'neon'); s.j.avisar('a', undefined); assert.ok(s.j.de('a')); s.j.avisar('a', null); assert.equal(s.j.de('a'), undefined);
  s.j.avisar('a', { nome: 'x'.repeat(90), cena: 'url(x)' }); assert.equal(s.j.de('a').nome.length, 40); assert.equal(s.j.de('a').cena, undefined); s.agora += 61000; assert.equal(s.j.de('a'), undefined);
  for (const lixo of [5, 'x', {}, { steam: -1 }, { steam: '7' }, { nome: 5 }, []]) { assert.doesNotThrow(() => s.j.avisar('b', lixo)); assert.equal(s.j.de('b'), undefined); }
});
test('ninguém faz o servidor martelar a loja', async () => { const s = montar(); for (let i = 1; i < 200; i++) s.j.avisar('a', { steam: i }); await s.esperar(); assert.equal(s.pedidos.length, 20); });
