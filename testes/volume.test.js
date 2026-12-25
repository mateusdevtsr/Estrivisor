'use strict';
// Volume de cada pessoa até 200% (acima de 100% passa pelo reforço do Web Audio, com limitador).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const app = fs.readFileSync(path.join(__dirname, '..', 'app/tela/estrivisor-app.js'), 'utf8');

test('volume: máximo 200, curva igual até 100 e o dobro em 200', () => {
  assert.match(app, /const VOLUME_MAXIMO = 200;/);
  const corpo = /function ganhoDoVolume\(porcento\) \{([\s\S]*?)\n\}/.exec(app)[1];
  const ganhoDoVolume = new Function('VOLUME_MAXIMO', 'porcento', corpo).bind(null, 200);
  assert.strictEqual(ganhoDoVolume(0), 0);
  assert.strictEqual(ganhoDoVolume(50), 0.25);
  assert.strictEqual(ganhoDoVolume(100), 1);
  assert.strictEqual(ganhoDoVolume(150), 1.5);
  assert.strictEqual(ganhoDoVolume(200), 2);
  assert.strictEqual(ganhoDoVolume(999), 2);
  assert.strictEqual(ganhoDoVolume('x'), 0);
});

test('volume: reforço com limitador, desfeito ao sair, ao silenciar e ao trocar a saída', () => {
  assert.match(app, /n = Math\.min\(VOLUME_MAXIMO, Math\.max\(0, n\)\)/);
  assert.match(app, /n >= 0 && n <= VOLUME_MAXIMO/); // volumes salvos até 200
  assert.match(app, /limitadorReforco\.ratio\.value = 20/);
  assert.match(app, /if \(mudo \|\| ganho <= 1 \|\| !temSom\) \{\s*desfazerReforco\(el\)/);
  assert.match(app, /removidos\.forEach\(\(el\) => desfazerReforco\(el\)\)/);
  assert.match(app, /\[\.\.\.reforcos\.keys\(\)\]\.forEach\(\(el\) => desfazerReforco\(el\)\)/);
  assert.match(app, /switchActiveDevice\('audiooutput'[^\n]*trocarSaidaDoReforco\(\)/);
  assert.match(app, /slider\.max = String\(VOLUME_MAXIMO\)/);
});

test('volume: reforço não toca duas vezes quando o LiveKit desmuta ou troca a trilha', () => {
  assert.match(app, /el\.__vigiaReforco = \(\) => \{ if \(reforcos\.has\(el\) && !el\.muted\) el\.muted = true; \}/);
  assert.match(app, /el\.addEventListener\('volumechange', el\.__vigiaReforco\)/);
  assert.match(app, /r\.trilha !== trilha \|\| trilha\.readyState === 'ended'/);
  assert.match(app, /aplicarVolumeNoElemento\(elem, r\.porcento, false\)/); // conferência a cada 2 s
});

test('áudio: a mesma trilha chegando de novo reaproveita o elemento (não toca duas vezes)', () => {
  assert.match(app, /const el = jaTem\[0\] \|\| track\.attach\(\);/);
  assert.match(app, /if \(x !== el\) \{ track\.detach\(x\); conjunto\.delete\(x\); desfazerReforco\(x\); \}/);
});

test('volume: mexer em uma pessoa não apaga o que estava guardado das outras', () => {
  const trecho = app.slice(app.indexOf('const VOLUME_MAXIMO = 200;'), app.indexOf('\n}', app.indexOf('function salvarVolumes()')) + 2);
  const v = (microfone, extra) => ({ microfone, compartilhamento: 100, musica: 100, ...extra });
  const guardado = { estrivisor_volumes: JSON.stringify({ joao: v(150), maria: v(60) }) };
  const localStorage = { getItem: (k) => guardado[k] || null, setItem: (k, x) => { guardado[k] = x; } };
  const presentes = new Map(); const ler = () => JSON.parse(guardado.estrivisor_volumes);
  const abrir = () => new Function('volumesPorIdentidade', 'localStorage', trecho + '; return { lerVolumesSalvos, salvarVolumes };')(presentes, localStorage);
  let a = abrir(); presentes.set('joao', v(140)); a.salvarVolumes(); // só o João apareceu desde que o app abriu
  assert.deepStrictEqual(ler(), { maria: v(60), joao: v(140) }); // antes a Maria sumia
  presentes.set('joao', v(100)); a.salvarVolumes(); assert.deepStrictEqual(ler(), { maria: v(60) }); // voltou ao normal: não precisa guardar
  // No limite, quem sai é quem ficou mais tempo sem mexer (e não o que você acabou de ajustar).
  guardado.estrivisor_volumes = JSON.stringify(Object.fromEntries(Array.from({ length: 200 }, (_, i) => ['p' + i, v(50)]))); presentes.clear();
  a = abrir(); presentes.set('novo', v(180)); a.salvarVolumes(); presentes.clear();
  const depois = abrir().lerVolumesSalvos(); assert.strictEqual(Object.keys(depois).length, 200); assert.ok(depois.novo && !depois.p0 && depois.p1);
});
