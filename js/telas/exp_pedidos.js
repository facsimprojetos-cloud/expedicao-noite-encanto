// Pedidos a separar — vêm direto da planilha de pedidos da Noite Encanto (já sincronizada no Supabase).
// Some daqui quando o pedido está COMPLETO, embalado e com data de entrega (a mesma regra do "Liberado" do AppSheet).
import { db } from '../app.js';
import { h, num, rpc, msgErro, toast, data as fData, dataHora } from '../util.js';
import { hojeSP, carregando, caixaErro } from '../exp.js';
import { podeLancar, abrirMovimento, avisoOrigem, abrirHistorico } from '../armazem.js';

export async function render(el, _preset, ativa) {
  let lista = [], arm = null, cfg = null, status = null, busca = '', buscaTxt = '', filtro = 'todos', atualizando = false;
  el.innerHTML = `<div id="ped">
    <div class="cab"><div><h1>Pedidos a separar</h1><p>Pedidos ainda não liberados (sem estar completo, embalado e entregue), por previsão de entrega</p></div></div>
    <div id="res">${carregando}</div></div>`;
  const res = el.querySelector('#res');

  async function carregar() {
    try { [lista, arm, cfg, status] = await Promise.all([rpc(db, 'noite_encanto_exp_pedidos'), rpc(db, 'noite_encanto_exp_armazem'),
      rpc(db, 'noite_encanto_exp_config'), rpc(db, 'noite_encanto_exp_pedidos_status')]); }
    catch (e) { if (ativa()) res.innerHTML = caixaErro(msgErro(e)); return; }
    if (ativa()) desenhar();
  }

  function desenhar() {
    const hoje = hojeSP();
    const filtrados = lista.filter(p => (!busca || [p.cliente, p.produto, String(p.pedido), p.localizacao].some(v => String(v || '').toLowerCase().includes(busca)))
      && (filtro === 'todos' || (filtro === 'atrasados' && p.previsao < hoje) || (filtro === 'armazem' && p.no_armazem > 0) || (filtro === 'sem' && !p.entradas)
      || (filtro === 'completos' && (p.situacao === 'COMPLETO' || (p.qtd > 0 && p.entradas >= p.qtd)))));
    const atras = lista.filter(p => p.previsao < hoje).length;
    res.innerHTML = `
      ${avisoOrigem(arm)}
      <div class="card exp-atualiza"><div><b>Planilha principal de pedidos</b>
        <div class="muted peq">${status ? 'Última atualização: ' + h(dataHora(status.em)) + (status.origem === 'agendada' ? ' (automática, de hora em hora)' : '') : 'Sem informação de atualização'}.
        Embalado e entrega são marcados lá.</div></div>
        <button class="btn pri" id="atualizar" ${atualizando ? 'disabled' : ''}>${atualizando ? 'Atualizando… (uns 15 segundos)' : '🔄 Atualizar pedidos agora'}</button></div>
      <div class="filtros" style="margin-bottom:10px">
        <label class="campo" style="max-width:340px">Buscar<input id="busca" value="${h(buscaTxt)}" placeholder="cliente, modelo, pedido ou destino"></label>
        <div class="abas" style="margin:0">${[['todos', `Todos (${lista.length})`], ['atrasados', `Previsão vencida (${atras})`], ['armazem', 'Com peças no armazém'], ['sem', 'Sem nenhuma entrada'], ['completos', '✅ Completos']]
          .map(([k, n]) => `<button data-f="${k}" class="${filtro === k ? 'ativo' : ''}">${n}</button>`).join('')}</div>
      </div>
      <div class="tabela-wrap"><table class="exp-ped"><thead><tr><th>Previsão</th><th class="n">Pedido</th><th>Cliente</th><th>Modelo</th>
        <th class="n">Qtd</th><th class="n">Entrou</th><th class="n">No armazém</th><th>Situação</th><th></th></tr></thead><tbody>
      ${filtrados.slice(0, 400).map(p => { const pct = p.qtd ? Math.min(100, Math.round(p.entradas / p.qtd * 100)) : 0;
        const completo = p.situacao === 'COMPLETO' || (p.qtd > 0 && p.entradas >= p.qtd);
        return `<tr class="${p.entrega ? 'exp-entregue' : completo ? 'exp-completo' : ''}">
        <td class="${p.previsao < hoje ? 'txt-erro forte' : ''}">${h(fData(p.previsao))}</td>
        <td class="n">${num(p.pedido)}</td>
        <td>${h(p.cliente)}${p.localizacao && p.localizacao.replace(/[\s\-/]/g, '') ? `<div class="muted peq">${h(p.localizacao)}</div>` : ''}</td>
        <td>${h(p.produto)}</td>
        <td class="n">${num(p.qtd)}</td>
        <td class="n">${num(p.entradas)}<div class="exp-bar" style="height:5px;margin-top:3px"><b style="width:${pct}%"></b></div></td>
        <td class="n">${p.no_armazem ? `<b>${num(p.no_armazem)}</b><div class="muted peq">${h(p.espacos || '')}</div>` : '<span class="muted">–</span>'}</td>
        <td>${p.situacao ? `<span class="chip ${p.situacao === 'COMPLETO' ? 'ok' : 'alerta'}">${h(p.situacao)}</span>` : '<span class="muted peq">sem movimento</span>'}
          ${p.embalado ? '<span class="chip info">embalado</span>' : ''}${p.entrega ? `<span class="chip">entregue ${h(fData(p.entrega))}</span>` : ''}</td>
        <td class="n">${podeLancar(arm.origem) ? `<button class="btn peq pri" data-sep="${p.pedido}">Separar</button>` : ''}
          ${p.entradas ? `<button class="btn peq" data-hist="${p.pedido}">📜</button>` : ''}</td></tr>`; }).join('')
        || '<tr><td colspan="9" class="muted">Nenhum pedido com esse filtro.</td></tr>'}
      </tbody></table></div>
      ${filtrados.length > 400 ? '<p class="muted peq">Mostrando os 400 primeiros. Use a busca para achar os outros.</p>' : ''}`;
    const inp = res.querySelector('#busca');
    inp.oninput = () => { buscaTxt = inp.value; busca = inp.value.trim().toLowerCase(); const pos = inp.selectionStart; desenhar(); const n = res.querySelector('#busca'); n.focus(); n.setSelectionRange(pos, pos); };
  }

  el.querySelector('#ped').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.f) { filtro = b.dataset.f; desenhar(); return; }
    if (b.dataset.hist) { abrirHistorico(+b.dataset.hist); return; }
    if (b.id === 'atualizar') { atualizarPedidos(); return; }
    if (b.dataset.sep) {
      const p = lista.find(x => String(x.pedido) === b.dataset.sep);
      abrirMovimento({ movimento: 'ENTRADA', pedido: p.pedido, cliente: p.cliente, modelo: p.produto, localizacao: p.localizacao, previsao: p.previsao },
        { espacos: arm.espacos.map(x => x.nome), operadores: cfg.operadores }, carregar);
    }
  });

  async function atualizarPedidos() {
    atualizando = true; desenhar();
    try {
      const { data, error } = await db.functions.invoke('exp-atualizar-pedidos', { body: {} });
      if (error) throw error;
      if (!data || !data.ok) throw new Error((data && data.erro) || 'Não foi possível atualizar');
      toast('Pedidos atualizados com a planilha principal.', 'ok');
    } catch (e) { toast(msgErro(e), 'erro'); }
    atualizando = false;
    await carregar();
  }

  await carregar();
}
