// Armazém da Expedição — formulário de ENTRADA / SAÍDA de mercadoria (o que antes era o "Lançamento" do AppSheet).
import { db, ctx } from './app.js';
import { h, num, toast, rpc, msgErro, modal, data as fData } from './util.js';

export const TAMANHOS = [['p', 'P'], ['m', 'M (48)'], ['g', 'G (50)'], ['gg', 'GG (52)']];
export const SITUACOES = ['EM SEPARAÇÃO', 'COMPLETO'];

export const grade = (x) => TAMANHOS.map(([k, n]) => (Number(x[k]) || 0) ? `${n.split(' ')[0]} ${num(x[k])}` : '').filter(Boolean).join(' · ');

/**
 * Abre o lançamento de entrada/saída.
 * base: { id?, movimento, pedido, espaco, cliente, modelo, localizacao, previsao, situacao, volume, p, m, g, gg, observacao, operador_id }
 * contexto: { espacos: [nomes], operadores: [{id,nome}] }
 */
export function abrirMovimento(base, contexto, aoSalvar) {
  const ger = ctx.exp.perfil === 'gerente';
  const d = { movimento: 'ENTRADA', volume: 3, situacao: 'EM SEPARAÇÃO', ...base };
  const espacos = contexto.espacos || [];
  const ops = (contexto.operadores || []).filter(o => o.ativo !== false);
  const fechar = modal({ titulo: d.id ? 'Alterar lançamento' : (d.movimento === 'SAÍDA' ? 'Saída de mercadoria' : 'Entrada de mercadoria'), largo: true, corpo: `
    <form id="f-mov" class="grade exp-mov" autocomplete="off">
      <div class="abas exp-movtipo" role="group" aria-label="Movimento">
        <button type="button" data-mv="ENTRADA" class="${d.movimento === 'ENTRADA' ? 'ativo' : ''}">⬇️ Entrada</button>
        <button type="button" data-mv="SAÍDA" class="${d.movimento === 'SAÍDA' ? 'ativo' : ''}">⬆️ Saída</button>
      </div>
      <div class="exp-movlinha">
        <label class="campo" style="max-width:150px">Pedido<input name="pedido" inputmode="numeric" value="${h(d.pedido ?? '')}" placeholder="Nº"></label>
        <label class="campo" style="max-width:150px">Box<select name="espaco" required><option value="">—</option>
          ${espacos.map(e => `<option ${e === d.espaco ? 'selected' : ''}>${h(e)}</option>`).join('')}
          ${d.espaco && !espacos.includes(d.espaco) ? `<option selected>${h(d.espaco)}</option>` : ''}</select></label>
        <label class="campo" style="max-width:120px">Volumes<input name="volume" inputmode="numeric" value="${h(d.volume ?? '')}"></label>
      </div>
      <div id="mov-pedido" class="muted peq"></div>
      <div class="exp-movlinha">
        <label class="campo">Cliente<input name="cliente" value="${h(d.cliente || '')}" maxlength="120"></label>
        <label class="campo">Modelo<input name="modelo" value="${h(d.modelo || '')}" maxlength="120"></label>
      </div>
      <div class="exp-grade">
        ${TAMANHOS.map(([k, n]) => `<label class="campo">${n}<input name="${k}" inputmode="numeric" value="${Number(d[k]) || ''}" placeholder="0"></label>`).join('')}
        <div class="exp-total"><small>Total</small><b id="mov-total">0</b></div>
      </div>
      <div class="exp-movlinha">
        <label class="campo">Situação<select name="situacao">${SITUACOES.map(s => `<option ${s === d.situacao ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        <label class="campo">Localização (destino)<input name="localizacao" value="${h(d.localizacao || '')}" maxlength="160"></label>
      </div>
      <div class="exp-movlinha">
        <label class="campo">Observação<input name="observacao" value="${h(d.observacao || '')}" maxlength="200"></label>
        ${ger ? `<label class="campo" style="max-width:200px">Responsável<select name="operador_id"><option value="">—</option>
          ${ops.map(o => `<option value="${o.id}" ${o.id === d.operador_id ? 'selected' : ''}>${h(o.nome)}</option>`).join('')}</select></label>` : ''}
      </div>
      <input type="hidden" name="previsao" value="${h(d.previsao || '')}">
      <div class="acoes" style="justify-content:flex-end"><button type="button" class="btn" data-cancelar>Cancelar</button>
        <button class="btn pri" id="mov-salvar">Salvar ${d.movimento === 'SAÍDA' ? 'saída' : 'entrada'}</button></div>
    </form>` });

  const f = document.getElementById('f-mov');
  let mov = d.movimento;
  const total = () => { const t = TAMANHOS.reduce((s, [k]) => s + (parseInt(f[k].value, 10) || 0), 0); f.querySelector('#mov-total').textContent = num(t); return t; };
  total();
  f.addEventListener('input', (e) => { if (TAMANHOS.some(([k]) => e.target.name === k)) total(); });
  f.querySelector('[data-cancelar]').onclick = fechar;
  f.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => {
    mov = b.dataset.mv;
    f.querySelectorAll('[data-mv]').forEach(x => x.classList.toggle('ativo', x === b));
    f.querySelector('#mov-salvar').textContent = 'Salvar ' + (mov === 'SAÍDA' ? 'saída' : 'entrada');
  });

  // ao informar o pedido, puxa cliente, modelo, destino e onde ele já está guardado
  const info = f.querySelector('#mov-pedido');
  async function buscarPedido(preencher) {
    const n = parseInt(String(f.pedido.value).replace(/\D/g, ''), 10);
    if (!n) { info.innerHTML = ''; return; }
    info.textContent = 'Buscando pedido…';
    try {
      const p = await rpc(db, 'noite_encanto_exp_pedido', { p_numero: n });
      if (!p) { info.innerHTML = '<span class="txt-erro">Pedido não encontrado na planilha de pedidos.</span>'; return; }
      if (preencher) {
        if (!f.cliente.value) f.cliente.value = p.cliente || '';
        if (!f.modelo.value) f.modelo.value = p.produto || '';
        if (!f.localizacao.value && p.localizacao) f.localizacao.value = p.localizacao;
      }
      f.previsao.value = p.previsao || '';
      const onde = (p.saldos || []).map(s => `${h(s.espaco)}: ${num(s.saldo)}`).join(', ');
      info.innerHTML = `Pedido ${num(p.qtd)} peças · previsão ${h(fData(p.previsao))}${p.entrega ? ' · entregue ' + h(fData(p.entrega)) : ''}
        · <b>${onde ? 'no armazém: ' + onde : 'nada no armazém ainda'}</b>`;
    } catch (e) { info.textContent = msgErro(e); }
  }
  f.pedido.addEventListener('change', () => buscarPedido(true));
  if (d.pedido) buscarPedido(false);

  f.onsubmit = async (e) => {
    e.preventDefault();
    if (!total()) return toast('Informe a quantidade de pelo menos um tamanho.', 'erro');
    if (!f.espaco.value) return toast('Escolha o box.', 'erro');
    const bt = f.querySelector('#mov-salvar'); bt.disabled = true;
    const dados = Object.fromEntries(new FormData(f));
    dados.movimento = mov;
    dados.pedido = String(dados.pedido || '').replace(/\D/g, '');
    try {
      await rpc(db, 'noite_encanto_exp_movimento_salvar', { p_id: d.id || null, p_dados: dados });
      fechar(); toast(mov === 'SAÍDA' ? 'Saída lançada.' : 'Entrada lançada.', 'ok');
      aoSalvar && aoSalvar();
    } catch (err) { toast(msgErro(err), 'erro'); bt.disabled = false; }
  };
}

export const avisoOrigem = (a) => a.origem === 'planilha'
  ? `<div class="aviso-box">As entradas e saídas ainda são lançadas no <b>AppSheet</b>. Aqui é um espelho que atualiza a cada 5 minutos
     ${a.atualizado ? '(última alteração recebida ' + new Date(a.atualizado).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ')' : ''}.
     ${ctx.exp.perfil === 'gerente' ? 'Para passar a lançar por aqui, use <a href="#/cadastros">Cadastros e acessos</a>.' : ''}</div>`
  : '';
