'use strict';
// Perfil de outra pessoa: a foto não pode sumir só porque ela está num servidor em comum.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const fonte = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('perfil: nome do servidor, foto do cadastro de pessoas (ou de quem está online)', () => {
  const corpo = /function nomeEAvatar\(id\) \{([\s\S]*?)\n\}/.exec(fonte)[1];
  assert.doesNotMatch(corpo, /avatar: ''/);
  assert.match(corpo, /const avatar = avatarConhecido\(id\);/);
  assert.match(fonte, /const dir = amigos\.existe\(id\) \? amigos\.pessoa\(id\) : null;\s*if \(dir && dir\.avatar\) return dir\.avatar;/);
  assert.match(fonte, /for \(const mapa of presenca\.values\(\)\) \{ const p = mapa\.get\(id\); if \(p && p\.avatar\) return p\.avatar; \}/);
});
