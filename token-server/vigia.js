'use strict';
// ============================================================
// O que está errado agora? Junta tudo que o servidor mede e devolve a lista de problemas, do mais grave ao mais leve.
// A mesma lista vira a situação geral no topo do painel e os avisos no Discord (avisos.js).
//
// nivel: critico = alguém já está sendo prejudicado; atencao = vai virar problema se ninguém olhar;
//        info = tarefa sua, sem pressa (aparece em "Para você", não muda a situação geral).
// avisar + esperaMin = manda no Discord se durar esse tanto de minutos.
// ============================================================
const { duracao, hora, diaMes } = require('./avisos');

const DIA_MS = 24 * 60 * 60 * 1000;
const ORDEM = Object.freeze({ critico: 0, atencao: 1, info: 2 });
const pl = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const gb = (x) => (x >= 1000 ? `${(x / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} TB` : `${(Math.round(x * 10) / 10).toLocaleString('pt-BR')} GB`);
const NOME = Object.freeze({ notebook: 'notebook', vps: 'VPS' });
const DO = Object.freeze({ notebook: 'do notebook', vps: 'da VPS' });

function avaliar(d) {
  const t = d.agora; const l = [];
  const mais = (id, nivel, titulo, detalhe, extra = {}) => l.push({ id, nivel, titulo, detalhe, pagina: 'maquinas', avisar: false, esperaMin: 0, desde: null, fazer: '', voltou: '', ...extra });
  const desdeAs = (ts) => `desde as ${hora(ts)}${diaMes(ts) === diaMes(t) ? '' : ` de ${diaMes(ts)}`}`;

  // ---------- fora do ar ----------
  if (d.semInternet) mais('internet', 'critico', 'O notebook está sem internet', `Ninguém consegue entrar no app ${desdeAs(d.semInternet)}.`, { pagina: 'quedas', avisar: true, esperaMin: 3, desde: d.semInternet, fazer: 'Confira o roteador e o cabo do notebook.', voltou: 'A internet do notebook voltou' });
  if (d.callsFora) mais('calls', 'critico', 'As calls estão fora do ar', `O servidor de voz (LiveKit, na VPS) não responde ${desdeAs(d.callsFora)}.`, { pagina: 'quedas', avisar: true, esperaMin: 3, desde: d.callsFora, fazer: 'Entre na VPS e rode: cd ~/livekit && docker compose ps', voltou: 'As calls voltaram' });
  const nb = d.maquinas.notebook; const vps = d.maquinas.vps;
  const tunel = nb.instalado && !nb.velho ? nb.containers.find((c) => c.nome === 'estrivisor-tunel') : null;
  if (tunel && tunel.estado !== 'running') mais('tunel', 'critico', 'O túnel da Cloudflare parou', 'O servidor está ligado, mas de fora ninguém consegue chegar nele.', { avisar: true, esperaMin: 4, desde: nb.em, fazer: 'No notebook: cd ~/estrivisor && docker compose up -d cloudflared', voltou: 'O túnel da Cloudflare voltou' });

  // ---------- dados e backup ----------
  if (d.estragados.length) mais('dados', 'critico', d.estragados.length === 1 ? 'Um arquivo de dados estragou' : `${d.estragados.length} arquivos de dados estragaram`, `${d.estragados.map((x) => x.arquivo).join(', ')}. O servidor voltou pela cópia, e o estragado ficou guardado ao lado.`, { avisar: true, fazer: 'Confira no app se está tudo no lugar. Depois apague o arquivo .corrompido da pasta dados.' });
  const b = d.backup || {};
  if (!b.configurado) mais('backup', 'atencao', 'O backup não está configurado', 'A pasta de backups não está ligada ao servidor.');
  else if (!b.ts) mais('backup', 'critico', 'Não existe nenhum backup', 'A pasta de backups está vazia.', { avisar: true, fazer: 'No notebook: cd ~/estrivisor && sudo ./backup.sh' });
  else if ([b.local, b.vps, b.imagens].includes('erro')) mais('backup', 'atencao', 'O último backup falhou', b.local === 'erro' ? 'Não deu para criar a cópia no notebook.' : `A cópia ${b.vps === 'erro' ? 'dos dados' : 'das imagens'} não chegou na VPS.`, { avisar: true, esperaMin: 15, fazer: 'No notebook: cd ~/estrivisor && sudo ./backup.sh', voltou: 'O backup voltou a funcionar' });
  else if (t - b.ts > 8 * DIA_MS) mais('backup', 'atencao', 'O backup está atrasado', `O último foi há ${duracao(t - b.ts)}. Ele deveria rodar todo domingo.`, { avisar: true, fazer: 'No notebook: cd ~/estrivisor && sudo ./backup.sh', voltou: 'O backup está em dia' });

  // ---------- máquinas ----------
  const disco = { notebook: d.disco ? { livreGB: d.disco.livreGB, pct: 100 * (1 - d.disco.livreGB / d.disco.totalGB) } : null, vps: vps.instalado && vps.disco ? vps.disco : null };
  for (const m of ['notebook', 'vps']) {
    const x = disco[m];
    if (x && x.pct >= 88) mais(`disco-${m}`, x.pct >= 95 ? 'critico' : 'atencao', `O disco ${DO[m]} está ${x.pct >= 95 ? 'quase cheio' : 'enchendo'}`, `Sobram ${gb(x.livreGB)} (${Math.round(x.pct)}% usado). Dá para liberar espaço apagando as versões antigas do Docker, que não estão em uso.`, { avisar: true, esperaMin: 5, fazer: m === 'vps' ? 'Na VPS: docker image prune -a' : 'No notebook: docker image prune -a', voltou: `O disco ${DO[m]} voltou ao normal` });
    const media = d.medias[m]; const viva = d.maquinas[m].instalado && !d.maquinas[m].velho;
    if (viva && media.cpu !== null && media.cpu >= 92) mais(`cpu-${m}`, 'atencao', `O processador ${DO[m]} está no limite`, `Média de ${Math.round(media.cpu)}% nos últimos 10 minutos.${m === 'vps' ? ' As calls podem picotar.' : ''}`, { avisar: true, esperaMin: 5, voltou: `O processador ${DO[m]} voltou ao normal` });
    if (viva && media.mem !== null && media.mem >= 92) mais(`memoria-${m}`, 'atencao', `A memória ${DO[m]} está no limite`, `Média de ${Math.round(media.mem)}% nos últimos 10 minutos.`, { avisar: true, esperaMin: 5, voltou: `A memória ${DO[m]} voltou ao normal` });
  }
  if (d.temperaturaC !== null && d.temperaturaC >= 88) mais('temperatura', 'atencao', 'O notebook está quente demais', `O sensor mais quente marca ${Math.round(d.temperaturaC)} °C.`, { avisar: true, esperaMin: 5, fazer: 'Veja se a saída de ar está livre.', voltou: 'A temperatura do notebook voltou ao normal' });
  if (nb.instalado && !nb.velho && nb.bateria && !nb.bateria.naTomada) mais('bateria', nb.bateria.pct <= 30 ? 'critico' : 'atencao', 'O notebook está na bateria', `Faltou luz ou o carregador soltou. Carga em ${nb.bateria.pct}%.`, { avisar: true, esperaMin: 3, desde: nb.em, voltou: 'O notebook voltou para a tomada' });
  if (vps.instalado && vps.trafego && vps.trafego.pct >= 80) mais('trafego', vps.trafego.pct >= 95 ? 'critico' : 'atencao', `A VPS já usou ${Math.round(vps.trafego.pct)}% do tráfego do mês`, `${gb(vps.trafego.totalGB)} de ${gb(vps.trafego.limiteGB)}.`, { avisar: true, fazer: 'Veja no site da VPS o que acontece quando passa do limite.', voltou: 'O tráfego da VPS começou um mês novo' });
  if (d.certificado && d.certificado.dias < 10) mais('certificado', d.certificado.dias < 3 ? 'critico' : 'atencao', d.certificado.dias < 0 ? 'O certificado das calls venceu' : `O certificado das calls vence em ${pl(Math.floor(d.certificado.dias), 'dia', 'dias')}`, 'O Caddy deveria renovar sozinho. Vencido, ninguém entra em call.', { avisar: true, fazer: 'Na VPS: cd ~/livekit && docker compose restart caddy', voltou: 'O certificado das calls foi renovado' });
  if (d.erros10min >= 20) mais('erros', 'atencao', 'O servidor está dando muitos erros', `${d.erros10min} pedidos falharam nos últimos 10 minutos.`, { avisar: true, esperaMin: 5, fazer: 'No notebook: docker logs --tail 50 estrivisor-token-server', voltou: 'Os erros do servidor pararam' });

  // ---------- quem mede ----------
  if (nb.instalado && nb.velho) mais('monitor', 'atencao', 'O monitor das máquinas parou', `A última medição do notebook foi há ${duracao(t - nb.em)}.`, { avisar: true, esperaMin: 10, fazer: 'No notebook: ~/estrivisor/monitor.sh', voltou: 'O monitor das máquinas voltou' });
  else if (vps.instalado && vps.velho) mais('vps-muda', 'atencao', 'Sem notícia da VPS', `O notebook não consegue ler os números dela há ${duracao(t - vps.em)}. As calls podem estar funcionando.`, { avisar: true, esperaMin: 15, fazer: 'No notebook: ~/estrivisor/monitor.sh', voltou: 'A VPS voltou a responder' });
  if (vps.instalado && !vps.velho && vps.vigia && t - vps.vigia > 10 * 60000) mais('vigia', 'atencao', 'A vigia da VPS parou', `Ela não confere o notebook há ${duracao(t - vps.vigia)}. Se ele cair, ninguém avisa.`, { avisar: true, esperaMin: 10, fazer: 'Na VPS: estrivisor-vigia', voltou: 'A vigia da VPS voltou' });

  // ---------- para você (sem pressa) ----------
  if (d.pedidos) mais('pedidos', 'info', `${pl(d.pedidos, 'pedido de acesso esperando', 'pedidos de acesso esperando')}`, 'Libere ou negue no app, em Administração.', { pagina: 'moderacao' });
  if (d.denuncias) mais('denuncias', 'info', `${pl(d.denuncias, 'denúncia aberta', 'denúncias abertas')}`, 'Resolva no app, em Administração.', { pagina: 'moderacao' });
  if (d.atrasados && d.nova) mais('atrasados', 'info', `${pl(d.atrasados, 'pessoa ainda não está', 'pessoas ainda não estão')} na ${d.nova}`, 'O app atualiza quando a pessoa abre.', { pagina: 'versoes' });
  for (const m of ['notebook', 'vps']) {
    const x = d.maquinas[m]; if (!x.instalado || x.velho) continue;
    const seg = x.atualizacoes ? x.atualizacoes.seguranca : 0;
    if (seg) mais(`atualizar-${m}`, 'info', `${pl(seg, 'atualização de segurança', 'atualizações de segurança')} no Ubuntu ${DO[m]}`, m === 'vps' ? 'Instale num horário sem ninguém em call.' : 'Instale quando puder.');
    else if (x.reinicioPendente) mais(`reiniciar-${m}`, 'info', `${m === 'vps' ? 'A VPS precisa' : 'O notebook precisa'} reiniciar`, `Uma atualização do Ubuntu só vale depois disso.${m === 'vps' ? ' Escolha um horário sem ninguém em call.' : ''}`);
  }
  if (!nb.instalado) mais('sem-monitor', 'info', 'Falta ligar o monitor das máquinas', 'Sem ele, o painel não mostra a VPS nem o processador do notebook.');
  if (!d.avisosLigados) mais('sem-avisos', 'info', 'Os avisos no Discord estão desligados', 'Com eles, você fica sabendo na hora se algo parar.', { pagina: 'quedas' });
  return l.sort((a, b2) => ORDEM[a.nivel] - ORDEM[b2.nivel]);
}

// Uma frase para o topo do painel.
function situacaoGeral(problemas) {
  const criticos = problemas.filter((p) => p.nivel === 'critico'); const atencao = problemas.filter((p) => p.nivel === 'atencao');
  if (criticos.length) return { nivel: 'critico', titulo: criticos[0].titulo, mais: criticos.length + atencao.length - 1 };
  if (atencao.length) return { nivel: 'atencao', titulo: atencao[0].titulo, mais: atencao.length - 1 };
  return { nivel: 'bom', titulo: 'Tudo funcionando', mais: 0 };
}

module.exports = { avaliar, situacaoGeral, NOME };
