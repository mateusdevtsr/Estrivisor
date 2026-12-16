'use strict';
// Proteção contra "esqueci de ligar a rota": o app chama estes caminhos; se algum sumir do servidor, o teste avisa.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const fonte = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('rotas que o app usa estão no servidor', () => {
  for (const r of [
    "app.post('/previa'", "app.get('/perfil/:id'", "app.get('/servidores/:id/conquistas'", "app.get('/perfil/:id/resumo'",
    "app.post('/servidores/:id/canais/:canalId/mensagens/:seq/reacao'", "app.post('/dm/:outro/mensagens/:seq/reacao'",
    "app.post('/servidores/:id/presenca'", "app.get('/servidores/:id/sons'", "app.post('/servidores/:id/sons'", "app.get('/servidores/:id/sons/:som'", "app.delete('/servidores/:id/sons/:som'",
    "app.post('/servidores/:id/canais/:canalId/imagens'", "app.get('/servidores/:id/canais/:canalId/mensagens/:seq/imagem'", "app.post('/dm/:outro/imagens'", "app.get('/servidores/:id/banidos'", "app.post('/conta/cargo/:id/visto'", "app.post('/rooms/:sala/tirar-da-chamada'", "app.get('/conta/avisos'", "app.post('/conta/advertencias/:id/lida'", "app.post('/admin/sessoes/encerrar'", "app.get('/admin/pessoas/:id'",
    "app.post('/admin/pessoas/:id/notas'", "app.post('/admin/advertir'", "app.post('/admin/aviso'", "app.get('/admin/chamadas'", "app.post('/admin/chamadas/remover'",
    "app.get('/admin/servidores/:id'", "app.post('/admin/servidores/:id/expulsar'", "app.post('/admin/servidores/:id/transferir'", "app.get('/admin/espaco'",
    "app.post('/admin/espaco/compactar'", "app.get('/admin/sistema'", "app.post('/admin/sistema/config'", "app.post('/admin/sistema/recurso'", "app.post('/admin/moderadores'", "app.delete('/admin/moderadores/:alvo'", "app.delete('/servidores/:id/banidos/:alvo'", "app.get('/dm/:outro/mensagens/:seq/imagem'",
  ]) assert.ok(fonte.includes(r), 'falta ' + r);
});
