'use strict';
// ============================================================
// Perfil, conquistas e resumo (estilo "Wrapped"): só formatação e conferência dos dados que vêm do servidor
// (sem tocar na tela nem na rede), para dar para testar com "node --test". Na tela, estrivisor-app.js usa window.Perfil.
// ============================================================
(function (raiz) {
  const PERIGOSOS = /[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g;
  const texto = (v, max) => (typeof v === 'string' ? v.replace(PERIGOSOS, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const inteiro = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : 0);

  // 59 -> "59 s", 600 -> "10 min", 5400 -> "1 h 30 min", 90000 -> "25 h"
  function formatarDuracao(segundos) {
    const s = inteiro(segundos);
    if (s < 60) return s + ' s';
    const min = Math.floor(s / 60);
    if (min < 60) return min + ' min';
    const h = Math.floor(min / 60), m = min % 60;
    return m ? `${h} h ${m} min` : `${h} h`;
  }

  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  // Períodos que o resumo oferece, no horário de Brasília (o mesmo que o servidor usa).
  function periodos(agora = Date.now()) {
    const d = new Date(agora - 3 * 3600 * 1000);
    const ano = d.getUTCFullYear(), mes = d.getUTCMonth();
    const id = (a, m) => `${a}-${String(m + 1).padStart(2, '0')}`;
    const passadoAno = mes === 0 ? ano - 1 : ano, passadoMes = mes === 0 ? 11 : mes - 1;
    return [
      { id: id(ano, mes), rotulo: 'Este mês', nome: `${MESES[mes]} de ${ano}` },
      { id: id(passadoAno, passadoMes), rotulo: 'Mês passado', nome: `${MESES[passadoMes]} de ${passadoAno}` },
      { id: String(ano), rotulo: 'Este ano', nome: String(ano) },
    ];
  }

  function validarPerfil(d) {
    if (!d || typeof d !== 'object' || !d.perfil || typeof d.perfil !== 'object') return null;
    const n = d.numeros || {};
    return {
      perfil: { usuario: texto(d.perfil.usuario, 100), nome: texto(d.perfil.nome, 40) || '?', avatar: typeof d.perfil.avatar === 'string' ? d.perfil.avatar : '', desde: inteiro(d.perfil.desde), meu: d.perfil.meu === true, privado: d.perfil.privado === true, jogando: d.perfil.jogando && typeof d.perfil.jogando === 'object' ? d.perfil.jogando : null },
      numeros: { voz: inteiro(n.voz), tela: inteiro(n.tela), msgs: inteiro(n.msgs), reacoes: inteiro(n.reacoes), maiorSessao: inteiro(n.maiorSessao), diasAtivos: inteiro(n.diasAtivos), sequenciaAtual: inteiro(n.sequenciaAtual), maiorSequencia: inteiro(n.maiorSequencia) },
      topJogos: (Array.isArray(d.topJogos) ? d.topJogos : []).slice(0, 3).map((j) => ({ nome: texto(j && j.nome, 40), s: inteiro(j && j.s) })).filter((j) => j.nome),
      topParceiros: (Array.isArray(d.topParceiros) ? d.topParceiros : []).slice(0, 3).map((p) => ({ nome: texto(p && p.nome, 40), s: inteiro(p && p.s) })).filter((p) => p.nome),
      conquistas: (Array.isArray(d.conquistas) ? d.conquistas : []).slice(0, 30).map((c) => ({
        id: texto(c && c.id, 30), icone: texto(c && c.icone, 8), titulo: texto(c && c.titulo, 40), desc: texto(c && c.desc, 120),
        unidade: c && c.unidade === 'tempo' ? 'tempo' : (c && c.unidade === 'dias' ? 'dias' : 'n'),
        meta: Math.max(1, inteiro(c && c.meta)), valor: inteiro(c && c.valor), ganha: !!(c && c.ganha),
        nivel: Math.min(3, inteiro(c && c.nivel)), niveis: inteiro(c && c.niveis), grupo: texto(c && c.grupo, 10), proxima: texto(c && c.proxima, 120),
      })).filter((c) => c.id && c.titulo),
      // Só no servidor novo (com medalhas de níveis). No antigo, "novo" fica falso e o app mostra o perfil de antes.
      novo: Array.isArray(d.secretas),
      secretas: (Array.isArray(d.secretas) ? d.secretas : []).slice(0, 40).map((s) => ({ id: texto(s && s.id, 20), titulo: texto(s && s.titulo, 40), desc: texto(s && s.desc, 120) })).filter((s) => s.id && s.titulo),
      temporada: (Array.isArray(d.temporada) ? d.temporada : []).slice(0, 20).map((t) => ({ id: texto(t && t.id, 20), titulo: texto(t && t.titulo, 40), desc: texto(t && t.desc, 120), quando: texto(t && t.quando, 60), vezes: (Array.isArray(t && t.vezes) ? t.vezes : []).map((v) => texto(v, 7)).filter((v) => /^\d{4}(-\d{2})?$/.test(v)) })).filter((t) => t.id && t.titulo),
      cor: texto(d.cor, 12), destaque: texto(d.destaque, 20),
      totalSecretas: Math.min(99, inteiro(d.totalSecretas)), pioneiro: inteiro(d.pioneiro), fundador: d.fundador === true,
      moldura: texto(d.moldura, 20), vitrine: (Array.isArray(d.vitrine) ? d.vitrine : []).slice(0, 5).map((v) => texto(v, 20)).filter(Boolean),
    };
  }

  function validarResumo(d) {
    const r = d && d.resumo;
    if (!r || typeof r !== 'object') return null;
    const md = r.melhorDia && /^\d{4}-\d{2}-\d{2}$/.test(String(r.melhorDia.dia)) ? { dia: r.melhorDia.dia, voz: inteiro(r.melhorDia.voz) } : null;
    return {
      periodo: texto(r.periodo, 8), voz: inteiro(r.voz), tela: inteiro(r.tela), msgs: inteiro(r.msgs), reacoes: inteiro(r.reacoes), diasAtivos: inteiro(r.diasAtivos),
      melhorDia: md, dadosCompletos: r.dadosCompletos === true,
      topJogos: (Array.isArray(r.topJogos) ? r.topJogos : []).slice(0, 3).map((j) => ({ nome: texto(j && j.nome, 40), s: inteiro(j && j.s) })).filter((j) => j.nome),
      topParceiros: (Array.isArray(r.topParceiros) ? r.topParceiros : []).slice(0, 3).map((p) => ({ nome: texto(p && p.nome, 40), s: inteiro(p && p.s) })).filter((p) => p.nome),
    };
  }

  const dataCurta = (iso) => { const [a, m, d] = iso.split('-'); return `${d}/${m}`; };

  // As "manchetes" do resumo: [{ icone, titulo, texto }], só as que têm algo pra contar.
  function manchetes(r) {
    const saida = [];
    if (r.voz > 0) {
      const filmes = r.voz / 7200;
      const piada = filmes >= 1 ? ` Dava pra ver ${filmes >= 10 || Number.isInteger(filmes) ? Math.round(filmes) : filmes.toFixed(1).replace('.', ',')} filmes seguidos.` : '';
      saida.push({ icone: '🎙️', titulo: formatarDuracao(r.voz), texto: 'em chamadas de voz.' + piada });
    }
    if (r.tela > 0) saida.push({ icone: '📺', titulo: formatarDuracao(r.tela), texto: 'transmitindo a tela.' });
    if (r.msgs > 0) saida.push({ icone: '💬', titulo: r.msgs + (r.msgs === 1 ? ' mensagem' : ' mensagens'), texto: 'enviadas no chat.' });
    if (r.reacoes > 0) saida.push({ icone: '😂', titulo: r.reacoes + (r.reacoes === 1 ? ' reação' : ' reações'), texto: 'dadas nas mensagens dos amigos.' });
    if (r.melhorDia) saida.push({ icone: '📅', titulo: dataCurta(r.melhorDia.dia), texto: `foi o seu dia mais falante: ${formatarDuracao(r.melhorDia.voz)} em chamada.` });
    if (r.topJogos[0]) saida.push({ icone: '🎮', titulo: r.topJogos[0].nome, texto: `foi o que você mais transmitiu (${formatarDuracao(r.topJogos[0].s)}).` });
    if (r.topParceiros[0]) saida.push({ icone: '🤝', titulo: r.topParceiros[0].nome, texto: `é quem mais te acompanhou em chamadas (${formatarDuracao(r.topParceiros[0].s)} no total).` });
    if (r.diasAtivos > 0) saida.push({ icone: '🔥', titulo: r.diasAtivos + (r.diasAtivos === 1 ? ' dia' : ' dias'), texto: 'com atividade no app.' });
    return saida;
  }

  // Destaques da semana e meta do mês (tempo em segundos).
  function validarSemana(d) {
    if (!d || typeof d !== 'object' || !d.meta) return null;
    const dia = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : '');
    const uma = (s) => ({ de: dia(s && s.de), ate: dia(s && s.ate), destaques: (Array.isArray(s && s.destaques) ? s.destaques : []).slice(0, 3).filter((x) => x && ['voz', 'tela', 'reacoes'].includes(x.tipo)).map((x) => ({ tipo: x.tipo, usuario: texto(x.usuario, 100), nome: texto(x.nome, 40) || '?', avatar: typeof x.avatar === 'string' ? x.avatar : '', valor: inteiro(x.valor) })) });
    const mes = /^\d{4}-(\d{2})$/.exec(String(d.meta.mes));
    return { esta: uma(d.esta), passada: uma(d.passada), meta: { nomeMes: mes ? MESES[Number(mes[1]) - 1] || '' : '', feito: inteiro(d.meta.feito), alvo: Math.max(1, inteiro(d.meta.alvo)) } };
  }
  // "2026" -> "2026"; vários meses da meta -> "3 vezes".
  function vezesPorExtenso(vezes) {
    if (!vezes.length) return '';
    if (vezes[0].length === 4) return vezes.join(', ');
    if (vezes.length > 1) return vezes.length + ' vezes';
    const [a, m] = vezes[0].split('-'); return `${(MESES[Number(m) - 1] || '').slice(0, 3)}/${a}`;
  }

  const Perfil = { validarSemana, vezesPorExtenso, formatarDuracao, periodos, validarPerfil, validarResumo, manchetes, dataCurta };
  if (typeof module !== 'undefined' && module.exports) module.exports = Perfil;
  else raiz.Perfil = Perfil;
})(typeof window !== 'undefined' ? window : globalThis);
