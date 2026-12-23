'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const J = require('../app/principal/janela');
const PRINCIPAL = { x: 0, y: 0, width: 1920, height: 1040 }; const SEGUNDO = { x: 1920, y: 0, width: 1280, height: 984 };

test('a janela volta para o mesmo lugar, inclusive no segundo monitor', () => {
  assert.deepStrictEqual(J.ondeAbrir({ x: 2000, y: 50, width: 1000, height: 700, maximizada: true }, [PRINCIPAL, SEGUNDO]), { x: 2000, y: 50, width: 1000, height: 700, maximizada: true });
});
test('monitor desligado, arquivo estragado ou tela pequena: abre num lugar que dá para usar', () => {
  assert.deepStrictEqual(J.ondeAbrir({ x: 2000, y: 50, width: 1000, height: 700 }, [PRINCIPAL]), { width: 1000, height: 700, maximizada: false });
  for (const ruim of [null, 'x', {}, { x: 'a', width: -5, height: 1e9 }, { x: 0, y: 0, width: 10, height: 10 }, { width: NaN, height: Infinity }]) assert.deepStrictEqual(J.ondeAbrir(ruim, [PRINCIPAL]), { width: 1400, height: 750, maximizada: false });
  assert.deepStrictEqual(J.ondeAbrir(null, [{ x: 0, y: 0, width: 1366, height: 728 }]), { width: 1366, height: 728, maximizada: false });
  assert.strictEqual(J.ondeAbrir({ x: 100, y: -500, width: 1000, height: 700 }, [PRINCIPAL]).y, undefined); // título fora da tela
});
test('grava e lê de volta; sem arquivo não dá erro', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'jan-')); assert.strictEqual(J.lerJanela(pasta), null);
  J.gravarJanela(pasta, { x: 1, y: 2, width: 900, height: 600, maximizada: false }); assert.strictEqual(J.lerJanela(pasta).width, 900);
  fs.writeFileSync(path.join(pasta, 'janela.json'), '{quebrado'); assert.strictEqual(J.lerJanela(pasta), null);
});
test('tela travada recarrega, mas não fica piscando para sempre', () => {
  let t = 0; const f = J.criarFreioDeQueda({ agora: () => t });
  assert.deepStrictEqual([f.podeRecarregar(), f.podeRecarregar(), f.podeRecarregar()], [true, true, false]);
  t = 120000; assert.strictEqual(f.podeRecarregar(), true);
});
