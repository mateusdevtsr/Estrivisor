'use strict';
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { ler } = require('./apoio'); const J = require('../app/tela/modulos/jogos'); const P = require('../app/principal/jogos');
const progs = (...l) => new Set(l);
test('lê o que o Windows e a Steam respondem', () => {
  assert.equal(P.lerRunningAppID('\r\nHKEY_CURRENT_USER\\Software\\Valve\\Steam\r\n    RunningAppID    REG_DWORD    0x10a7ac\r\n'), 1091500); assert.equal(P.lerRunningAppID('ERRO'), 0);
  assert.deepEqual(P.lerSteamAbertos('HKEY_CURRENT_USER\\Software\\Valve\\Steam\\Apps\\730\r\n    Running    REG_DWORD    0x1\r\n\r\nHKEY_CURRENT_USER\\Software\\Valve\\Steam\\Apps\\570\r\n    Running    REG_DWORD    0x0\r\n'), [730]);
  assert.deepEqual([...P.lerTasklist('"Steam.exe","12","Console","1","9 K"\r\n"League of Legends.exe","5","Console","1","9 K"\r\nINFO')], ['steam.exe', 'league of legends.exe']);
});
test('escolhe o jogo certo', () => {
  assert.deepEqual(P.escolher({ programas: progs('steam.exe'), steam: [730] }), { steam: 730 }); assert.equal(P.escolher({ programas: progs('steam.exe'), steam: [431960, 3000000000] }), null, 'papel de parede e atalho não são jogo');
  assert.equal(P.escolher({ programas: progs('chrome.exe'), steam: [730] }), null, 'Steam fechada: o número é velho'); assert.equal(P.escolher({ programas: progs('valorant-win64-shipping.exe') }).nome, 'Valorant');
  assert.deepEqual(P.escolher({ programas: progs('steam.exe', 'meu.exe'), steam: [730], meus: [{ exe: 'meu.exe', nome: 'Meu' }] }), { nome: 'Meu' }); assert.equal(P.escolher({ programas: progs('javaw.exe') }), null);
  assert.deepEqual(P.limparMeus([{ exe: '..\\x.exe', nome: 'a' }, { exe: 'A.exe', nome: ' B ' }, null, { exe: 'a.bat', nome: 'c' }]), [{ exe: 'a.exe', nome: 'B' }]); for (const [, c] of Object.values(P.CONHECIDOS)) assert.ok(J.CENAS[c], c);
});
test('jogos da Epic saem dos arquivos dela', (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'epic-')); t.after(() => fs.rmSync(d, { recursive: true })); fs.writeFileSync(path.join(d, 'a.item'), JSON.stringify({ DisplayName: 'Alan Wake 2', LaunchExecutable: 'bin/AlanWake2.exe', bIsApplication: true, AppCategories: ['public', 'games'] })); fs.writeFileSync(path.join(d, 'b.item'), '{'); fs.writeFileSync(path.join(d, 'c.item'), JSON.stringify({ DisplayName: 'Unreal', LaunchExecutable: 'UE.exe', AppCategories: ['engines'] }));
  assert.deepEqual([...P.lerEpic(d)], [['alanwake2.exe', 'Alan Wake 2']]); assert.equal(P.lerEpic('/nao/existe').size, 0);
});
test('o detector junta tudo, guarda por uns segundos e nunca derruba o app', async () => {
  let n = 0; let agora = 1e6; const d = P.criarDetector({ agora: () => agora, pastaEpic: '/x', rodar: async (p, a) => { n++; return p === 'tasklist.exe' ? '"steam.exe","1"\r\n' : a.includes('RunningAppID') ? 'RunningAppID    REG_DWORD    0x2da' : ''; } });
  assert.deepEqual(await d([]), { steam: 730 }); await d([]); assert.equal(n, 2); agora += 13000; await d([]); assert.equal(n, 4); assert.equal(await P.criarDetector({ pastaEpic: '/x', rodar: async () => '' })('lixo'), null);
});
test('a tela só aceita arte da Steam, e o endereço não escapa do CSS', () => {
  const ok = 'https://cdn.cloudflare.steamstatic.com/steam/apps/730/library_hero.jpg'; const j = J.validar({ nome: 'CS2', desde: 5, artes: [ok, 'https://x.com/a.jpg', 'http://a.steamstatic.com/a.jpg', 'https://a.steamstatic.com/a.jpg")', 'https://steamstatic.com.x.com/a.jpg'], cena: 'constructor' });
  assert.deepEqual(j.artes, [ok]); assert.equal(j.cena, ''); assert.equal(J.validar({ nome: '' }), null); assert.equal(J.validar(null), null);
  for (const c of Object.keys(J.CENAS)) assert.doesNotMatch(J.imagens({ artes: [], cena: c })[0], /["'()\s<>]/); assert.deepEqual([J.haQuanto(0), J.haQuanto(1, 2), J.haQuanto(1, 40 * 60000 + 1), J.haQuanto(1, 125 * 60000 + 1)], ['', 'começou agora', 'há 40 min', 'há 2 h 5 min']);
});
test('desligado até a pessoa aceitar, e vai no celular também', () => {
  const a = ler('app/tela/estrivisor-app.js'); assert.match(a, /mostrarJogo \? jogoAtual : null\) : undefined/); assert.match(a, /if \(!mostrarJogo\) return;/); assert.match(ler('celular/montar-www.js'), /'jogos'/); assert.doesNotMatch(ler('app/tela/index.html'), /id="check-mostrar-jogo" checked/);
});
