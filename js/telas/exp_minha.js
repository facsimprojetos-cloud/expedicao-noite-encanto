// Expedição — "Minha produtividade": o operador acompanha a própria produtividade dia a dia.
// A gerência também abre esta tela e escolhe o operador.
import { db, ctx } from '../app.js';
import { h, num, rpc, msgErro, data as fData } from '../util.js';
import { somaDias } from '../matriz.js';
import { hojeSP, medidor, carregando, caixaErro } from '../exp.js';

const MARCAS = [80, 90, 100];
const MAX = 120;
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diaSemana = (d) => { const [y, m, dd] = d.split('-').map(Number); return SEMANA[new Date(y, m - 1, dd).getDay()]; };
const media = (xs) => xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null;

export async function render(el, _preset, ativa) {
  const ger = ctx.exp.perfil === 'gerente';
  const hoje = hojeSP();
  let opSel = ger ? null : ctx.exp.operador_id, cfg = null, dados = null, timer = null;

  el.innerHTML = `
    <div class="cab">
      <div><h1>${ger ? 'Produtividade por operador' : 'Minha produtividade'}</h1>
        <p>Acompanhe dia a dia: hoje, os últimos dias trabalhados e a média do mês.</p></div>
      <div class="acoes"><button class="btn" id="mp-atualizar">↻ Atualizar</button></div>
    </div>
    <div id="mp">${carregando}</div>`;
  const res = el.querySelector('#mp');
  el.querySelector('#mp-atualizar').onclick = () => carregar();

  async function carregar() {
    clearTimeout(timer);
    try {
      if (ger && !cfg) {
        cfg = await rpc(db, 'noite_encanto_exp_config');
        opSel = opSel ?? cfg.operadores.find(o => o.ativo)?.id ?? null;
      }
      dados = await rpc(db, 'noite_encanto_exp_minha_produtividade', { p_de: somaDias(hoje, -60), p_ate: hoje, p_operador: opSel });
    } catch (e) { if (ativa()) res.innerHTML = caixaErro(msgErro(e)); return; }
    if (!ativa()) return;
    desenhar();
    timer = setTimeout(() => { if (ativa() && !document.hidden) carregar(); }, 120000); // hoje vai se atualizando sozinho
  }

  function desenhar() {
    const op = dados.operador || {};
    const dias = dados.dias.filter(d => d.pct != null);
    const dHoje = dados.dias.find(d => d.data === hoje);
    const ultimos = dias.slice(-15);
    const semana = dias.filter(d => d.data > somaDias(hoje, -7)).map(d => d.pct);
    const mes = dias.filter(d => d.data.slice(0, 7) === hoje.slice(0, 7)).map(d => d.pct);
    const melhor = dias.reduce((m, d) => (!m || d.pct > m.pct ? d : m), null);
    const acima100 = mes.filter(p => p >= 100).length;

    res.innerHTML = `
      ${ger ? `<div class="abas" style="margin-bottom:12px">${cfg.operadores.filter(o => o.ativo).map(o =>
        `<button data-op="${o.id}" class="${o.id === opSel ? 'ativo' : ''}">${h(o.nome)}</button>`).join('')}</div>` : ''}

      <div class="card">
        <div class="exp-opbar" style="margin:0">
          <div><div class="forte">${h(op.nome || '')}</div><div class="muted peq">Hoje, ${h(fData(hoje))}</div></div>
          <div class="exp-resumo"><span class="muted peq">Produtividade hoje</span><span class="exp-big">${dHoje?.pct ?? 0}%</span></div>
        </div>
        ${medidor(dHoje?.pct ?? 0, op.meta_pct || 100)}
        <p class="muted peq" style="margin:0">${dHoje
          ? `${num(dHoje.produzido_min)} min produzidos de ${num(dHoje.disponivel_min)} min disponíveis · ${dHoje.realizadas} realizada(s) · ${dHoje.pendentes} pendente(s)${dHoje.pausa_min ? ` · ${dHoje.pausa_min} min de pausa` : ''}`
          : 'Ainda não há lançamentos hoje.'}. A porcentagem vai subindo ao longo do dia.</p>
      </div>

      <div class="exp-kpis-mp">
        <div class="card"><small class="muted">Média dos últimos 7 dias</small><div class="exp-big">${media(semana) ?? '–'}${semana.length ? '%' : ''}</div></div>
        <div class="card"><small class="muted">Média do mês</small><div class="exp-big">${media(mes) ?? '–'}${mes.length ? '%' : ''}</div>
          <small class="muted">${mes.length} dia(s) trabalhado(s)</small></div>
        <div class="card"><small class="muted">Dias com 100% ou mais no mês</small><div class="exp-big">${acima100}</div></div>
        <div class="card"><small class="muted">Melhor dia</small><div class="exp-big">${melhor ? melhor.pct + '%' : '–'}</div>
          <small class="muted">${melhor ? h(fData(melhor.data)) : ''}</small></div>
      </div>

      <div class="card"><h2>Últimos dias trabalhados</h2>
        <div class="legenda"><span><i style="background:var(--pri)"></i>produtividade do dia</span><span><i style="background:var(--ok)"></i>100% ou mais</span><span><i style="background:#6b7280;width:2px"></i>marcas 80 · 90 · 100%</span></div>
        ${ultimos.length ? `<div class="exp-mp-graf">
            ${MARCAS.map(v => `<div class="exp-mline m${v}" style="bottom:${v / MAX * 100}%"><span>${v}%</span></div>`).join('')}
            ${ultimos.map(d => `<div class="exp-mp-col" title="${h(fData(d.data))} · ${d.pct}%">
              <s class="${d.pct >= 100 ? 'bate' : ''}" style="height:${Math.min(100, d.pct / MAX * 100)}%"><em>${d.pct}%</em></s></div>`).join('')}
          </div>
          <div class="exp-mp-rot">${ultimos.map(d => `<span>${d.data === hoje ? 'Hoje' : diaSemana(d.data) + '<br>' + d.data.slice(8) + '/' + d.data.slice(5, 7)}</span>`).join('')}</div>`
          : '<div class="vazio">O gráfico aparece conforme os dias forem sendo lançados.</div>'}
      </div>

      <div class="card"><h2>Dia a dia</h2>
        <div class="tabela-wrap"><table><thead><tr><th>Dia</th><th class="n">Produtividade</th><th class="n">Min produzidos</th><th class="n">Min disponíveis</th>
          <th class="n">Realizadas</th><th class="n">Pendentes</th><th class="n">Pausas</th><th class="n">Quantidade lançada</th></tr></thead><tbody>
          ${[...dados.dias].reverse().map(d => `<tr>
            <td>${d.data === hoje ? '<b>Hoje</b>' : h(diaSemana(d.data) + ' ' + fData(d.data))}</td>
            <td class="n"><b class="${d.pct >= 100 ? 'txt-ok' : d.pct != null && d.pct < 80 && d.data !== hoje ? 'txt-erro' : ''}">${d.pct ?? '–'}${d.pct != null ? '%' : ''}</b></td>
            <td class="n">${num(d.produzido_min)}</td><td class="n">${num(d.disponivel_min)}</td>
            <td class="n">${d.realizadas}</td><td class="n">${d.pendentes}</td><td class="n">${d.pausa_min ? d.pausa_min + ' min' : '–'}</td>
            <td class="n">${num(d.pecas)}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Nenhum lançamento nos últimos 60 dias.</td></tr>'}
        </tbody></table></div>
      </div>`;
  }

  res.addEventListener('click', (e) => {
    const b = e.target.closest('[data-op]'); if (!b) return;
    opSel = +b.dataset.op; res.innerHTML = carregando; carregar();
  });

  carregar();
}
