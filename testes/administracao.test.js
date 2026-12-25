'use strict';
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const path = require('path');
const A = require('../app/tela/modulos/administracao'); const ler = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
test('abas: nada sumiu, sem repetir, e o moderador só vê o que é dele', () => {
  const ids = A.GRUPOS.flatMap((g) => g.abas.map((a) => a.id));
  assert.deepStrictEqual([...ids].sort(), ['aovivo', 'avisos', 'chaves', 'denuncias', 'espaco', 'historico', 'pedidos', 'pessoas', 'pioneiros', 'resumo', 'servidores', 'sistema']);
  const js = ler('app/tela/estrivisor-app.js'); for (const id of ids.filter((x) => x !== 'historico')) assert.ok(js.includes(`minha === '${id}'`), id);
  assert.deepStrictEqual(A.gruposPara('moderador').flatMap((g) => g.abas.map((a) => a.id)), ['resumo', 'pessoas', 'pedidos', 'denuncias', 'historico']);
  assert.strictEqual(A.abaPermitida('sistema', 'moderador'), 'resumo'); assert.strictEqual(A.abaPermitida('sistema', 'admin'), 'sistema'); assert.strictEqual(A.abaPermitida('x', 'admin'), 'resumo');
});
test('funcionamento: avisa voz fora, disco cheio e cópia velha', () => {
  const t = 1e12; const D = 86400000; const f = (x) => A.funcionamento(x, t); const tom = (x) => f(x)[0].tom;
  assert.strictEqual(tom({ voz: { ok: true, latencia: 38, ts: t } }), 'bom'); assert.strictEqual(tom({ voz: { ok: false, ts: t } }), 'ruim'); assert.strictEqual(tom({ voz: { ok: true, latencia: 38, ts: t - D } }), 'atencao');
  assert.strictEqual(tom({ disco: { livreGB: 41, totalGB: 200 } }), 'bom'); assert.strictEqual(tom({ disco: { livreGB: 1, totalGB: 200 } }), 'ruim');
  assert.strictEqual(tom({ backup: { configurado: true, ts: t - 3 * D, vps: 'ok' } }), 'bom'); assert.strictEqual(tom({ backup: { configurado: true, ts: t - 9 * D, vps: 'ok' } }), 'atencao'); assert.strictEqual(tom({ backup: { configurado: true, ts: t - D, vps: 'erro' } }), 'atencao'); assert.strictEqual(tom({ backup: { configurado: true, ts: null } }), 'ruim');
  assert.strictEqual(tom({ backup: { configurado: true, ts: t, local: 'erro', vps: 'erro' } }), 'ruim'); assert.match(f({ backup: { configurado: true, ts: t, local: 'ok', vps: 'ok', imagens: 'erro' } })[0].texto, /imagens/);
  assert.deepStrictEqual(f(null), []); assert.deepStrictEqual(f({ backup: { configurado: false }, disco: { livreGB: 'x' }, voz: null }), []);
  assert.strictEqual(A.haQuanto(3600000), 'há 1 hora'); assert.strictEqual(A.haQuanto(9 * D), 'há 9 dias'); assert.strictEqual(A.haQuanto(-5), 'há menos de 1 minuto');
});
test('o módulo vai para o app e para o celular', () => { assert.ok(ler('app/tela/index.html').includes('modulos/administracao.js')); assert.ok(ler('celular/montar-www.js').includes("'administracao'")); });
test('camadas: menu e avisos aparecem por cima das configurações', () => {
  const css = ler('app/tela/index.html'); const z = (re) => Number(css.match(re)[1]);
  const config = z(/\.tela-config \{[^}]*z-index: (\d+)/);
  assert.ok(z(/\.menu-contexto \{[^}]*z-index: (\d+)/) > config); assert.ok(z(/#container-notificacoes \{[^}]*z-index: (\d+)/) > config);
});
test('arquivo de dados estragado aparece primeiro no Funcionamento', () => {
  const t = 1e12; const r = A.funcionamento({ ligadoEm: t, estragados: [{ arquivo: 'conversas.json', vazio: true, ts: t - 3600000 }, { arquivo: 'amigos.json', vazio: false, ts: t }, null, { arquivo: 5 }] }, t);
  assert.deepStrictEqual(r.map((x) => x.tom), ['ruim', 'atencao', 'bom']); assert.match(r[0].texto, /conversas\.json, há 1 hora\..*backup/); assert.match(r[1].texto, /amigos\.json.*cópia/);
});
test('a atualização de 30 em 30 s não apaga o que está sendo arrumado, e erro ao apagar servidor não fecha a janela', () => {
  const js = ler('app/tela/estrivisor-app.js'); const parte = js.slice(js.indexOf('async function carregarAcesso('), js.indexOf('function irParaAbaAdmin('));
  const parados = /\[([^\]]*)\]\.includes\(abaAdmin\)/.exec(parte)[1]; for (const aba of ['aovivo', 'avisos', 'espaco', 'sistema', 'pioneiros']) assert.ok(parados.includes(`'${aba}'`), aba);
  assert.match(parte, /textarea'\)\]\.some\(\(c\) => c\.value\.trim\(\) !== ''\)/);
  assert.match(js, /mostrarNotificacao\('Não foi possível concluir: ' \+ err\.message\); return false; \}/); assert.match(js, /return agirAdmin\('DELETE', '\/admin\/servidores\/'/);
});
