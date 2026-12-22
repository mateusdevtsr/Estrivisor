'use strict';
// Arrastar pra janela: link não vira arquivo, arrasto de dentro do app é ignorado e arquivo de verdade pede confirmação.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const app = fs.readFileSync(path.join(__dirname, '..', 'app/tela/estrivisor-app.js'), 'utf8');

function extrair(nome) {
  const m = new RegExp(`function ${nome}\\(dt\\) \\{([\\s\\S]*?)\\n\\}`).exec(app);
  assert.ok(m, nome);
  return new Function('dt', m[1]);
}
const arquivo = (name, size, type = '') => ({ name, size, type });
const dt = (files, dados = {}) => ({ files, getData: (t) => dados[t] || '' });

test('arrastar: atalhos de link e itens vazios não contam como arquivo', () => {
  const reais = extrair('arquivosReaisDoArrasto');
  assert.deepStrictEqual(reais(dt([arquivo('YouTube.url', 80)])), []);
  assert.deepStrictEqual(reais(dt([arquivo('Site.URL', 80), arquivo('x.lnk', 10), arquivo('vazio.png', 0, 'image/png')])), []);
  assert.deepStrictEqual(reais(dt([arquivo('foto.png', 500, 'image/png'), arquivo('a.url', 9)])).map((f) => f.name), ['foto.png']);
  assert.deepStrictEqual(reais(null), []);
});

test('arrastar: link solto no chat vira texto (só http/https)', () => {
  const link = extrair('linkDoArrasto');
  assert.strictEqual(link(dt([], { 'text/uri-list': '# comentário\r\nhttps://youtube.com/watch?v=x' })), 'https://youtube.com/watch?v=x');
  assert.strictEqual(link(dt([], { 'text/plain': 'https://estrivisor.com.br' })), 'https://estrivisor.com.br');
  assert.strictEqual(link(dt([], { 'text/uri-list': 'javascript:alert(1)' })), '');
  assert.strictEqual(link(dt([], { 'text/plain': 'file:///C:/x.exe' })), '');
});

test('arrastar: soltar na janela nunca oferece direto, e arrasto de dentro do app é ignorado', () => {
  const corpo = /document\.addEventListener\('drop', \(e\) => \{([\s\S]*?)\n\}\);/.exec(app)[1];
  assert.match(corpo, /if \(arrastoDeDentro\) \{ arrastoDeDentro = false; return; \}/);
  assert.match(corpo, /confirmarEnvioArrastado\(lista\)/);
  assert.doesNotMatch(corpo, /oferecerArquivos\(/);
  assert.match(app, /document\.addEventListener\('dragstart', \(\) => \{ arrastoDeDentro = true; \}, true\)/);
  assert.match(app, /\['Enviar', \(\) => \{ respondeu = true; card\.remover\(\); oferecerArquivos\(lista\); \}\]/);
});

test('arrastar: o aviso "Solte o arquivo" nunca fica preso na tela', () => {
  // sai antes de qualquer parte do app segurar o drop (fase de captura), no fim do arrasto, no Esc, no clique e ao trocar de janela
  for (const ev of ['drop', 'dragend', 'pointerdown']) assert.match(app, new RegExp(`window\\.addEventListener\\('${ev}', limparMarcasDeArrasto, true\\)`), ev);
  assert.match(app, /window\.addEventListener\('blur', limparMarcasDeArrasto\)/);
  assert.match(app, /if \(e\.key === 'Escape'\) limparMarcasDeArrasto\(\)/);
  // vigia: sem "dragover" por meio segundo = o arrasto acabou
  assert.match(app, /if \(Date\.now\(\) - ultimoDragover > 500\) limparMarcasDeArrasto\(\)/);
  assert.match(app, /window\.addEventListener\('dragover', \(e\) => \{ if \(temArquivoNoArrasto\(e\)\) marcarArrastoAtivo\(\); \}, true\)/);
});

test('canais: arrastar pra mudar a ordem (só o dono, só com o mouse) e salvar no servidor', () => {
  assert.match(app, /function ativarArrastoDeCanal\(item, canal, lista\) \{\s*if \(!servidorAtual\.souDono\) return;/);
  assert.match(app, /e\.pointerType !== 'mouse'/);
  assert.match(app, /if \(Math\.abs\(e\.clientY - a\.y\) < 6 && Math\.abs\(e\.clientX - a\.x\) < 6\) return;/); // clique continua abrindo o canal
  assert.match(app, /await api\('PATCH', `\/servidores\/\$\{servidorId\}\/ordem-canais`, \{ ids \}\)/);
  assert.match(app, /servidorAtual\.canais = antes; renderizarListaCanais\(\);/); // recusou: volta como estava
  assert.match(app, /ativarArrastoDeCanal\(item, canal, listaTexto\)/);
  assert.match(app, /ativarArrastoDeCanal\(item, canal, listaVoz\)/);
});

test('canais: soltar o botão fora da janela termina o arrasto (não fica grudado no mouse)', () => {
  assert.match(app, /if \(\(e\.buttons & 1\) === 0\) \{ finalizarArrastoDeCanal\(false\); return; \}/);
});
