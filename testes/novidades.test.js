const test = require('node:test');
const assert = require('node:assert');
const { vaiNoInstalador } = require('./apoio');
const fs = require('fs');
const path = require('path');
const N = require('../app/tela/modulos/novidades');

const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

test('compararVersoes compara número por número', () => {
  assert.ok(N.compararVersoes('3.10.0', '3.9.1') > 0);
  assert.ok(N.compararVersoes('3.9.1', '3.10.0') < 0);
  assert.equal(N.compararVersoes('v3.10.1', '3.10.1'), 0);
  assert.equal(N.compararVersoes('3.10', '3.10.0'), 0);
  assert.ok(N.compararVersoes('abc', '1.0.0') < 0);
});

test('cada versão tem itens completos e a lista vai da mais nova para a mais antiga', () => {
  for (const n of N.NOVIDADES) {
    assert.match(n.versao, /^\d+\.\d+\.\d+$/);
    assert.ok(n.titulo && n.itens.length > 0, n.versao);
    for (const it of n.itens) {
      for (const k of ['i', 't', 'd']) assert.ok(typeof it[k] === 'string' && it[k].length > 0, n.versao + ' ' + k);
      if ('c' in it) assert.ok(typeof it.c === 'string' && it.c.length > 0, n.versao + ' c'); // "onde fica" é opcional
      assert.doesNotMatch(Object.values(it).join(' '), /funciona sozinho/i);
    }
  }
  for (let i = 1; i < N.NOVIDADES.length; i++) assert.ok(N.compararVersoes(N.NOVIDADES[i - 1].versao, N.NOVIDADES[i].versao) > 0);
});

test('a versão do package.json tem novidades escritas no topo da lista', () => {
  const v = JSON.parse(ler('package.json')).version;
  assert.equal(N.NOVIDADES[0].versao, v, 'Acrescente o bloco da versão ' + v + ' em novidades.js');
});

test('novidadesParaMostrar: só o que é depois da última vista, até a atual', () => {
  assert.deepEqual(N.novidadesParaMostrar('3.10.0', '3.10.1').map((n) => n.versao), ['3.10.1']);
  assert.deepEqual(N.novidadesParaMostrar('3.10.1', '3.10.1'), []);
  assert.deepEqual(N.novidadesParaMostrar('3.9.0', '3.10.1').map((n) => n.versao), ['3.10.1', '3.10.0']);
  assert.deepEqual(N.novidadesParaMostrar(null, '3.10.1').map((n) => n.versao), ['3.10.1']); // primeira vez: só a mais recente
  assert.deepEqual(N.novidadesParaMostrar('3.10.0', '3.10.0'), []);
  assert.deepEqual(N.novidadesParaMostrar('1.0.0', '1.0.1'), []); // versão atual sem texto
});

test('novidades.js está no instalador e carregado antes do app', () => {
  assert.ok(vaiNoInstalador('app/tela/modulos/novidades.js'));
  const html = ler('app/tela/index.html');
  assert.ok(html.includes('./modulos/novidades.js'));
  assert.ok(html.indexOf('novidades.js') < html.indexOf('estrivisor-app.js'));
});

test('instalador: toda página e todo script do app vão, e o que só serve pra montar fica de fora', () => {
  const fs = require('fs'); const p = require('path');
  const { RAIZ } = require('./apoio');
  const fora = ['app/tela/ruido/montar.js', 'app/tela/ruido/rnnoise-sync.js', 'app/tela/ruido/ruido-worklet.js'];
  const lista = fs.readdirSync(p.join(RAIZ, 'app'), { recursive: true, withFileTypes: true }).filter((d) => d.isFile())
    .map((d) => p.relative(RAIZ, p.join(d.parentPath, d.name)).split(p.sep).join('/'));
  assert.ok(lista.length > 30);
  for (const f of lista) assert.equal(vaiNoInstalador(f), !fora.includes(f), f);
  assert.ok(!lista.some((f) => /\.env|\.jks|\.pem|firebase-conta|google-services/.test(f)), 'segredo dentro de app/');
  assert.ok(vaiNoInstalador('.env', { podeFaltar: true }));
  // Todo script e estilo citado nas páginas existe.
  for (const pagina of ['app/tela/index.html', 'app/tela/flutuante/flutuante.html', 'app/tela/susto/susto.html']) {
    const html = fs.readFileSync(p.join(RAIZ, pagina), 'utf8');
    for (const m of html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+)"/g)) {
      if (m[1].includes('node_modules')) { assert.ok(p.join(p.dirname(pagina), m[1]).split(p.sep).join('/').startsWith('node_modules/')); continue; }
      assert.ok(fs.existsSync(p.join(RAIZ, p.dirname(pagina), m[1])), `${pagina}: ${m[1]}`);
    }
  }
});
