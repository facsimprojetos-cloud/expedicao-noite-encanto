// Expedição — cronograma do dia: o operador marca o que fez, a quantidade e as pausas.
// A gerência usa a mesma tela para ver (e corrigir) o dia de qualquer operador e de outras datas.
import { db, ctx } from '../app.js';
import { h, num, toast, rpc, msgErro, modal, data as fData, dataHora } from '../util.js';
import { MOTIVOS, hojeSP, mapa, padrao, calcDia, minutosDoDia, medidor, carregando, caixaErro } from '../exp.js';

export async function render(el, _preset, ativa) {
  const ger = ctx.exp.perfil === 'gerente';
  let dataSel = hojeSP(), opSel = ger ? null : ctx.exp.operador_id, cfg = null, dia = null, pausaAberta = null;
  let fila = Promise.resolve();

  el.innerHTML = `
    <div class="cab">
      <div><h1>${ger ? 'Cronograma do dia' : 'Meu dia'}</h1><p>${h(ctx.exp.setor_nome)} · marque o que fez, a quantidade e as pausas</p></div>
      <div class="acoes">${ger ? `<input type="date" class="inp" id="exp-data" value="${dataSel}" aria-label="Data" style="margin:0">` : ''}
        <button class="btn" id="exp-atualizar">↻ Atualizar</button></div>
    </div>
    <div id="res">${carregando}</div>`;
  const res = el.querySelector('#res');
  el.querySelector('#exp-atualizar').onclick = carregar;
  const inpData = el.querySelector('#exp-data');
  if (inpData) inpData.onchange = () => { if (inpData.value) { dataSel = inpData.value; carregar(); } };

  async function carregar() {
    try {
      [cfg, dia] = await Promise.all([rpc(db, 'noite_encanto_exp_config'), rpc(db, 'noite_encanto_exp_dia', { p_data: dataSel })]);
    } catch (e) { if (ativa()) res.innerHTML = caixaErro(msgErro(e)); return; }
    if (!ativa()) return;
    const ativos = cfg.operadores.filter(o => o.ativo);
    if (ger && !ativos.some(o => o.id === opSel)) opSel = ativos[0]?.id ?? null;
    desenhar();
  }

  function desenhar() {
    const M = mapa(cfg), op = M.op[opSel];
    if (!op) { res.innerHTML = `<div class="card vazio">${ger ? 'Cadastre um operador em Cadastros.' : 'Seu acesso não está ligado a um operador ativo. Fale com a gerência.'}</div>`; return; }
    const C = calcDia(dia, opSel, minutosDoDia(cfg, dataSel));
    const porItem = Object.fromEntries(C.L.filter(l => l.item_id).map(l => [l.item_id, l]));
    const blocos = cfg.horarios.map(H => ({ H, itens: H.itens.filter(i => i.operadores.includes(opSel) && M.atv[i.atividade_id]) })).filter(b => b.itens.length);
    const fin = dia.finalizado;
    const finOp = (dia.finalizados_op || []).find(f => f.operador_id === opSel);
    // operador que já finalizou o próprio dia não lança mais; a gerência ainda pode corrigir
    const editar = !fin && (ger || (dataSel === cfg.hoje && !finOp));
    const ativos = cfg.operadores.filter(o => o.ativo);

    res.innerHTML = `
      <div class="exp-opbar">
        ${ger ? `<div class="abas" style="margin:0">${ativos.map(o => `<button data-op="${o.id}" class="${o.id === opSel ? 'ativo' : ''}">${h(o.nome)}</button>`).join('')}</div>`
              : `<div class="forte">${h(op.nome)}</div>`}
        <div class="exp-resumo"><span class="muted peq">${dataSel === cfg.hoje ? 'Produtividade hoje' : 'Produtividade em ' + h(fData(dataSel))}</span>
          <span class="exp-big">${C.pct}%</span></div>
      </div>
      <div class="card" style="padding:10px 16px 4px">${medidor(C.pct, op.meta_pct)}</div>
      ${fin ? `<div class="ok-box"><b>Dia finalizado</b> por ${h(fin.por || '')} em ${h(dataHora(fin.em))}. Os lançamentos estão guardados no histórico${ger ? ' — para corrigir, reabra o dia no final da tela' : ''}.</div>`
            : finOp ? `<div class="ok-box"><b>✅ ${ger ? h(op.nome) + ' finalizou o dia' : 'Você finalizou o seu dia'}</b> em ${h(dataHora(finOp.em))}${finOp.por && ger ? ' (' + h(finOp.por) + ')' : ''}.
                ${ger ? `<button class="btn peq" id="exp-reabrir-op" style="margin-left:8px">Reabrir o dia de ${h(op.nome)}</button>` : 'Para corrigir algo, peça para a gerência reabrir.'}</div>`
            : editar ? '' : '<div class="aviso-box">Dias anteriores só podem ser alterados pela gerência.</div>'}
      ${blocos.length ? '' : '<div class="card vazio">Nenhuma atividade atribuída a este operador. A gerência marca as atividades em “Montar cronograma”.</div>'}
      ${blocos.map(({ H, itens }) => {
        const b = C.porHora[H.hora], P = C.P.filter(p => p.horario_id === H.id);
        return `<section class="exp-blk">
          <div class="exp-tm">${h(H.hora)}<small>${H.janela_min} min</small></div>
          <div class="exp-tarefas">
            ${itens.map(it => tarefa(it, M.atv[it.atividade_id], porItem[it.id] || {}, editar)).join('')}
            ${P.map(p => `<div class="exp-pz"><span><b>Pausa ${p.minutos} min</b> · ${h(p.motivo)}</span>
              ${editar ? `<button class="btn peq" data-dp="${p.id}">remover</button>` : ''}</div>`).join('')}
            ${pausaAberta === H.id ? `<form class="exp-pform" data-ph="${H.id}">
                <select class="inp" name="motivo" aria-label="Motivo">${MOTIVOS.map(m => `<option>${h(m)}</option>`).join('')}</select>
                <input class="inp" name="outro" maxlength="100" placeholder="Descreva o motivo *" aria-label="Descreva o motivo" hidden style="min-width:220px">
                <input class="inp num" name="min" inputmode="numeric" value="10" aria-label="Minutos" style="max-width:80px"> min
                <button class="btn pri">Registrar</button><button type="button" class="btn" data-cp>Cancelar</button></form>` : ''}
            <div class="exp-bfoot">
              <div class="exp-meter">${!b ? '<span class="muted peq">não iniciado</span>' : b.pct == null ? '<span class="muted peq">horário todo em pausa</span>'
                : `<div class="exp-bar exp-bar-marcas"><b class="${b.pct >= op.meta_pct ? 'bate' : ''}" style="width:${Math.min(100, b.pct / 120 * 100)}%"></b>
                    ${[80, 90, 100].map(v => `<span class="exp-m m${v}" style="left:${v / 120 * 100}%"></span>`).join('')}</div><b>${b.pct}%</b>`}</div>
              ${editar ? `<button class="btn peq" data-ap="${H.id}">+ Pausa / intercorrência</button>` : ''}
            </div>
          </div></section>`;
      }).join('')}
      ${!ger && !fin && !finOp && dataSel === cfg.hoje && blocos.length ? `<div class="card exp-fim"><div><h2>Finalizar o meu dia</h2>
        <p class="muted peq">Confira se todas as tarefas estão marcadas. Depois de finalizar você não lança mais hoje.</p></div>
        <button class="btn pri" id="exp-fin-op">✅ Finalizar o meu dia</button></div>` : ''}
      ${ger ? rodape(fin) : ''}`;
  }

  // operador finaliza o próprio dia
  function finalizarMeuDia() {
    const M = mapa(cfg), op = M.op[opSel], c = calcDia(dia, opSel, minutosDoDia(cfg, dataSel));
    const previstas = cfg.horarios.reduce((n, H) => n + H.itens.filter(i => i.operadores.includes(opSel) && M.atv[i.atividade_id]).length, 0);
    const sem = Math.max(0, previstas - c.ok - c.pend);
    const fechar = modal({ titulo: `Finalizar o dia de ${op.nome}`, corpo: `<form id="f-finop">
      <div class="exp-kpis" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px;margin-bottom:10px">
        <div class="card"><small class="muted">Produtividade</small><div class="exp-big">${c.pct}%</div></div>
        <div class="card"><small class="muted">Realizadas</small><div class="exp-big">${c.ok}</div></div>
        <div class="card"><small class="muted">Pendentes</small><div class="exp-big">${c.pend}</div></div>
        <div class="card"><small class="muted">Sem marcar</small><div class="exp-big ${sem ? 'txt-erro' : ''}">${sem}</div></div></div>
      ${sem ? `<div class="aviso-box">Ainda tem <b>${sem}</b> tarefa(s) sem marcar como Realizada ou Pendente.</div>` : ''}
      <p class="peq">Depois de finalizar, <b>você não consegue mais lançar nem registrar pausas hoje</b>. Se precisar corrigir, a gerência reabre.</p>
      <div class="acoes" style="justify-content:flex-end"><button type="button" class="btn" data-cancelar>Voltar</button><button class="btn pri">Finalizar o meu dia</button></div></form>` });
    const f = document.getElementById('f-finop');
    f.querySelector('[data-cancelar]').onclick = fechar;
    f.onsubmit = async (e) => {
      e.preventDefault(); const bt = f.querySelector('.pri'); bt.disabled = true;
      try {
        await fila;
        const r = await rpc(db, 'noite_encanto_exp_finalizar_meu_dia', { p_data: dataSel });
        fechar();
        toast(r.dia_fechado ? 'Dia finalizado. Todos já finalizaram, e o dia foi guardado no histórico.'
          : r.aguarda_gerencia ? 'Dia finalizado. Todos já finalizaram; falta a gerência confirmar a alteração do cronograma.'
          : 'Seu dia foi finalizado. Bom descanso!', 'ok');
        await carregar();
      } catch (err) { toast(msgErro(err), 'erro'); bt.disabled = false; }
    };
  }

  function rodape(fin) {
    if (fin) return `<div class="card exp-fim"><div><h2>Dia finalizado</h2>
      <p class="muted peq">${fin.alteracao === 'mantida' ? 'As alterações do cronograma foram mantidas como novo padrão.' : fin.alteracao === 'desfeita' ? 'As alterações do cronograma foram desfeitas; voltou o cronograma padrão.' : 'O cronograma não tinha alterações.'}</p></div>
      <button class="btn" id="exp-reabrir">Reabrir o dia</button></div>`;
    if (dataSel > cfg.hoje) return '';
    const st = cfg.operadores.filter(o => o.ativo).map(o => { const f = (dia.finalizados_op || []).find(x => x.operador_id === o.id);
      return `<span class="chip ${f ? 'ok' : ''}">${f ? '✅' : '⏳'} ${h(o.nome)}${f ? ' ' + h(dataHora(f.em).slice(-5)) : ''}</span>`; }).join(' ');
    return `<div class="card exp-fim"><div><h2>Finalizar o dia</h2>
      <p class="peq" style="margin:4px 0">Operadores: ${st} <span class="muted">— quando todos finalizarem, o dia fecha sozinho.</span></p>
      <p class="muted peq">Guarda tudo o que foi lançado em ${h(fData(dataSel))} no histórico e trava o dia. No dia seguinte o formulário volta zerado para os operadores.
      ${cfg.padrao_alterado && dataSel === cfg.hoje ? '<br><b class="txt-erro">O cronograma foi alterado hoje</b> — ao finalizar você escolhe se a alteração continua nos próximos dias.' : ''}</p></div>
      <button class="btn pri" id="exp-finalizar">Finalizar o dia</button></div>`;
  }

  function finalizar() {
    const M = mapa(cfg), ops = cfg.operadores.filter(o => o.ativo || dia.lancamentos.some(l => l.operador_id === o.id));
    const perguntar = cfg.padrao_alterado && dataSel === cfg.hoje;
    const linhas = ops.map(o => {
      const c = calcDia(dia, o.id, minutosDoDia(cfg, dataSel));
      const previstas = cfg.horarios.reduce((n, H) => n + H.itens.filter(i => i.operadores.includes(o.id) && M.atv[i.atividade_id]).length, 0);
      const sem = Math.max(0, previstas - c.ok - c.pend);
      return `<tr><td>${h(o.nome)}</td><td class="n"><b>${c.pct}%</b></td><td class="n">${c.ok}</td><td class="n">${c.pend}</td><td class="n">${sem}</td><td class="n">${c.pausaMin} min</td></tr>`;
    }).join('');
    const fechar = modal({ titulo: `Finalizar o dia ${fData(dataSel)}`, corpo: `
      <form id="f-fin" class="grade">
        <div class="tabela-wrap"><table><thead><tr><th>Operador</th><th class="n">Produtivo</th><th class="n">Realizadas</th><th class="n">Pendentes</th><th class="n">Sem registro</th><th class="n">Pausas</th></tr></thead>
          <tbody>${linhas}</tbody></table></div>
        ${perguntar ? `<div class="aviso-box"><b>O cronograma foi alterado hoje.</b> Como fica amanhã?</div>
          <label class="exp-opcao"><input type="radio" name="manter" value="1" required> <span><b>Manter a alteração</b><br><small class="muted">O cronograma de hoje passa a ser o padrão dos próximos dias.</small></span></label>
          <label class="exp-opcao"><input type="radio" name="manter" value="0" required> <span><b>Voltar ao cronograma anterior</b><br><small class="muted">A alteração valeu só para hoje. Amanhã volta o cronograma padrão.</small></span></label>` : ''}
        <p class="muted peq">Depois de finalizado, ninguém lança mais neste dia. Se precisar corrigir algo, use “Reabrir o dia”.</p>
        <div class="acoes" style="justify-content:flex-end"><button type="button" class="btn" data-cancelar>Cancelar</button><button class="btn pri">Finalizar o dia</button></div>
      </form>`, largo: true });
    const f = document.getElementById('f-fin');
    f.querySelector('[data-cancelar]').onclick = fechar;
    f.onsubmit = async (e) => {
      e.preventDefault();
      const bt = f.querySelector('.pri'); bt.disabled = true;
      const manter = perguntar ? f.manter.value === '1' : null;
      try {
        await fila;
        const r = await rpc(db, 'noite_encanto_exp_finalizar_dia', { p_data: dataSel, p_manter_alteracao: manter });
        fechar();
        toast(r.alteracao === 'mantida' ? 'Dia finalizado. A alteração do cronograma virou o novo padrão.'
          : r.alteracao === 'desfeita' ? 'Dia finalizado. Amanhã volta o cronograma padrão.' : 'Dia finalizado e guardado no histórico.', 'ok');
        await carregar();
      } catch (err) { toast(msgErro(err), 'erro'); bt.disabled = false; }
    };
  }

  function tarefa(it, a, l, editar) {
    const dis = editar ? '' : 'disabled';
    const ctl = a.tipo === 'qtd' && a.fonte
      ? `<div class="exp-auto" title="Soma das entradas lançadas no Armazém neste horário"><b>${num(l.quantidade || 0)}</b> ${h(a.unidade)}<small>automático</small></div>`
      : a.tipo === 'qtd'
      ? `<div class="exp-qtd"><button data-q="-1" data-it="${it.id}" aria-label="Menos" ${dis}>−</button>
           <input inputmode="numeric" data-qi="${it.id}" value="${l.quantidade || 0}" aria-label="Quantidade de ${h(a.unidade)}" ${dis}>
           <i>${h(a.unidade)}</i><button data-q="${a.tempo_padrao_seg < 60 ? 10 : 1}" data-it="${it.id}" aria-label="Mais" ${dis}>+</button></div>`
      : `<label class="exp-rt">tempo real<input inputmode="numeric" data-ri="${it.id}" value="${l.tempo_real_min ?? ''}" placeholder="min" aria-label="Tempo real em minutos" ${dis}></label>`;
    return `<div class="exp-tarefa ${l.status || ''}">
      <div><div class="forte">${h(a.nome)}</div><div class="muted peq">${h(padrao(a))}${a.fonte ? ' · quantidade vem das ' + h(a.fonte) : ''}</div></div>
      <div class="exp-ctl">${ctl}
        <button class="btn exp-st ${l.status === 'ok' ? 'ok' : ''}" data-s="ok" data-it="${it.id}" ${dis}>Realizada</button>
        <button class="btn exp-st ${l.status === 'pend' ? 'pend' : ''}" data-s="pend" data-it="${it.id}" ${dis}>Pendente</button></div></div>`;
  }

  // grava um lançamento: atualiza a tela na hora e envia ao banco em fila (na ordem dos toques)
  function salvar(itemId, mudanca) {
    const M = mapa(cfg);
    const H = cfg.horarios.find(x => x.itens.some(i => i.id === itemId));
    const it = H.itens.find(i => i.id === itemId), a = M.atv[it.atividade_id];
    let l = dia.lancamentos.find(x => x.item_id === itemId && x.operador_id === opSel);
    const novo = { status: null, quantidade: 0, tempo_real_min: null, ...(l || {}), ...mudanca };
    if (novo.quantidade > 0 && !novo.status && a.tipo === 'qtd' && !('status' in mudanca)) novo.status = 'ok';
    const vazio = !novo.status && !novo.quantidade && novo.tempo_real_min == null;
    dia.lancamentos = dia.lancamentos.filter(x => !(x.item_id === itemId && x.operador_id === opSel));
    if (!vazio) dia.lancamentos.push({ operador_id: opSel, item_id: itemId, atividade_id: a.id, hora: H.hora,
      janela_min: l?.janela_min ?? H.janela_min, tipo: l?.tipo ?? a.tipo, tempo_padrao_seg: l?.tempo_padrao_seg ?? a.tempo_padrao_seg, ...novo });
    desenhar();
    const op = opSel, d = dataSel;
    fila = fila.then(() => rpc(db, 'noite_encanto_exp_lancar', { p_data: d, p_item: itemId, p_operador: op,
      p_status: novo.status || null, p_quantidade: novo.quantidade || 0, p_tempo_real: novo.tempo_real_min ?? null }))
      .catch(e => { toast(msgErro(e), 'erro'); return carregar(); });
  }

  res.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    const d = b.dataset;
    if (b.id === 'exp-finalizar') return finalizar();
    if (b.id === 'exp-fin-op') return finalizarMeuDia();
    if (b.id === 'exp-reabrir-op') {
      if (b.dataset.conf !== '1') { b.dataset.conf = '1'; b.textContent = 'Confirmar: reabrir'; b.classList.add('perigo'); return; }
      b.disabled = true;
      try { await rpc(db, 'noite_encanto_exp_reabrir_meu_dia', { p_data: dataSel, p_operador: opSel }); toast('Dia do operador reaberto: ele pode lançar de novo.', 'ok'); await carregar(); }
      catch (err) { toast(msgErro(err), 'erro'); b.disabled = false; }
      return;
    }
    if (b.id === 'exp-reabrir') {
      if (b.dataset.conf !== '1') { b.dataset.conf = '1'; b.textContent = 'Confirmar: reabrir o dia'; b.classList.add('perigo'); return; }
      b.disabled = true;
      try { await rpc(db, 'noite_encanto_exp_reabrir_dia', { p_data: dataSel }); toast('Dia reaberto. Os lançamentos podem ser corrigidos.', 'ok'); await carregar(); }
      catch (err) { toast(msgErro(err), 'erro'); b.disabled = false; }
      return;
    }
    if (d.op) { opSel = +d.op; pausaAberta = null; desenhar(); }
    else if (d.q) {
      const it = +d.it, l = dia.lancamentos.find(x => x.item_id === it && x.operador_id === opSel);
      salvar(it, { quantidade: Math.max(0, (l?.quantidade || 0) + +d.q) });
    }
    else if (d.s) {
      const it = +d.it, l = dia.lancamentos.find(x => x.item_id === it && x.operador_id === opSel);
      salvar(it, { status: l?.status === d.s ? null : d.s });
    }
    else if (d.ap) { pausaAberta = +d.ap; desenhar(); }
    else if ('cp' in d) { pausaAberta = null; desenhar(); }
    else if (d.dp) {
      b.disabled = true;
      try { await rpc(db, 'noite_encanto_exp_pausa_excluir', { p_id: +d.dp }); toast('Pausa removida.'); await carregar(); }
      catch (err) { toast(msgErro(err), 'erro'); b.disabled = false; }
    }
  });
  res.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, hid = +f.dataset.ph, min = parseInt(f.min.value, 10);
    if (!(min > 0)) return toast('Informe os minutos da pausa.', 'erro');
    // "Outro": a descrição é obrigatória e fica gravada junto ("Outro: ...")
    let motivo = f.motivo.value;
    if (motivo === 'Outro') {
      const txt = f.outro.value.trim();
      if (!txt) { toast('Descreva o motivo da pausa.', 'erro'); return f.outro.focus(); }
      motivo = 'Outro: ' + txt;
    }
    f.querySelector('.pri').disabled = true;
    try {
      await rpc(db, 'noite_encanto_exp_pausa_salvar', { p_data: dataSel, p_operador: opSel, p_horario: hid, p_motivo: motivo, p_minutos: min });
      pausaAberta = null; toast('Pausa registrada.', 'ok'); await carregar();
    } catch (err) { toast(msgErro(err), 'erro'); f.querySelector('.pri').disabled = false; }
  });
  res.addEventListener('change', (e) => {
    if (e.target.name === 'motivo' && e.target.closest('.exp-pform')) {
      const o = e.target.closest('.exp-pform').querySelector('[name=outro]');
      o.hidden = e.target.value !== 'Outro'; if (!o.hidden) o.focus();
      return;
    }
    const d = e.target.dataset;
    if (d.qi) salvar(+d.qi, { quantidade: Math.max(0, parseInt(e.target.value, 10) || 0) });
    else if (d.ri) { const v = parseInt(e.target.value, 10); salvar(+d.ri, { tempo_real_min: v >= 0 ? v : null }); }
  });

  await carregar();
}
