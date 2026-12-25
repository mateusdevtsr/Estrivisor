// ============================================================
// Painel de administração: quais abas existem e como os números do Resumo viram frases.
// Só dados e regras (dá para testar com "node --test"); quem desenha é o estrivisor-app.js.
// ============================================================
(function (raiz) {
  // so: true = só o administrador vê (moderador não).
  const GRUPOS = [
    { id: 'resumo', nome: 'Resumo', abas: [{ id: 'resumo' }] },
    { id: 'pessoas', nome: 'Pessoas', abas: [{ id: 'pessoas', nome: 'Todas' }, { id: 'pedidos', nome: 'Pedidos' }, { id: 'denuncias', nome: 'Denúncias' }, { id: 'chaves', nome: 'Chaves de qualidade', so: true }, { id: 'pioneiros', nome: 'Pioneiros', so: true }] },
    { id: 'servidores', nome: 'Servidores', abas: [{ id: 'servidores', nome: 'Todos', so: true }, { id: 'aovivo', nome: 'Em chamada', so: true }, { id: 'espaco', nome: 'Espaço', so: true }] },
    { id: 'avisos', nome: 'Aviso geral', abas: [{ id: 'avisos', so: true }] },
    { id: 'sistema', nome: 'Sistema', abas: [{ id: 'sistema', so: true }] },
    { id: 'historico', nome: 'Histórico', abas: [{ id: 'historico' }] },
  ];
  const gruposPara = (papel) => GRUPOS.map((g) => ({ ...g, abas: g.abas.filter((a) => papel === 'admin' || !a.so) })).filter((g) => g.abas.length);
  // A aba pedida, se a pessoa pode ver; senão, o Resumo.
  function abaPermitida(aba, papel) { return gruposPara(papel).some((g) => g.abas.some((a) => a.id === aba)) ? aba : 'resumo'; }

  const plural = (n, um, muitos) => `${n} ${n === 1 ? um : muitos}`;
  function haQuanto(ms) {
    const min = Math.floor(ms / 60000);
    if (!(min >= 1)) return 'há menos de 1 minuto';
    if (min < 60) return 'há ' + plural(min, 'minuto', 'minutos');
    const h = Math.floor(min / 60); if (h < 48) return 'há ' + plural(h, 'hora', 'horas');
    return 'há ' + plural(Math.floor(h / 24), 'dia', 'dias');
  }
  const DIA = 86400000;
  // Funcionamento: cada item com o tom (bom, atencao, ruim) e o que está acontecendo.
  function funcionamento(f, agora) {
    if (!f || typeof f !== 'object') return [];
    const itens = []; const num = (v) => typeof v === 'number' && Number.isFinite(v);
    (Array.isArray(f.estragados) ? f.estragados : []).slice(0, 5).forEach((x) => {
      if (!x || typeof x.arquivo !== 'string' || !num(x.ts)) return;
      itens.push({ nome: 'Arquivo de dados estragado', tom: x.vazio ? 'ruim' : 'atencao', texto: `${x.arquivo.slice(0, 60)}, ${haQuanto(agora - x.ts)}. ${x.vazio ? 'A cópia também estava ruim e ele começou vazio: volte pelo backup.' : 'Voltou pela cópia, então pode faltar só o último minuto.'} O original está na pasta dados.` });
    });
    if (f.voz && num(f.voz.ts)) {
      const velha = agora - f.voz.ts > 5 * 60000;
      itens.push(velha ? { nome: 'Servidor de voz', tom: 'atencao', texto: 'Ainda sem medição recente.' }
        : f.voz.ok ? { nome: 'Servidor de voz', tom: f.voz.latencia > 1500 ? 'atencao' : 'bom', texto: num(f.voz.latencia) ? `Respondendo em ${f.voz.latencia} ms.` : 'Respondendo.' }
          : { nome: 'Servidor de voz', tom: 'ruim', texto: 'Não responde. As chamadas não funcionam.' });
    }
    if (num(f.ligadoEm)) itens.push({ nome: 'Servidor do Estrivisor', tom: 'bom', texto: `Ligado ${haQuanto(agora - f.ligadoEm)}.` });
    if (f.disco && num(f.disco.livreGB) && num(f.disco.totalGB) && f.disco.totalGB > 0) {
      const parte = f.disco.livreGB / f.disco.totalGB; const tom = f.disco.livreGB < 2 || parte < 0.03 ? 'ruim' : f.disco.livreGB < 10 || parte < 0.1 ? 'atencao' : 'bom';
      itens.push({ nome: 'Espaço no notebook', tom, texto: `${Math.floor(f.disco.livreGB)} GB livres de ${Math.round(f.disco.totalGB)} GB.` });
    }
    const b = f.backup;
    if (b && b.configurado) {
      if (!num(b.ts)) itens.push({ nome: 'Cópia de segurança', tom: 'ruim', texto: 'Nenhuma cópia encontrada.' });
      else {
        const idade = agora - b.ts; const erroLocal = b.local === 'erro'; const erroVps = b.vps === 'erro' || b.imagens === 'erro';
        itens.push({ nome: 'Cópia de segurança', tom: idade > 15 * DIA || erroLocal ? 'ruim' : idade > 8 * DIA || erroVps ? 'atencao' : 'bom', texto: `A última foi ${haQuanto(idade)}.${erroLocal ? ' A tentativa mais recente falhou.' : b.vps === 'erro' ? ' Está no notebook, mas não foi para a VPS.' : erroVps ? ' As imagens não foram para a VPS.' : ''}` });
      }
    }
    return itens;
  }
  const Administracao = { GRUPOS, gruposPara, abaPermitida, plural, haQuanto, funcionamento };
  if (typeof module !== 'undefined' && module.exports) module.exports = Administracao;
  else raiz.Administracao = Administracao;
})(typeof window !== 'undefined' ? window : globalThis);
