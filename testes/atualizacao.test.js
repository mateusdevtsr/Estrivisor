'use strict';
// Aviso "não foi possível atualizar": só quando existia versão nova e ela falhou, e uma vez só.
const test = require('node:test'); const assert = require('node:assert'); const { EventEmitter } = require('events'); const { ler } = require('./apoio');
test('ficar sem internet nas conferências de 4 em 4 horas não mostra aviso de falha', () => {
  const main = ler('app/principal/main.js'); const inicio = main.indexOf('let atualizacaoEncontrada = false;'); const fim = main.indexOf('    // checkForUpdates (sem "AndNotify")');
  assert.ok(inicio > 0 && fim > inicio);
  const u = new EventEmitter(); let avisos = 0; const mudo = { log() {}, error() {} };
  new Function('autoUpdater', 'dialog', 'console', 'LINK_RELEASES', 'janelaPrincipal', 'estadoFlutuante', 'setInterval', main.slice(inicio, fim))(u, { showMessageBox: async () => { avisos++; return { response: 1 }; } }, mudo, 'x', null, {}, () => {});
  const conferir = (...eventos) => { u.emit('checking-for-update'); eventos.forEach((e) => u.emit(e, e === 'error' ? new Error('rede') : { version: '9.9.9' })); };
  conferir('error'); assert.strictEqual(avisos, 0);                       // abriu sem internet
  conferir('update-available', 'error'); assert.strictEqual(avisos, 1);   // achou a versão e o download falhou: avisa
  conferir('error'); conferir('error'); assert.strictEqual(avisos, 1);    // depois só faltou internet (antes avisava toda vez)
  conferir('update-available', 'error'); assert.strictEqual(avisos, 1);   // e não fica repetindo de 4 em 4 horas
});
test('login cancelado enquanto o servidor respondia não entra na conta', () => {
  const main = ler('app/principal/main.js'); const p = main.indexOf("chamarServidor('/auth/discord'"); const depois = main.slice(p, p + 900);
  assert.ok(depois.indexOf('if (terminado)') > 0 && depois.indexOf('if (terminado)') < depois.indexOf('sessao.chave = r.dados.sessao'));
});
