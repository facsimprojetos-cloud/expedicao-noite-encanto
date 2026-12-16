// Armazém da Expedição — formulário de ENTRADA / SAÍDA de mercadoria (o que antes era o "Lançamento" do AppSheet).
import { db, ctx } from './app.js';
import { h, num, toast, rpc, msgErro, modal, data as fData, dataHora } from './util.js';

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
        ${ger ? `<label class="campo" style="max-width:240px">Responsável pela movimentação *<select name="operador_id" required><option value="">— escolha —</option>
          ${ops.map(o => `<option value="${o.id}" ${o.id === d.operador_id ? 'selected' : ''}>${h(o.nome)}</option>`).join('')}</select></label>` : ''}
      </div>
      ${d.id ? `<div class="aviso-box" style="margin:6px 0">
          <b>✏️ Editando um lançamento já feito</b> (${h(dataHora(d.data_hora))}).
          ${d.editado_em ? `<div class="peq">Última edição: ${h(dataHora(d.editado_em))} por ${h(d.editado_por || '')} · motivo: ${h(d.motivo_edicao || '')}</div>` : ''}
          <label class="campo" style="margin-top:6px">Motivo da edição *<input name="motivo_edicao" required maxlength="200" placeholder="Ex.: quantidade digitada errada"></label></div>` : ''}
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
    if (f.operador_id && !f.operador_id.value) return toast('Escolha o responsável pela movimentação.', 'erro');
    if (f.motivo_edicao && !f.motivo_edicao.value.trim()) { toast('Informe o motivo da edição.', 'erro'); return f.motivo_edicao.focus(); }
    const bt = f.querySelector('#mov-salvar'); bt.disabled = true;
    const dados = Object.fromEntries(new FormData(f));
    dados.movimento = mov;
    dados.pedido = String(dados.pedido || '').replace(/\D/g, '');
    try {
      const r = await rpc(db, 'noite_encanto_exp_movimento_salvar', { p_id: d.id || null, p_dados: dados });
      fechar(); toast((mov === 'SAÍDA' ? 'Saída lançada.' : 'Entrada lançada.') + (origemAtual === 'ambos' ? ' Enviando para o AppSheet…' : ''), 'ok');
      enviarAoAppSheet();
      // bateu a quantidade do pedido? pergunta se quer marcar como COMPLETO
      if (r && r.movimento === 'ENTRADA' && r.pedido && r.qtd_pedido && r.entradas >= r.qtd_pedido && r.situacao !== 'COMPLETO') {
        perguntarCompleto(r, aoSalvar);
      } else { aoSalvar && aoSalvar(); }
    } catch (err) { toast(msgErro(err), 'erro'); bt.disabled = false; }
  };
}

const quando = (a) => a.atualizado ? ' (última alteração recebida ' + new Date(a.atualizado).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ')' : '';
export const podeLancar = (origem) => origem === 'app' || origem === 'ambos';
// Modo atual (planilha / ambos / app), lembrado pela última tela que mostrou o aviso.
let origemAtual = '';
// No modo "os dois": manda já para a planilha do AppSheet (sem esperar o minuto do script). Roda em segundo plano.
export function enviarAoAppSheet() {
  if (origemAtual !== 'ambos') return;
  db.functions.invoke('exp-atualizar-pedidos', { body: { acao: 'appsheet' } })
    .then(({ data }) => { if (data && !data.ok) console.warn('AppSheet:', data.erro); })
    .catch(e => console.warn('AppSheet:', e));
}
export const avisoOrigem = (a) => (origemAtual = a.origem, a.origem === 'planilha')
  ? `<div class="aviso-box">As entradas e saídas ainda são lançadas no <b>AppSheet</b>. Aqui é um espelho que atualiza a cada minuto${quando(a)}.
     ${ctx.exp.perfil === 'gerente' ? 'Para passar a lançar por aqui, use <a href="#/cadastros">Cadastros e acessos</a>.' : ''}</div>`
  : a.origem === 'ambos'
  ? `<div class="aviso-box">Os lançamentos podem ser feitos <b>aqui ou no AppSheet</b> — mas <b>cada movimento em um lugar só</b>.
     O que é lançado, alterado ou apagado aqui vai na hora para a planilha do AppSheet (no AppSheet, toque em sincronizar para ver);
     o que é feito lá chega aqui em até 1 minuto${quando(a)}. Use <b>🔄 Puxar do AppSheet agora</b> para trazer na hora.</div>`
  : '';

export const botaoPuxar = (origem) => origem === 'app' ? '' : '<button class="btn" data-puxar>🔄 Puxar do AppSheet agora</button>';

// Botão "Puxar do AppSheet agora": aciona o script da planilha (envia o que foi lançado aqui e traz o que foi lançado lá).
export async function puxarAppSheet(botao, depois) {
  const txt = botao.textContent; botao.disabled = true; botao.textContent = 'Puxando… (uns 20 segundos)';
  try {
    const { data, error } = await db.functions.invoke('exp-atualizar-pedidos', { body: { acao: 'appsheet' } });
    if (error) throw error;
    if (!data || !data.ok) throw new Error((data && data.erro) || 'Não foi possível falar com o AppSheet');
    toast(`Pronto: ${num(data.recebidos)} lançamento(s) novo(s) ou alterado(s) do AppSheet` + (data.enviados ? `, ${num(data.enviados)} enviado(s) daqui para lá.` : '.'), 'ok');
  } catch (e) { toast(msgErro(e), 'erro'); }
  botao.disabled = false; botao.textContent = txt;
  depois && await depois();
}

function perguntarCompleto(r, aoSalvar) {
  const fechar = modal({ titulo: `Pedido ${num(r.pedido)} completou`, corpo: `
    <p>Já entraram <b>${num(r.entradas)}</b> de <b>${num(r.qtd_pedido)}</b> peças deste pedido.</p>
    <p>Quer marcar o pedido como <b>COMPLETO</b>?</p>
    <div class="acoes" style="justify-content:flex-end"><button class="btn" data-nao>Ainda não</button><button class="btn pri" data-sim>Marcar como COMPLETO</button></div>` });
  const raiz = document.getElementById('modal-raiz');
  const fim = () => { fechar(); aoSalvar && aoSalvar(); };
  raiz.querySelector('[data-nao]').onclick = fim;
  raiz.querySelector('[data-sim]').onclick = async (e) => {
    e.target.disabled = true;
    try { await rpc(db, 'noite_encanto_exp_movimento_situacao', { p_id: r.id, p_situacao: 'COMPLETO' }); toast(`Pedido ${num(r.pedido)} marcado como COMPLETO.`, 'ok'); enviarAoAppSheet(); }
    catch (err) { toast(msgErro(err), 'erro'); }
    fim();
  };
}

// Histórico completo de um pedido: lançamentos e o registro de quem criou, alterou ou apagou cada um
const CAMPOS = [['movimento', 'movimento'], ['espaco', 'box'], ['p', 'P'], ['m', 'M'], ['g', 'G'], ['gg', 'GG'], ['qtd', 'qtd'],
  ['volume', 'volumes'], ['situacao', 'situação'], ['responsavel', 'responsável'], ['pedido', 'pedido'], ['cliente', 'cliente'],
  ['modelo', 'modelo'], ['localizacao', 'destino'], ['observacao', 'observação']];
const resumo = (x) => x ? `${x.movimento === 'SAÍDA' ? 'saída' : 'entrada'} · box ${h(x.espaco)} · ${num(x.qtd)} peças${grade(x) ? ' (' + grade(x) + ')' : ''}${x.situacao ? ' · ' + h(x.situacao) : ''}${x.responsavel ? ' · ' + h(x.responsavel) : ''}` : '';

export async function abrirHistorico(pedido) {
  modal({ titulo: `Histórico do pedido ${num(pedido)}`, largo: true, corpo: '<div class="vazio"><div class="spinner" style="margin:auto"></div></div>' });
  const corpo = () => document.querySelector('#modal-raiz .modal-corpo');
  let d;
  try { d = await rpc(db, 'noite_encanto_exp_pedido_historico', { p_pedido: pedido }); }
  catch (e) { if (corpo()) corpo().innerHTML = `<div class="erro-box">${h(msgErro(e))}</div>`; return; }
  if (!corpo()) return;
  const ent = d.movimentos.filter(m => m.movimento === 'ENTRADA').reduce((t, m) => t + m.qtd, 0);
  const sai = d.movimentos.filter(m => m.movimento === 'SAÍDA').reduce((t, m) => t + m.qtd, 0);
  const p = d.pedido || {};
  corpo().innerHTML = `
    <div class="exp-cards" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr))">
      <div class="card"><div class="muted peq">Pedido</div><b>${num(p.qtd)}</b> peças<div class="peq">${h(p.cliente || '')} · ${h(p.produto || '')}</div></div>
      <div class="card"><div class="muted peq">Entrou</div><b>${num(ent)}</b></div>
      <div class="card"><div class="muted peq">Saiu</div><b>${num(sai)}</b></div>
      <div class="card"><div class="muted peq">No armazém</div><b>${num(ent - sai)}</b></div>
    </div>
    <p class="peq">Previsão ${h(fData(p.previsao))} · ${p.embalado ? 'embalado' : 'não embalado'} · ${p.entrega ? 'entregue em ' + h(fData(p.entrega)) : 'não entregue'}</p>
    ${(d.retornos || []).length ? `<div class="aviso-box"><b>↩️ Pedido retornado</b>${d.retornos.map(r => `<div class="peq">${h(dataHora(r.em))} · por <b>${h(r.feito_por)}</b>
        · ${num(r.lancamentos)} lançamento(s) apagado(s) (${num(r.pecas_entradas || 0)} peças tinham entrado) · motivo: ${h(r.motivo)}</div>`).join('')}</div>` : ''}
    ${ctx.exp.pode_retornar && d.movimentos.length ? `<div class="acoes" style="justify-content:flex-end;margin:6px 0"><button class="btn perigo peq" id="retornar">↩️ Retornar pedido (cliente devolveu)</button></div>
      <form id="f-retorno" class="card" hidden style="border-color:var(--erro)">
        <p class="peq" style="margin-top:0"><b>Retornar o pedido ${num(pedido)}</b>: apaga as <b>${num(d.movimentos.length)}</b> entradas e saídas dele aqui e no AppSheet,
          e ele volta para <b>Pedidos a separar</b> como se fosse começar de novo. O que foi apagado fica guardado neste histórico.</p>
        <label class="campo">Motivo do retorno *<input name="motivo" required maxlength="200" placeholder="Ex.: cliente devolveu para trocar as cores"></label>
        <label class="campo">Para confirmar, digite o número do pedido<input name="conf" inputmode="numeric" required autocomplete="off"></label>
        <div class="acoes" style="justify-content:flex-end;margin-top:8px"><button type="button" class="btn" id="cancelar-ret">Cancelar</button><button class="btn perigo">Apagar histórico e retornar</button></div>
      </form>` : ''}
    <h3>Lançamentos</h3>
    <div class="tabela-wrap"><table><thead><tr><th>Data</th><th>Mov.</th><th>Box</th><th>Grade</th><th class="n">Qtd</th><th class="n">Vol.</th><th>Situação</th><th>Responsável</th><th>Registrado por</th></tr></thead><tbody>
      ${d.movimentos.map(m => `<tr><td class="peq">${h(dataHora(m.data_hora))}</td><td>${m.movimento === 'ENTRADA' ? 'entrada' : 'saída'}</td><td>${h(m.espaco)}</td>
        <td class="peq">${grade(m)}</td><td class="n forte">${num(m.qtd)}</td><td class="n">${m.volume ?? ''}</td><td class="peq">${h(m.situacao || '')}</td>
        <td class="peq">${h(m.responsavel || '')}</td><td class="peq">${m.origem === 'planilha' ? 'AppSheet' : h(m.criado_por || '')}</td></tr>`).join('')
        || '<tr><td colspan="9" class="muted">Nenhum lançamento.</td></tr>'}</tbody></table></div>
    <h3>Registro de alterações</h3>
    ${d.registro.length ? `<ul class="exp-log">${d.registro.map(l => {
      let det = '';
      if (l.acao === 'alterado') det = CAMPOS.filter(([k]) => String(l.antes?.[k] ?? '') !== String(l.depois?.[k] ?? ''))
        .map(([k, n]) => `${n}: <s>${h(l.antes?.[k] ?? '—')}</s> → <b>${h(l.depois?.[k] ?? '—')}</b>`).join(' · ');
      else det = resumo(l.acao === 'apagado' ? l.antes : l.depois);
      if (l.acao === 'alterado' && l.depois?.editado_em && l.depois.editado_em !== l.antes?.editado_em)
        det += `<div>✏️ <b>Edição</b> em ${h(dataHora(l.depois.editado_em))} · motivo: <b>${h(l.depois.motivo_edicao || '')}</b></div>`;
      return `<li><span class="muted peq">${h(dataHora(l.em))}</span> <b>${h(l.nome || l.feito_por)}</b>
        <span class="chip ${l.acao === 'apagado' ? 'erro' : l.acao === 'alterado' ? 'alerta' : 'info'}">${l.acao}</span><div class="peq">${det}</div></li>`; }).join('')}</ul>`
      : '<p class="muted peq">Nenhuma alteração registrada. O registro vale para tudo o que for lançado, alterado ou apagado a partir de 11/12/2026.</p>'}`;
  const bt = corpo().querySelector('#retornar'), f = corpo().querySelector('#f-retorno');
  if (!bt) return;
  bt.onclick = () => { f.hidden = false; bt.hidden = true; f.motivo.focus(); };
  corpo().querySelector('#cancelar-ret').onclick = () => { f.hidden = true; bt.hidden = false; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (String(f.conf.value).replace(/\D/g, '') !== String(pedido)) { toast('O número digitado não é o deste pedido.', 'erro'); return f.conf.focus(); }
    const b = f.querySelector('.perigo'); b.disabled = true;
    try {
      const r = await rpc(db, 'noite_encanto_exp_pedido_retornar', { p_pedido: pedido, p_motivo: f.motivo.value });
      toast(`Pedido ${num(pedido)} retornado: ${num(r.apagados)} lançamento(s) apagado(s). Ele voltou para Pedidos a separar.`, 'ok');
      enviarAoAppSheet();
      document.querySelector('#modal-raiz [data-fechar], #modal-raiz .modal-fechar')?.click();
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (err) { toast(msgErro(err), 'erro'); b.disabled = false; }
  };
}
