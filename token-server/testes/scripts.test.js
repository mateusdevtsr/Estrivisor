'use strict';
// monitor.sh (notebook) e vigia.sh (VPS), rodando de verdade num mundo de mentira: ssh, docker, curl e o relógio são
// trocados por programinhas que obedecem aos arquivos de uma pasta temporária.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { lerColeta } = require('../maquinas');

const INFRA = path.join(__dirname, '..', '..', 'infra');
const MONITOR = path.join(INFRA, 'notebook', 'monitor.sh');
const VIGIA = path.join(INFRA, 'vps', 'vigia.sh');
// Só roda onde o script vai rodar (Linux, com bash e flock). Dentro da imagem do Docker a pasta infra nem existe.
const semCondicao = process.platform !== 'linux' ? 'só no Linux' : !fs.existsSync(MONITOR) ? 'sem a pasta infra' : spawnSync('bash', ['-c', 'command -v flock && command -v awk && [ -r /proc/stat ]']).status !== 0 ? 'faltam ferramentas' : false;
const opcoes = { skip: semCondicao };
const WEBHOOK = `https://discord.com/api/webhooks/123456789012345678/${'x'.repeat(68)}`;

function mundo(t) {
  const m = fs.mkdtempSync(path.join(os.tmpdir(), 'estrivisor-scripts-')); t.after(() => fs.rmSync(m, { recursive: true, force: true }));
  const bin = path.join(m, 'bin'); fs.mkdirSync(bin); fs.mkdirSync(path.join(m, 'discord')); fs.mkdirSync(path.join(m, 'casa'));
  const programa = (nome, corpo) => fs.writeFileSync(path.join(bin, nome), `#!/bin/bash\n${corpo}\n`, { mode: 0o755 });
  programa('date', 'if [ "$*" = "+%s" ] && [ -e "$MUNDO/agora" ]; then cat "$MUNDO/agora"; else exec /bin/date "$@"; fi');
  programa('ssh', 'echo "$*" >> "$MUNDO/ssh.txt"; if [ -e "$MUNDO/sem-ssh" ]; then echo "ssh: connect to host vps port 22: Connection timed out" >&2; exit 255; fi; [ -e "$MUNDO/ssh-enorme" ] && { head -c 300000 /dev/zero | tr "\\0" "a"; exit 0; }; exec bash -c "${!#}"');
  programa('docker', 'echo "$*" >> "$MUNDO/docker.txt"; if [ "$1" = ps ]; then printf "container=estrivisor-token-server|running|Up 2 hours\\ncontainer=estrivisor-tunel|exited|Exited (1) 3 minutes ago\\n"; fi');
  programa('apt-get', 'echo x >> "$MUNDO/apt.txt"; printf "Reading package lists...\\nInst libssl3 [3.0.1] (3.0.2 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\\nInst nano [1] (2 Ubuntu:24.04/noble-updates [amd64])\\nConf nano\\n"');
  programa('curl', `
echo "$*" >> "$MUNDO/curl.txt"
case "$*" in
  */saude*) c="$(cat "$MUNDO/saude")"; printf %s "$c"; [ "$c" = 000 ] && exit 7; exit 0 ;;
  *"-K -"*) [ -e "$MUNDO/sem-discord" ] && exit 22; n=$(ls "$MUNDO/discord" | wc -l); cat > "$MUNDO/endereco"; while [ $# -gt 0 ]; do [ "$1" = --data ] && printf %s "$2" > "$MUNDO/discord/$(printf %03d "$n").json"; shift; done ;;
  *) [ -e "$MUNDO/sem-internet" ] && exit 6; exit 0 ;;
esac`);
  const ambiente = { ...process.env, PATH: `${bin}:${process.env.PATH}`, MUNDO: m, HOME: path.join(m, 'casa'), CASA: path.join(m, 'casa'), ESTADO: path.join(m, 'estado'), CONF: path.join(m, 'vigia.conf'), CRON: path.join(m, 'cron'), SEM_TROCAR: '1' };
  fs.mkdirSync(ambiente.ESTADO); fs.copyFileSync(MONITOR, path.join(m, 'monitor.sh')); // no notebook ele mora na pasta do servidor
  const rodar = (arquivo, args = [], entrada = '') => { const r = spawnSync('bash', [arquivo, ...args], { env: ambiente, input: entrada, encoding: 'utf8' }); return { ...r, saida: r.stdout + r.stderr }; };
  const ler = (nome) => { try { return fs.readFileSync(path.join(m, nome), 'utf8'); } catch (e) { return null; } };
  const por = (nome, texto = '') => fs.writeFileSync(path.join(m, nome), texto); const tirar = (nome) => fs.rmSync(path.join(m, nome), { force: true });
  const mensagens = () => fs.readdirSync(path.join(m, 'discord')).sort().map((f) => JSON.parse(ler(path.join('discord', f))));
  return { m, rodar, ler, por, tirar, mensagens, monitor: (...a) => rodar(path.join(m, 'monitor.sh'), a), avisosDoMonitor: (entrada) => rodar(path.join(m, 'monitor.sh'), ['avisos'], entrada), vigia: (...a) => rodar(VIGIA, a) };
}

// ---------- monitor.sh ----------
test('monitor: mede as duas máquinas num formato que o servidor entende', opcoes, (t) => {
  const w = mundo(t); const r = w.monitor();
  assert.equal(r.status, 0, r.saida); assert.match(r.stdout, /Notebook: medido\.\nVPS: medida\./);
  const nb = lerColeta(w.ler('backups/monitor/notebook.txt')); const vps = lerColeta(w.ler('backups/monitor/vps.txt'));
  for (const c of [nb, vps]) {
    assert.ok(Math.abs(c.quando - Date.now()) < 60000); assert.ok(c.ligadoSeg > 0); assert.equal(c.cpu.length, 8); assert.ok(c.nucleos >= 1);
    assert.ok(c.mem.totalKB > 0 && c.mem.livreKB <= c.mem.totalKB); assert.ok(c.disco.totalKB > 0); assert.equal(typeof c.reinicio, 'boolean'); assert.ok(c.kernel);
    assert.deepEqual(c.atualizacoes, { total: 2, seguranca: 1 });
  }
  assert.deepEqual(nb.containers.map((c) => [c.nome, c.estado]), [['estrivisor-token-server', 'running'], ['estrivisor-tunel', 'exited']]);
  assert.equal(nb.containers[1].detalhe, 'Exited (1) 3 minutes ago'); assert.deepEqual(vps.containers, []);
  // Usa a chave do backup, sem pedir senha, e não deixa arquivo pela metade.
  assert.match(w.ler('ssh.txt'), /-i \S+\/\.ssh\/backup_vps .*BatchMode=yes.*estbackup@/);
  assert.deepEqual(fs.readdirSync(path.join(w.m, 'backups/monitor')).sort(), ['.trava', 'notebook.txt', 'vps.txt']);
  // As atualizações só são contadas de novo depois de uma hora.
  const vezes = w.ler('apt.txt').length; assert.equal(w.monitor().status, 0); assert.equal(w.ler('apt.txt').length, vezes);
});

test('monitor: VPS fora ou com resposta estranha não estraga a medição anterior', opcoes, (t) => {
  const w = mundo(t); assert.equal(w.monitor().status, 0); const antes = w.ler('backups/monitor/vps.txt');
  w.por('sem-ssh'); let r = w.monitor();
  assert.equal(r.status, 1); assert.match(r.stdout, /Notebook: medido/); assert.match(r.stderr, /VPS: não deu para medir\. ssh: connect to host/);
  assert.equal(w.ler('backups/monitor/vps.txt'), antes); assert.equal(w.ler('backups/monitor/vps.tmp'), null);
  w.tirar('sem-ssh'); w.por('ssh-enorme'); r = w.monitor(); // resposta de 300 KB: cortada e recusada
  assert.equal(r.status, 1); assert.equal(w.ler('backups/monitor/vps.txt'), antes);
});

test('monitor: lê o que a vigia anotou na VPS', opcoes, (t) => {
  const w = mundo(t); const texto = fs.readFileSync(MONITOR, 'utf8'); const alvo = path.join(w.m, 'estado');
  // A pasta da vigia é fixa no script; aqui ele roda numa cópia que aponta para a pasta de mentira.
  const copia = path.join(w.m, 'copia.sh'); fs.writeFileSync(copia, texto.replaceAll('/var/lib/estrivisor-vigia', alvo));
  fs.writeFileSync(path.join(alvo, 'batida'), ''); fs.writeFileSync(path.join(alvo, 'quedas.txt'), '1700000000 1700000600\n1700100000 1700100300\n'); fs.writeFileSync(path.join(alvo, 'aberta'), '1700200000\n');
  const c = lerColeta(w.rodar(copia, ['coleta']).stdout);
  assert.ok(Math.abs(c.vigia - Date.now()) < 60000);
  assert.deepEqual(c.quedas, [{ inicio: 1700000000000, fim: 1700000600000 }, { inicio: 1700100000000, fim: 1700100300000 }, { inicio: 1700200000000, fim: null }]);
});

test('monitor: guardar o webhook mantém o resto do server.env igual e não mostra o endereço', opcoes, (t) => {
  const w = mundo(t); const original = 'LIVEKIT_URL=wss://x\nLIVEKIT_API_SECRET=um segredo com = e #\n\n# comentário\nINVITE_KEY=abc'; // sem quebra de linha no fim
  w.por('server.env', original); fs.chmodSync(path.join(w.m, 'server.env'), 0o640);
  let r = w.avisosDoMonitor('https://exemplo.com/nao-e-webhook\n');
  assert.equal(r.status, 1); assert.equal(w.ler('server.env'), original);
  r = w.avisosDoMonitor(`  ${WEBHOOK}\r\n`);
  assert.equal(r.status, 0, r.saida); assert.equal(w.ler('server.env'), `${original}\nAVISOS_DISCORD_WEBHOOK=${WEBHOOK}\n`);
  assert.ok(!r.saida.includes('xxxx'), 'o endereço não aparece'); assert.ok(!r.saida.includes('segredo')); assert.match(w.ler('docker.txt'), /compose up -d token-server/);
  assert.equal(fs.statSync(path.join(w.m, 'server.env')).mode & 0o777, 0o640);
  // De novo, com outro endereço: troca a linha em vez de repetir.
  const outro = WEBHOOK.replace(/x/g, 'y'); r = w.avisosDoMonitor(`${outro}\n`);
  assert.equal(r.status, 0); assert.equal(w.ler('server.env'), `${original}\nAVISOS_DISCORD_WEBHOOK=${outro}\n`);
  assert.deepEqual(fs.readdirSync(w.m).filter((f) => f.startsWith('server.env')), ['server.env'], 'não sobra cópia com segredos');
  w.tirar('server.env'); assert.equal(w.monitor('avisos').status, 1); assert.equal(w.ler('server.env'), null);
});

test('monitor: modo desconhecido explica o uso', opcoes, (t) => { const r = mundo(t).monitor('instala'); assert.equal(r.status, 1); assert.match(r.stdout, /Uso:/); });

// ---------- vigia.sh ----------
const T0 = 1798200000; // 25/12/2026 09:00 em Brasília
function ligada(t, extra = 'DISCORD_ID=987654321098765432\n') {
  const w = mundo(t); w.por('vigia.conf', `API=https://api.exemplo.com.br\nWEBHOOK=${WEBHOOK}\n${extra}`); w.por('saude', '200');
  let agora = T0; w.por('agora', String(agora));
  w.minuto = (n = 1) => { let r; for (let i = 0; i < n; i++) { r = w.vigia(); agora += 60; w.por('agora', String(agora)); } return r; };
  return w;
}

test('vigia: três minutos sem resposta avisa uma vez, e avisa de novo quando volta', opcoes, (t) => {
  const w = ligada(t); let r = w.minuto(2); assert.equal(r.status, 0, r.saida); assert.match(r.stdout, /respondendo/); assert.equal(w.mensagens().length, 0); assert.ok(w.ler('estado/batida') !== null);
  w.por('saude', '530'); w.minuto(2); assert.equal(w.mensagens().length, 0, 'dois minutos ainda não');
  w.minuto(1); assert.equal(w.mensagens().length, 1); w.minuto(10); assert.equal(w.mensagens().length, 1, 'não repete');
  const caiu = w.mensagens()[0];
  assert.match(caiu.embeds[0].title, /fora do ar/); assert.match(caiu.embeds[0].description, /desde as 09:02\. /); assert.match(caiu.embeds[0].description, /\n\n\*\*O que fazer/);
  assert.equal(caiu.content, '<@987654321098765432>'); assert.deepEqual(caiu.allowed_mentions, { users: ['987654321098765432'] });
  assert.equal(w.ler('estado/aberta').trim(), String(T0 + 120));
  w.por('saude', '200'); w.minuto(3);
  assert.equal(w.mensagens().length, 2); const voltou = w.mensagens()[1];
  assert.match(voltou.embeds[0].title, /voltou/); assert.equal(voltou.embeds[0].description, 'Ficou fora por 13 min, das 09:02 às 09:15.'); assert.equal(voltou.content, undefined); assert.deepEqual(voltou.allowed_mentions, { parse: [] });
  assert.equal(w.ler('estado/quedas.txt'), `${T0 + 120} ${T0 + 900}\n`); assert.equal(w.ler('estado/aberta'), null);
  // O endereço do webhook vai pela entrada, nunca na linha de comando.
  assert.ok(!w.ler('curl.txt').includes('webhooks')); assert.equal(w.ler('endereco').trim(), `url = "${WEBHOOK}"`);
});

test('vigia: soluço de um minuto não conta; reinício de dois minutos fica anotado sem aviso', opcoes, (t) => {
  const w = ligada(t); w.minuto(); w.por('saude', '000'); w.minuto(); w.por('saude', '200'); w.minuto(); assert.equal(w.ler('estado/quedas.txt'), null);
  w.por('saude', '502'); w.minuto(2); w.por('saude', '200'); w.minuto();
  assert.equal(w.ler('estado/quedas.txt').trim().split('\n').length, 1); assert.equal(w.mensagens().length, 0);
});

test('vigia: a VPS sem internet, ou a pergunta barrada, não vira queda do notebook', opcoes, (t) => {
  const w = ligada(t); w.por('saude', '000'); w.por('sem-internet'); let r = w.minuto(6); assert.match(r.stdout, /VPS está sem internet/); assert.equal(w.ler('estado/aberta'), null);
  w.tirar('sem-internet'); w.por('saude', '403'); r = w.minuto(6); assert.match(r.stdout, /barrada no caminho \(código 403\)/); assert.equal(w.ler('estado/aberta'), null); assert.equal(w.mensagens().length, 0);
});

test('vigia: Discord fora do ar não perde o aviso', opcoes, (t) => {
  const w = ligada(t); w.por('sem-discord'); w.por('saude', '530'); w.minuto(5); assert.equal(w.mensagens().length, 0);
  w.tirar('sem-discord'); w.minuto(); assert.equal(w.mensagens().length, 1); assert.match(w.mensagens()[0].embeds[0].description, /desde as 09:00/);
  w.por('sem-discord'); w.por('saude', '200'); w.minuto(2); w.tirar('sem-discord'); w.minuto(); assert.equal(w.mensagens().length, 2); assert.match(w.mensagens()[1].embeds[0].description, /Ficou fora por 6 min, das 09:00 às 09:06/);
  w.minuto(3); assert.equal(w.mensagens().length, 2);
});

test('vigia: caiu e voltou sem o Discord saber de nada não manda só o "voltou"', opcoes, (t) => {
  const w = ligada(t); w.por('sem-discord'); w.por('saude', '530'); w.minuto(4); w.por('saude', '200'); w.minuto(); w.tirar('sem-discord'); w.minuto(3);
  assert.equal(w.mensagens().length, 0); assert.equal(w.ler('estado/quedas.txt').trim().split('\n').length, 1, 'mas a queda fica anotada');
});

test('vigia: teste, configuração faltando ou mexida', opcoes, (t) => {
  const w = ligada(t, 'DISCORD_ID="},"x":{"\nPATH=/tmp\n'); let r = w.vigia('teste'); assert.equal(r.status, 0, r.saida); assert.equal(w.mensagens().length, 1); assert.equal(w.mensagens()[0].content, undefined, 'ID estranho é ignorado');
  w.por('sem-discord'); r = w.vigia('teste'); assert.equal(r.status, 1); assert.match(r.stdout, /não chegou/); assert.ok(!r.saida.includes('xxxx'));
  w.por('vigia.conf', 'API=http://10.0.0.1 -o /etc/passwd\nWEBHOOK=x\n'); r = w.vigia(); assert.equal(r.status, 1); assert.match(r.stdout, /está errado/);
  w.tirar('vigia.conf'); r = w.vigia(); assert.equal(r.status, 1); assert.match(r.stdout, /ainda não foi ligada/);
  r = w.vigia('abc'); assert.equal(r.status, 1); assert.match(r.stdout, /Uso:/);
});
