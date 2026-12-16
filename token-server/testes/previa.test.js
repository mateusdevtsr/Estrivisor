'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { criarPrevia, urlPermitida, ipPrivado, extrairMeta } = require('../previa');

test('IPs de dentro da rede são recusados', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.68.230', '172.16.0.1', '172.31.255.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '224.0.0.1', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:192.168.1.1', '::ffff:7f00:1']) {
    assert.strictEqual(ipPrivado(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111']) assert.strictEqual(ipPrivado(ip), false, ip);
});

test('só aceita http/https público, portas normais e sem senha', () => {
  assert.ok(urlPermitida('https://exemplo.com/a?b=1'));
  assert.ok(urlPermitida('http://exemplo.com:80/'));
  for (const u of ['ftp://exemplo.com', 'file:///etc/passwd', 'javascript:alert(1)', 'https://user:senha@exemplo.com', 'https://exemplo.com:8080', 'http://localhost/', 'http://roteador/', 'http://127.0.0.1/', 'http://[::1]/', 'http://192.168.0.1/', 'http://2130706433/', 'lixo']) {
    assert.strictEqual(urlPermitida(u), null, u);
  }
});

test('lê título e descrição (og primeiro, depois title) e limpa o texto', () => {
  const m = extrairMeta(`<html><head><title>Título &amp; velho</title>
    <meta property="og:title" content="Título &quot;novo&quot;"/><meta name="description" content="desc normal"><meta property='og:description' content='Descrição &#233; boa‮'>
    <meta property="og:site_name" content="Meu Site"></head></html>`);
  assert.strictEqual(m.titulo, 'Título "novo"');
  assert.strictEqual(m.descricao, 'Descrição é boa');
  assert.strictEqual(m.site, 'Meu Site');
  assert.strictEqual(extrairMeta('<title>Só título</title>').titulo, 'Só título');
  assert.strictEqual(extrairMeta('<p>nada</p>').titulo, '');
});

function servidor(rotas) {
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => rotas(req, res));
    s.listen(0, '127.0.0.1', () => resolve({ s, porta: s.address().port }));
  });
}

test('busca a prévia de uma página, usa cache e recusa o que não é página', async () => {
  let pedidos = 0;
  const { s, porta } = await servidor((req, res) => {
    pedidos++;
    if (req.url === '/img') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end('x'); }
    if (req.url === '/vai') { res.writeHead(302, { Location: '/pag' }); return res.end(); }
    if (req.url === '/grande') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<title>Grande</title>' + 'a'.repeat(2e6)); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<title>Olá</title><meta property="og:description" content="mundo">');
  });
  try {
    const p = criarPrevia({ permitirPrivado: true });
    const base = `http://127.0.0.1:${porta}`;
    const a = await p.obter(base + '/pag');
    assert.strictEqual(a.titulo, 'Olá'); assert.strictEqual(a.descricao, 'mundo'); assert.strictEqual(a.dominio, '127.0.0.1');
    await p.obter(base + '/pag'); assert.strictEqual(pedidos, 1, 'segunda vez vem do cache');
    assert.strictEqual((await p.obter(base + '/vai')).titulo, 'Olá', 'segue redirecionamento');
    assert.strictEqual(await p.obter(base + '/img'), null);
    assert.strictEqual((await p.obter(base + '/grande')).titulo, 'Grande');
  } finally { s.close(); }
});

test('sem permissão especial, endereço local é recusado e nem chega a conectar', async () => {
  let pedidos = 0;
  const { s, porta } = await servidor((req, res) => { pedidos++; res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>segredo</title>'); });
  try {
    const p = criarPrevia(); // padrão: recusa privados
    assert.strictEqual(await p.obter(`http://127.0.0.1:${porta}/`), null);
    // nome público que aponta pra IP local (rebinding): a conferência na conexão pega
    const p2 = criarPrevia({ lookup: (h, o, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]) });
    assert.strictEqual(await p2.obter(`http://publico.exemplo.com/`), null);
    assert.strictEqual(pedidos, 0);
  } finally { s.close(); }
});

test('redirecionamento para dentro da rede é barrado', async () => {
  const { s, porta } = await servidor((req, res) => { res.writeHead(302, { Location: 'http://192.168.0.1/admin' }); res.end(); });
  try {
    const p = criarPrevia({ lookup: (h, o, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]), permitirPrivado: false });
    assert.strictEqual(await p.obter(`http://127.0.0.1:${porta}/`), null);
  } finally { s.close(); }
});
