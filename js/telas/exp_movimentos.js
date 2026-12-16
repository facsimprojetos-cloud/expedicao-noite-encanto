// Movimentos — todas as entradas e saídas (histórico do AppSheet + o que for lançado aqui).
import { db, ctx } from '../app.js';
import { h, num, toast, rpc, msgErro, baixarCSV, dataHora } from '../util.js';
import { somaDias } from '../matriz.js';
import { hojeSP, carregando, caixaErro } from '../exp.js';
import { podeLancar, botaoPuxar, puxarAppSheet, enviarAoAppSheet, abrirMovimento, avisoOrigem, grade, abrirHistorico } from '../armazem.js';

export async function render(el, _preset, ativa) {
  const hoje = hojeSP(), ger = ctx.exp.perfil === 'gerente';
  let de = somaDias(hoje, -6), ate = hoje, busca = '', lista = [], arm = null, cfg = null, confirmar = '';
  el.innerHTML = `<div id="movs">
    <div class="cab"><div><h1>Movimentos</h1><p>Entradas e saídas de mercadoria nos boxes</p></div>
      <div class="acoes"><span id="acoes-mov" style="display:contents"></span><button class="btn" id="csv">⬇️ Exportar CSV</button></div></div>
    <form class="card filtros" id="f-filtro">
      <label class="campo">De<input type="date" name="de" value="${de}"></label>
      <label class="campo">Até<input type="date" name="ate" value="${ate}"></label>
      <label class="campo" style="max-width:320px">Buscar (ignora as datas)<input name="busca" placeholder="cliente, modelo, pedido ou box"></label>
      <button class="btn pri">Filtrar</button>
    </form>
    <div id="res">${carregando}</div></div>`;
  const res = el.querySelector('#res'), raiz = el.querySelector('#movs');

  async function carregar() {
    try {
      [lista, arm, cfg] = await Promise.all([rpc(db, 'noite_encanto_exp_movimentos', { p_de: de, p_ate: ate, p_busca: busca }),
        arm ? Promise.resolve(arm) : rpc(db, 'noite_encanto_exp_armazem'), cfg ? Promise.resolve(cfg) : rpc(db, 'noite_encanto_exp_config')]);
    } catch (e) { if (ativa()) res.innerHTML = caixaErro(msgErro(e)); return; }
    if (!ativa()) return;
    raiz.querySelector('#acoes-mov').innerHTML = botaoPuxar(arm.origem);
    desenhar();
  }

  // editar lançamento já feito: só quem pode retornar pedido (com motivo). Apagar segue a regra de antes.
  const podeEditar = () => podeLancar(arm.origem) && !!ctx.exp.pode_retornar;
  const podeMexer = (m) => podeLancar(arm.origem) && (ger || (m.operador_id === ctx.exp.operador_id && m.data_hora.slice(0, 10) >= somaDias(hoje, -1)));

  function desenhar() {
    const ent = lista.filter(m => m.movimento === 'ENTRADA').reduce((t, m) => t + m.qtd, 0);
    const sai = lista.filter(m => m.movimento === 'SAÍDA').reduce((t, m) => t + m.qtd, 0);
    res.innerHTML = `
      ${avisoOrigem(arm)}
      <p class="peq"><b>${num(lista.length)}</b> lançamentos${lista.length === 500 ? ' (mostrando os 500 mais recentes)' : ''} ·
        entradas <b>${num(ent)}</b> peças · saídas <b>${num(sai)}</b> peças</p>
      <div class="tabela-wrap"><table><thead><tr><th>Data</th><th>Mov.</th><th>Box</th><th>Cliente</th><th>Modelo</th><th class="n">Pedido</th>
        <th>Grade</th><th class="n">Qtd</th><th class="n">Vol.</th><th>Situação</th><th>Responsável</th><th></th></tr></thead><tbody>
      ${lista.map(m => `<tr>
        <td class="peq">${h(dataHora(m.data_hora))}</td>
        <td><span class="chip ${m.movimento === 'ENTRADA' ? 'info' : 'alerta'}">${m.movimento === 'ENTRADA' ? 'entrada' : 'saída'}</span></td>
        <td class="forte">${h(m.espaco)}</td><td>${h(m.cliente || '')}</td><td>${h(m.modelo || '')}</td>
        <td class="n">${m.pedido ? `<button class="lnk" data-hist="${m.pedido}" title="Histórico do pedido">${num(m.pedido)}</button>` : ''}</td><td class="peq">${grade(m)}</td><td class="n forte">${num(m.qtd)}</td>
        <td class="n">${m.volume ?? ''}</td><td class="peq">${h(m.situacao || '')}${m.editado_em ? `<div><span class="chip alerta" title="${h('Editado em ' + dataHora(m.editado_em) + ' por ' + (m.editado_por || '') + ' — motivo: ' + (m.motivo_edicao || ''))}">✏️ editado</span></div>` : ''}</td><td class="peq">${h(m.responsavel || '')}</td>
        <td class="n">${podeEditar() ? `<button class="btn peq" data-ed="${h(m.id)}">✏️ Editar</button>` : ''}
          ${podeMexer(m) ? `<button class="btn peq perigo" data-del="${h(m.id)}">${confirmar === m.id ? 'Confirmar' : 'Apagar'}</button>` : ''}</td></tr>`).join('')
        || '<tr><td colspan="12" class="muted">Nenhum lançamento.</td></tr>'}
      </tbody></table></div>`;
  }

  raiz.addEventListener('submit', (e) => {
    e.preventDefault(); const f = e.target;
    de = f.de.value || de; ate = f.ate.value || ate; busca = f.busca.value.trim(); confirmar = ''; res.innerHTML = carregando; carregar();
  });
  raiz.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'csv') {
      baixarCSV(`movimentos_${de}_a_${ate}.csv`, [
        { titulo: 'Data', valor: m => dataHora(m.data_hora) }, { titulo: 'Movimento', campo: 'movimento' }, { titulo: 'Box', campo: 'espaco' },
        { titulo: 'Cliente', campo: 'cliente' }, { titulo: 'Modelo', campo: 'modelo' }, { titulo: 'Pedido', campo: 'pedido' },
        { titulo: 'P', campo: 'p' }, { titulo: 'M (48)', campo: 'm' }, { titulo: 'G (50)', campo: 'g' }, { titulo: 'GG (52)', campo: 'gg' },
        { titulo: 'Qtd', campo: 'qtd' }, { titulo: 'Volume', campo: 'volume' }, { titulo: 'Localização', campo: 'localizacao' },
        { titulo: 'Situação', campo: 'situacao' }, { titulo: 'Observação', campo: 'observacao' }, { titulo: 'Responsável', campo: 'responsavel' }], lista);
      return;
    }
    if (b.dataset.hist) { abrirHistorico(+b.dataset.hist); return; }
    if (b.dataset.puxar !== undefined) { arm = null; puxarAppSheet(b, carregar); return; }
    if (b.dataset.ed) {
      const m = lista.find(x => x.id === b.dataset.ed);
      abrirMovimento({ ...m }, { espacos: arm.espacos.map(x => x.nome), operadores: cfg.operadores }, carregar);
    }
    if (b.dataset.del) {
      if (confirmar !== b.dataset.del) { confirmar = b.dataset.del; desenhar(); return; }
      b.disabled = true;
      try { await rpc(db, 'noite_encanto_exp_movimento_excluir', { p_id: b.dataset.del }); toast('Lançamento apagado.', 'ok'); enviarAoAppSheet(); confirmar = ''; await carregar(); }
      catch (err) { toast(msgErro(err), 'erro'); b.disabled = false; }
    }
  });

  await carregar();
}
