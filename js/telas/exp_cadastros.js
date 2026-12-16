// Expedição — cadastros da gerência: operadores e metas, atividades e tempos padrão, jornada e quem tem acesso.
import { db, ctx } from '../app.js';
import { h, toast, rpc, msgErro, modal, dataHora, data as fData } from '../util.js';
import { padrao, hhmm, carregando, caixaErro } from '../exp.js';

export async function render(el, _preset, ativa) {
  let cfg = null, acessos = [], confOrigem = '', confPin = null;
  el.innerHTML = `
    <div class="cab"><div><h1>Cadastros e acessos</h1><p>${h(ctx.exp.setor_nome)} · operadores, atividades, jornada e quem entra no app</p></div></div>
    <div id="res">${carregando}</div>`;
  const res = el.querySelector('#res');

  async function carregar() {
    try { [cfg, acessos] = await Promise.all([rpc(db, 'noite_encanto_exp_config'), rpc(db, 'noite_encanto_exp_acessos_listar')]); }
    catch (e) { if (ativa()) res.innerHTML = caixaErro(msgErro(e)); return; }
    if (ativa()) desenhar();
  }

  function desenhar() {
    const s = cfg.setor, nomeOp = Object.fromEntries(cfg.operadores.map(o => [o.id, o.nome]));
    res.innerHTML = `
      <div class="card"><h2>Operadores e metas</h2>
        <div class="tabela-wrap"><table class="exp-form"><thead><tr><th>Nome</th><th>Meta diária (%)</th><th>Ativo</th><th></th></tr></thead><tbody>
        ${cfg.operadores.map(o => `<tr data-linha="op" data-id="${o.id}">
          <td><input class="inp" name="nome" value="${h(o.nome)}" maxlength="40"></td>
          <td><input class="inp num" name="meta" inputmode="numeric" value="${o.meta_pct}"></td>
          <td><input type="checkbox" name="ativo" ${o.ativo ? 'checked' : ''} aria-label="Ativo"></td>
          <td class="n"><button class="btn peq" data-salvar="op">Salvar</button>
            <button class="btn peq" data-pin="${o.id}" title="Volta o PIN para 1234; o operador cria um novo no próximo acesso">${confPin === o.id ? 'Confirmar' : 'PIN → 1234'}</button></td></tr>`).join('')}
        <tr data-linha="op" data-id=""><td><input class="inp" name="nome" placeholder="Novo operador" maxlength="40"></td>
          <td><input class="inp num" name="meta" inputmode="numeric" value="85"></td><td><input type="checkbox" name="ativo" checked aria-label="Ativo"></td>
          <td class="n"><button class="btn peq pri" data-salvar="op">Adicionar</button></td></tr>
        </tbody></table></div>
        <p class="muted peq">Operador desativado sai do cronograma, mas o histórico dele continua. O PIN só é pedido quando um login é usado por mais de um operador; se alguém esquecer, use “PIN → 1234”. Um operador novo entra no cronograma quando você marca o nome dele em “Montar cronograma”.</p></div>

      <div class="card"><h2>Atividades e tempo padrão</h2>
        <div class="acoes" style="margin-bottom:8px"><button class="btn pri" data-atv="novo">＋ Nova atividade</button></div>
        <div class="tabela-wrap"><table><thead><tr><th>Atividade</th><th>Como mede</th><th>Tempo padrão</th><th>Última mudança do tempo</th><th>Situação</th><th></th></tr></thead><tbody>
        ${cfg.atividades.map(a => `<tr class="${a.ativo ? '' : 'muted'}">
          <td class="forte">${h(a.nome)}${a.fonte ? ' <span class="chip info" title="Quantidade preenchida sozinha pelas entradas do Armazém">automática</span>' : ''}</td>
          <td>${a.tipo === 'qtd' ? 'Por quantidade' + (a.unidade ? ` (${h(a.unidade)})` : '') : 'Tempo fixo'}</td>
          <td><b>${h(padrao(a))}</b> <span class="muted peq">(${a.tempo_padrao_seg} s)</span></td>
          <td class="peq">${a.tempo_alterado_em ? `${h(dataHora(a.tempo_alterado_em))} · ${h(a.tempo_alterado_por || '')}${a.tempo_anterior_seg ? ` · antes ${a.tempo_anterior_seg} s` : ''}` : '<span class="muted">—</span>'}</td>
          <td>${a.ativo ? 'ativa' : 'desativada'}</td>
          <td class="n"><button class="btn peq" data-atv="${a.id}">✏️ Editar</button></td></tr>`).join('')}
        </tbody></table></div>
        <p class="muted peq">Por quantidade: o tempo vale para cada unidade (ex.: 13 s por peça). Tempo fixo: o tempo da tarefa inteira (ex.: 2700 s = 45 min).
          Mudar um tempo padrão vale do próximo lançamento em diante (os dias anteriores guardam o tempo da época); ao editar, dá para aplicar também ao que já foi lançado hoje.</p></div>

      <div class="card"><h2>Armazém: onde são lançadas as entradas e saídas</h2>
        ${(() => {
          const o = cfg.movimentos_origem || 'planilha';
          const op = [
            ['planilha', 'Só no AppSheet', 'A equipe lança no AppSheet; o app só mostra (atualiza a cada 5 minutos).'],
            ['ambos', 'Nos dois', 'A equipe lança aqui ou no AppSheet. O que é lançado aqui também vai para a planilha do AppSheet.'],
            ['app', 'Só neste app', 'O app para de receber do AppSheet. Avise a equipe para não lançar mais por lá.']];
          return `<div class="exp-origens">${op.map(([v, t, d]) => `<button class="exp-origem ${o === v ? 'sel' : ''}" data-origem="${v}" ${o === v ? 'disabled' : ''}>
              <b>${o === v ? '✅ ' : ''}${t}</b><small>${d}</small></button>`).join('')}</div>
            ${confOrigem ? `<p class="aviso-box">Confirma mudar para <b>${op.find(x => x[0] === confOrigem)[1]}</b>?
              <button class="btn pri peq" data-origem="${confOrigem}" data-conf="1">Confirmar</button> <button class="btn peq" data-cancelar-origem>Cancelar</button></p>` : ''}`;
        })()}
      </div>

      <div class="card"><h2>Jornada</h2>
        <form id="f-jornada" class="filtros" style="margin:0">
          <label class="campo" style="max-width:150px">Fim do expediente<input name="fim" value="${h(s.jornada_fim)}" inputmode="numeric" maxlength="5"></label>
          <label class="campo" style="max-width:150px">Início do almoço<input name="a1" value="${h(s.almoco_ini)}" inputmode="numeric" maxlength="5"></label>
          <label class="campo" style="max-width:150px">Fim do almoço<input name="a2" value="${h(s.almoco_fim)}" inputmode="numeric" maxlength="5"></label>
          <button class="btn pri">Salvar jornada</button></form>
        <p class="muted peq">O fim do expediente fecha o último horário. O almoço é descontado do horário em que cai.</p>
        <h3 style="margin-top:14px">Minutos disponíveis por dia (base da produtividade)</h3>
        <form id="f-minutos" class="filtros" style="margin:0">
          ${['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((n, i) => `<label class="campo" style="max-width:86px">${n}<input name="d${i + 1}" inputmode="numeric" maxlength="4"
            value="${h((s.minutos_dia || {})[i + 1] ?? '')}" placeholder="—"></label>`).join('')}
          <button class="btn pri">Salvar minutos</button></form>
        <p class="muted peq">Produtividade = minutos produzidos ÷ (minutos do dia − pausas). Dia em branco usa a soma dos horários do cronograma.
          ${s.minutos_desde ? `Vale a partir de ${h(fData(s.minutos_desde))}; dias anteriores continuam como foram calculados.` : ''}</p></div>

      <div class="card"><h2>Quem tem acesso</h2>
        <div class="tabela-wrap"><table><thead><tr><th>E-mail</th><th>Nome</th><th>Perfil</th><th>Operador</th><th>Pode retornar pedido</th><th>Situação</th><th></th></tr></thead><tbody>
          ${acessos.map(x => `<tr><td>${h(x.email)}</td><td>${h(x.nome || '')}</td><td>${x.perfil === 'gerente' ? 'Gerência' : 'Operador'}</td>
            <td>${h((x.operadores || (x.operador_id ? [x.operador_id] : [])).map(i => nomeOp[i] || '').filter(Boolean).join(' e '))}</td>
            <td>${x.perfil !== 'gerente' ? '' : ctx.exp.pode_retornar
              ? `<label class="peq" style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" data-retornar="${h(x.email)}" ${x.pode_retornar ? 'checked' : ''}> ${x.pode_retornar ? 'sim' : 'não'}</label>`
              : (x.pode_retornar ? 'sim' : 'não')}</td><td>${x.ativo ? '<span class="chip ok">ativo</span>' : '<span class="chip">bloqueado</span>'}</td>
            <td class="n"><button class="btn peq" data-editar="${h(x.email)}">Editar</button></td></tr>`).join('')
            || '<tr><td colspan="7" class="muted">Ninguém liberado ainda (os administradores da plataforma já entram como gerência).</td></tr>'}
        </tbody></table></div>
        <form id="f-acesso" class="filtros" style="margin-top:12px">
          <label class="campo">E-mail<input name="email" type="email" required></label>
          <label class="campo">Nome<input name="nome" maxlength="60"></label>
          <label class="campo" style="max-width:170px">Perfil<select name="perfil"><option value="operador">Operador</option><option value="gerente">Gerência</option></select></label>
          <div class="campo" data-ops style="max-width:260px">Operador(es) deste e-mail
            <div class="exp-ops">${cfg.operadores.filter(o => o.ativo).map(o => `<label><input type="checkbox" name="ops" value="${o.id}"> ${h(o.nome)}</label>`).join('')}</div></div>
          <label class="campo" style="max-width:120px;flex:none">Ativo<select name="ativo"><option value="1">Sim</option><option value="0">Não</option></select></label>
          <button class="btn pri">Liberar acesso</button></form>
        <p class="muted peq">A pessoa abre <b>${h(location.host)}</b>, toca em <b>Criar conta</b> com este mesmo e-mail e confirma pelo link recebido.
          O operador vê só as próprias tarefas do dia. Marque mais de um operador quando o mesmo login for usado por mais de uma pessoa: o app pergunta “Quem é você?” ao entrar. A gerência vê tudo e altera o cronograma.</p></div>`;

    const fa = res.querySelector('#f-acesso');
    const ajustar = () => { fa.querySelector('[data-ops]').hidden = fa.perfil.value !== 'operador'; };
    fa.perfil.onchange = ajustar; ajustar();
  }


  // formulário de atividade (nova ou editar)
  function editarAtividade(a) {
    const novo = !a; a = a || { nome: '', tipo: 'qtd', unidade: 'peças', tempo_padrao_seg: '', ativo: true };
    const fechar = modal({ titulo: novo ? 'Nova atividade' : 'Editar atividade', corpo: `<form id="f-atv">
      <label class="campo">Nome da atividade *<input name="nome" required maxlength="120" value="${h(a.nome)}"></label>
      <div class="exp-movlinha">
        <label class="campo">Como mede<select name="tipo"><option value="qtd" ${a.tipo === 'qtd' ? 'selected' : ''}>Por quantidade (tempo por unidade)</option>
          <option value="fixo" ${a.tipo === 'fixo' ? 'selected' : ''}>Tempo fixo (tarefa inteira)</option></select></label>
        <label class="campo" data-unid>Unidade<input name="unidade" maxlength="20" value="${h(a.unidade || '')}" placeholder="peças, lotes, caixas"></label>
      </div>
      <label class="campo" style="max-width:260px">Tempo padrão (segundos) *<input name="seg" required inputmode="numeric" value="${h(a.tempo_padrao_seg)}"></label>
      <p class="peq" style="margin:4px 0 8px">Equivale a: <b id="atv-eq">—</b></p>
      ${!novo && a.tempo_alterado_em ? `<p class="muted peq">Última mudança do tempo: ${h(dataHora(a.tempo_alterado_em))} por ${h(a.tempo_alterado_por || '')}${a.tempo_anterior_seg ? ` (antes ${a.tempo_anterior_seg} s)` : ''}.</p>` : ''}
      ${novo ? '' : `<label class="peq" style="display:flex;gap:8px;align-items:flex-start;margin:8px 0" data-hoje hidden>
        <input type="checkbox" name="hoje"> <span>Aplicar o tempo novo também ao que já foi lançado <b>hoje</b> (se o dia ainda não foi finalizado). Sem marcar, vale do próximo lançamento em diante.</span></label>`}
      <label class="peq" style="display:flex;gap:8px;align-items:center;margin:8px 0"><input type="checkbox" name="ativo" ${a.ativo ? 'checked' : ''}> Atividade ativa</label>
      <div class="acoes" style="justify-content:flex-end"><button type="button" class="btn" data-cancelar>Cancelar</button><button class="btn pri">${novo ? 'Cadastrar' : 'Salvar'}</button></div>
    </form>` });
    const f = document.getElementById('f-atv');
    const atualizar = () => {
      f.querySelector('[data-unid]').hidden = f.tipo.value !== 'qtd';
      const seg = parseInt(f.seg.value, 10);
      f.querySelector('#atv-eq').textContent = seg > 0 ? padrao({ tipo: f.tipo.value, unidade: f.unidade.value || 'unidade', tempo_padrao_seg: seg }) : '—';
      const hj = f.querySelector('[data-hoje]'); if (hj) hj.hidden = !(seg > 0 && seg !== a.tempo_padrao_seg);
    };
    f.addEventListener('input', atualizar); atualizar();
    f.querySelector('[data-cancelar]').onclick = fechar;
    f.onsubmit = async (e) => {
      e.preventDefault(); const bt = f.querySelector('.pri'); bt.disabled = true;
      try {
        const r = await rpc(db, 'noite_encanto_exp_atividade_salvar', { p_id: novo ? null : a.id, p_nome: f.nome.value, p_tipo: f.tipo.value,
          p_unidade: f.unidade.value, p_tempo_seg: parseInt(f.seg.value, 10), p_ativo: f.ativo.checked, p_aplicar_hoje: !!(f.hoje && f.hoje.checked) });
        toast(novo ? 'Atividade cadastrada. Ela já aparece em “Montar cronograma”.'
          : 'Atividade salva.' + (r.hoje_atualizados ? ` O tempo novo foi aplicado a ${r.hoje_atualizados} lançamento(s) de hoje.` : ''), 'ok');
        fechar(); carregar();
      } catch (err) { toast(msgErro(err), 'erro'); bt.disabled = false; }
    };
  }

  async function enviar(fn, params, msg, botao) {
    if (botao) botao.disabled = true;
    try { await rpc(db, fn, params); toast(msg, 'ok'); await carregar(); }
    catch (e) { toast(msgErro(e), 'erro'); if (botao) botao.disabled = false; }
  }

  res.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.pin) {
      const id = +b.dataset.pin;
      if (confPin !== id) { confPin = id; desenhar(); return; }
      confPin = null;
      enviar('noite_encanto_exp_pin_zerar', { p_operador: id }, 'PIN voltou para 1234. O operador cria um novo no próximo acesso.', b);
      return;
    }
    if (b.dataset.cancelarOrigem !== undefined) { confOrigem = ''; desenhar(); return; }
    if (b.dataset.origem) {
      if (!b.dataset.conf) { confOrigem = b.dataset.origem; desenhar(); return; }
      const v = b.dataset.origem; confOrigem = '';
      enviar('noite_encanto_exp_origem_salvar', { p_origem: v }, {
        app: 'Pronto: as entradas e saídas agora são lançadas só neste app.',
        ambos: 'Pronto: dá para lançar aqui e no AppSheet ao mesmo tempo.',
        planilha: 'O app volta a só receber os lançamentos do AppSheet.' }[v], b);
      return;
    }
    if (b.dataset.atv) { editarAtividade(b.dataset.atv === 'novo' ? null : cfg.atividades.find(a => String(a.id) === b.dataset.atv)); return; }
    if (b.dataset.editar) {
      const x = acessos.find(a => a.email === b.dataset.editar), f = res.querySelector('#f-acesso');
      f.email.value = x.email; f.nome.value = x.nome || ''; f.perfil.value = x.perfil; f.ativo.value = x.ativo ? '1' : '0';
      const lista = (x.operadores || (x.operador_id ? [x.operador_id] : [])).map(String);
      f.querySelectorAll('[name=ops]').forEach(c => { c.checked = lista.includes(c.value); });
      f.perfil.onchange(); f.scrollIntoView({ behavior: 'smooth', block: 'center' }); return;
    }
    const tr = b.closest('tr'); if (!tr || !b.dataset.salvar) return;
    const v = (n) => tr.querySelector(`[name="${n}"]`), id = tr.dataset.id ? +tr.dataset.id : null;
    if (b.dataset.salvar === 'op') {
      enviar('noite_encanto_exp_operador_salvar', { p_id: id, p_nome: v('nome').value, p_meta: parseInt(v('meta').value, 10), p_ativo: v('ativo').checked },
        id ? 'Operador salvo.' : 'Operador cadastrado. Marque o nome dele no cronograma.', b);
    } else {
      enviar('noite_encanto_exp_atividade_salvar', { p_id: id, p_nome: v('nome').value, p_tipo: v('tipo').value, p_unidade: v('unidade').value,
        p_tempo_seg: parseInt(v('seg').value, 10), p_ativo: v('ativo').checked }, id ? 'Atividade salva.' : 'Atividade cadastrada. Ela já aparece em “Montar cronograma”.', b);
    }
  });
  res.addEventListener('change', (e) => {
    const c = e.target.closest('[data-retornar]'); if (!c) return;
    c.disabled = true;
    enviar('noite_encanto_exp_acesso_retornar', { p_email: c.dataset.retornar, p_pode: c.checked },
      c.checked ? 'Liberado: essa pessoa agora pode retornar pedidos.' : 'Essa pessoa não pode mais retornar pedidos.');
  });
    res.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target, bt = f.querySelector('.pri');
    if (f.id === 'f-jornada') {
      const fim = hhmm(f.fim.value), a1 = hhmm(f.a1.value), a2 = hhmm(f.a2.value);
      if (!fim || !a1 || !a2) return toast('Use o formato HH:MM nos três horários.', 'erro');
      enviar('noite_encanto_exp_setor_salvar', { p_jornada_fim: fim, p_almoco_ini: a1, p_almoco_fim: a2 }, 'Jornada salva.', bt);
    } else if (f.id === 'f-minutos') {
      const m = {};
      for (let i = 1; i <= 7; i++) { const v = String(f['d' + i].value).trim(); if (v && !/^\d+$/.test(v)) return toast('Use só números nos minutos.', 'erro'); m[i] = v ? +v : 0; }
      enviar('noite_encanto_exp_minutos_salvar', { p_minutos: m }, 'Minutos salvos. A produtividade já usa os novos valores.', bt);
    } else if (f.id === 'f-acesso') {
      enviar('noite_encanto_exp_acesso_salvar', { p_email: f.email.value, p_nome: f.nome.value, p_perfil: f.perfil.value,
        p_operador: null, p_ativo: f.ativo.value === '1',
        p_operadores: f.perfil.value === 'operador' ? [...f.querySelectorAll('[name=ops]:checked')].map(c => +c.value) : null }, 'Acesso salvo.', bt);
    }
  });

  await carregar();
}
