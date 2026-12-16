// Armazém / Logística — saldo de cada box (entradas - saídas).
// Armazém agrupa por box; Logística agrupa pelo destino do cliente (onde a gerência monta o envio).
import { db, ctx } from '../app.js';
import { h, num, rpc, msgErro, toast, data as fData } from '../util.js';
import { carregando, caixaErro } from '../exp.js';
import { podeLancar, botaoPuxar, puxarAppSheet, enviarAoAppSheet, abrirMovimento, avisoOrigem, grade, abrirHistorico } from '../armazem.js';

export async function render(el, modo, ativa) {
  const logistica = modo === 'logistica';
  let dados = null, cfg = null, boxSel = '', busca = '', buscaTxt = '', soCompletos = false;
  el.innerHTML = `<div id="arm">
    <div class="cab">
      <div><h1>${logistica ? 'Logística' : 'Armazém'}</h1>
        <p>${logistica ? 'O que está guardado para cada destino — base para montar o envio ao cliente' : 'Saldo de cada box: entradas menos saídas'}</p></div>
      <div class="acoes" id="acoes"></div>
    </div>
    <div id="res">${carregando}</div></div>`;
  const res = el.querySelector('#res');

  async function carregar() {
    try { [dados, cfg] = await Promise.all([rpc(db, 'noite_encanto_exp_armazem'), rpc(db, 'noite_encanto_exp_config')]); }
    catch (e) { if (ativa()) res.innerHTML = caixaErro(msgErro(e)); return; }
    if (!ativa()) return;
    el.querySelector('#acoes').innerHTML = (podeLancar(dados.origem)
      ? '<button class="btn pri" data-novo="ENTRADA">⬇️ Entrada</button><button class="btn" data-novo="SAÍDA">⬆️ Saída</button>' : '') + botaoPuxar(dados.origem);
    desenhar();
  }

  const contexto = () => ({ espacos: dados.espacos.map(e => e.nome), operadores: cfg.operadores });
  // completo = situação COMPLETO ou o que entrou já bate com a quantidade do pedido
  const ehCompleto = (s) => s.situacao === 'COMPLETO' || (s.qtd_pedido > 0 && (s.entrou ?? s.saldo) >= s.qtd_pedido);
  const filtrar = (s) => (!boxSel || s.espaco === boxSel) && (!soCompletos || ehCompleto(s)) && (!busca || [s.cliente, s.modelo, s.espaco, s.localizacao, String(s.pedido)]
    .some(v => String(v || '').toLowerCase().includes(busca)));

  function card(s) {
    const entrou = s.entrou ?? s.saldo;
    const falta = s.qtd_pedido ? s.qtd_pedido - entrou : null;
    const pct = s.qtd_pedido ? Math.min(100, Math.round(entrou / s.qtd_pedido * 100)) : 0;
    const barra = s.qtd_pedido ? `<div class="exp-prog">
        <div class="exp-prog-txt"><span>Entrou <b>${num(entrou)}</b> de <b>${num(s.qtd_pedido)}</b> do pedido</span>
          <span class="${falta > 0 ? 'txt-erro' : falta < 0 ? 'txt-alerta' : 'txt-ok'}">${falta > 0 ? 'falta ' + num(falta) : falta < 0 ? 'passou ' + num(-falta) : '✔ completo'}</span></div>
        <div class="exp-bar"><b class="${falta <= 0 ? 'bate' : ''}" style="width:${pct}%"></b></div></div>` : '';
    const app = podeLancar(dados.origem);
    const bateu = s.qtd_pedido > 0 && entrou >= s.qtd_pedido;
    const completo = s.situacao === 'COMPLETO' || bateu;
    // roxo: tem data de entrega · verde: completo e ainda sem data de entrega
    const cor = s.entrega ? 'exp-entregue' : completo ? 'exp-completo' : '';
    const marcar = app && s.pedido && bateu && s.situacao !== 'COMPLETO'
      ? `<button class="btn peq pri" data-completo="${s.pedido}">✔ Marcar COMPLETO</button>` : '';
    return `<div class="exp-saldo ${cor}">
      <div class="exp-saldo-cab"><span class="exp-box">${h(s.espaco)}</span>
        <span class="chip ${s.situacao === 'COMPLETO' ? 'ok' : 'alerta'}">${h(s.situacao || '—')}</span></div>
      <div class="forte">${h(s.cliente || 'Sem cliente')}</div>
      <div class="peq">${h(s.modelo || '')}</div>
      <div class="exp-saldo-num"><b>${num(s.saldo)}</b> peças${s.volume ? ` · ${num(s.volume)} vol.` : ''}</div>
      <div class="muted peq">${grade(s) || ''}</div>
      <div class="muted peq">Pedido ${s.pedido ? num(s.pedido) : '—'}${s.previsao ? ' · previsão ' + h(fData(s.previsao)) : ''}${s.entrega ? ' · <b>entregue ' + h(fData(s.entrega)) + '</b>' : ''}</div>
      ${barra}
      ${s.observacao ? `<div class="peq">📝 ${h(s.observacao)}</div>` : ''}
      <div class="acoes">${marcar}${app ? `<button class="btn peq" data-acao="ENTRADA" data-k="${h(chave(s))}">⬇️ Entrada</button>
        <button class="btn peq" data-acao="SAÍDA" data-k="${h(chave(s))}">⬆️ Saída</button>` : ''}
        ${s.pedido ? `<button class="btn peq" data-hist="${s.pedido}">📜 Histórico</button>` : ''}</div>
    </div>`;
  }
  const chave = (s) => [s.espaco, s.cliente, s.modelo, s.pedido].join('¦');

  function desenhar() {
    const lista = dados.saldos.filter(filtrar);
    const grupos = new Map();
    lista.forEach(s => {
      const g = logistica ? (s.localizacao && s.localizacao.replace(/[\s\-/]/g, '') ? s.localizacao : 'Sem destino cadastrado') : s.espaco;
      if (!grupos.has(g)) grupos.set(g, []);
      grupos.get(g).push(s);
    });
    const chaves = [...grupos.keys()];
    if (logistica) chaves.sort((a, b) => a.localeCompare(b, 'pt-BR'));
    else { const ordem = dados.espacos.map(e => e.nome); chaves.sort((a, b) => ordem.indexOf(a) - ordem.indexOf(b)); }
    const ocupados = dados.espacos.filter(e => e.saldo > 0).length;
    const totalPecas = dados.saldos.reduce((t, s) => t + s.saldo, 0);

    res.innerHTML = `
      ${avisoOrigem(dados)}
      <div class="exp-cards" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));margin-bottom:12px">
        <div class="card"><div class="muted peq">Peças guardadas</div><div class="exp-big">${num(totalPecas)}</div></div>
        <div class="card"><div class="muted peq">Boxes ocupados</div><div class="exp-big">${ocupados}<span class="muted peq"> de ${dados.espacos.length}</span></div></div>
        <div class="card"><div class="muted peq">Pedidos guardados</div><div class="exp-big">${num(new Set(dados.saldos.map(s => s.pedido)).size)}</div></div>
      </div>
      ${logistica ? '' : `<div class="exp-boxes">${dados.espacos.map(e => `<button class="exp-boxchip ${e.saldo > 0 ? 'cheio' : ''} ${boxSel === e.nome ? 'sel' : ''}" data-box="${h(e.nome)}">
          <b>${h(e.nome)}</b><small>${e.saldo > 0 ? num(e.saldo) : 'vazio'}</small></button>`).join('')}</div>`}
      <div class="filtros" style="margin:10px 0"><label class="campo" style="max-width:360px">Buscar<input id="busca" value="${h(buscaTxt)}" placeholder="cliente, modelo, pedido ou box"></label>
        ${(() => { // total de peças completas guardadas (respeita o box escolhido e a busca)
          const comp = dados.saldos.filter(x => ehCompleto(x) && (!boxSel || x.espaco === boxSel) && (!busca || [x.cliente, x.modelo, x.espaco, x.localizacao, String(x.pedido)]
            .some(v => String(v || '').toLowerCase().includes(busca))));
          const pecas = comp.reduce((t, x) => t + (x.saldo > 0 ? x.saldo : 0), 0);
          return `<button class="btn ${soCompletos ? 'pri' : ''} exp-btn-comp" data-completos>✅ Só completos
            <span class="exp-btn-num">${num(pecas)} peças · ${comp.length} pedido(s)</span></button>`; })()}
        ${boxSel ? `<button class="btn" data-box="">Mostrar todos os boxes</button>` : ''}</div>
      ${chaves.length ? chaves.map(g => { const it = grupos.get(g); const pecas = it.reduce((t, s) => t + s.saldo, 0); const vol = it.reduce((t, s) => t + (s.volume || 0), 0);
        return `<section class="exp-grupo"><h2>${logistica ? '🚚 ' : '📦 '}${h(g)} <span class="muted peq">${num(pecas)} peças${logistica ? ` · ${num(vol)} volumes · ${it.length} pedido(s)` : ''}</span></h2>
          <div class="exp-saldos">${it.sort((a, b) => logistica ? a.espaco.localeCompare(b.espaco, 'pt-BR', { numeric: true }) : 0).map(card).join('')}</div></section>`; }).join('')
        : '<div class="card vazio">Nada guardado com esse filtro.</div>'}`;
    const inp = res.querySelector('#busca');
    inp.oninput = () => { buscaTxt = inp.value; busca = inp.value.trim().toLowerCase(); const pos = inp.selectionStart; desenhar(); const n = res.querySelector('#busca'); n.focus(); n.setSelectionRange(pos, pos); };
  }

  el.querySelector('#arm').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !dados) return;
    if (b.dataset.completos !== undefined) { soCompletos = !soCompletos; desenhar(); return; }
    if (b.dataset.box !== undefined) { boxSel = boxSel === b.dataset.box ? '' : b.dataset.box; desenhar(); return; }
    if (b.dataset.hist) { abrirHistorico(+b.dataset.hist); return; }
    if (b.dataset.puxar !== undefined) { puxarAppSheet(b, carregar); return; }
    if (b.dataset.completo) {
      b.disabled = true;
      rpc(db, 'noite_encanto_exp_pedido_completo', { p_pedido: +b.dataset.completo })
        .then(() => { toast(`Pedido ${num(+b.dataset.completo)} marcado como COMPLETO.`, 'ok'); enviarAoAppSheet(); carregar(); })
        .catch(e => { toast(msgErro(e), 'erro'); b.disabled = false; });
      return;
    }
    if (b.dataset.novo) abrirMovimento({ movimento: b.dataset.novo, espaco: boxSel || '' }, contexto(), carregar);
    if (b.dataset.acao) {
      const s = dados.saldos.find(x => chave(x) === b.dataset.k); if (!s) return;
      const base = { movimento: b.dataset.acao, espaco: s.espaco, cliente: s.cliente, modelo: s.modelo, pedido: s.pedido, localizacao: s.localizacao,
        situacao: s.situacao || 'EM SEPARAÇÃO', volume: s.volume };
      if (b.dataset.acao === 'SAÍDA') Object.assign(base, { p: s.p, m: s.m, g: s.g, gg: s.gg, situacao: 'COMPLETO' });
      abrirMovimento(base, contexto(), carregar);
    }
  });

  await carregar();
}
