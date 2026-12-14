/**
 * Expedição Noite Encanto — envia a planilha "EXPEDIÇÃO NOITE ENCANTO" (AppSheet) para o Supabase.
 * Fica dentro da planilha (Extensões > Apps Script).
 *
 *  - instalar(): roda uma vez. Envia tudo (boxes, clientes, histórico de lançamentos) e cria os gatilhos:
 *      * a cada 1 minuto (no horário de trabalho): envia os lançamentos mais recentes (o "lançar mercadoria" do Meu dia sai daqui)
 *      * todo dia às 3h: envia tudo de novo e apaga do app o que foi apagado na planilha
 *  - Modo "os dois" (Cadastros > Armazém): o que for lançado, alterado ou apagado no app é escrito
 *    na aba Lançamento por exportarDoApp(), que roda junto com cada sincronização.
 *  - doPost(): publicado como App da Web, atende o botão "Puxar do AppSheet agora" do app.
 *  - Quando a gerência passar a lançar só pelo app, o Supabase passa a ignorar os envios.
 *    Aí é só rodar desinstalar().
 *
 * O TOKEN só serve para gravar o espelho desta planilha. Não compartilhe.
 */
const SUPABASE_URL = 'https://swledaccsxcqpffjvtdh.supabase.co';
const SUPABASE_KEY = 'sb_publishable_CP90sN-553zB3BfUW05NTA_S5ZVPNrP';
const TOKEN = 'COLE_AQUI_O_TOKEN'; // fica em noite_encanto.exp_import_tokens — nunca colocar no repositório
const TZ = 'America/Sao_Paulo';
const LOTE = 1000;
const RECENTES = 1500;

function chamar_(fn, corpo) {
  const r = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/' + fn, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY },
    payload: JSON.stringify(corpo),
  });
  if (r.getResponseCode() >= 300) throw new Error(fn + ': ' + r.getResponseCode() + ' ' + r.getContentText());
  return JSON.parse(r.getContentText());
}

function rpc_(tipo, linhas) {
  return chamar_('noite_encanto_exp_importar', { p_token: TOKEN, p_tipo: tipo, p_linhas: linhas });
}

// Datas no horário de São Paulo; "7.323" (texto com ponto de milhar) vira 7323
function cel_(v, soData) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Utilities.formatDate(v, TZ, soData ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm:ss');
  if (typeof v === 'string') {
    const s = v.trim();
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) return s.replace(/\./g, '');
    return s;
  }
  return v;
}

// Lançamento: A id | B Data Hora | C Espaço | D Clientes | E Movimento | F Modelo | G QTD | H Localização | I Volume
//             J Observação | K SITUAÇÃO | L PREVISÃO | M PEDIDO | N M(48) | O G(50) | P GG(52) | Q RESPONSÁVEL | R P
function lancamentos_(primeira) {
  const sh = SpreadsheetApp.getActive().getSheetByName('Lançamento');
  const ultima = sh.getLastRow();
  const ini = Math.max(2, primeira || 2);
  if (ultima < ini) return [];
  return sh.getRange(ini, 1, ultima - ini + 1, 18).getValues()
    .filter(r => r[0] !== '' && r[1] !== '' && r[2] !== '')
    .map(r => r.map((v, i) => cel_(v, i === 11)));
}

function enviarEmLotes_(tipo, linhas) {
  let total = 0;
  for (let i = 0; i < linhas.length; i += LOTE) total += rpc_(tipo, linhas.slice(i, i + LOTE)).gravados || 0;
  return total;
}

// Escreve na aba Lançamento o que foi lançado/alterado/apagado no app (modo "os dois").
function exportarDoApp() {
  const fila = chamar_('noite_encanto_exp_exportar', { p_token: TOKEN });
  if (!fila.length) return 0;
  const sh = SpreadsheetApp.getActive().getSheetByName('Lançamento');
  const ultima = sh.getLastRow();
  const ids = ultima >= 2 ? sh.getRange(2, 1, ultima - 1, 1).getValues().map(r => String(r[0]).trim()) : [];
  const onde = {};
  ids.forEach((id, i) => { if (id) onde[id] = i + 2; });
  const apagar = [];
  fila.forEach(f => {
    const linha = onde[f.id];
    if (f.acao === 'delete' || !f.linha) { if (linha) apagar.push(linha); return; }
    const v = f.linha.map((x, i) => {
      if (x === '' || x === null) return '';
      if (i === 1) return Utilities.parseDate(x, TZ, 'yyyy-MM-dd HH:mm:ss');
      if (i === 11) return Utilities.parseDate(x, TZ, 'yyyy-MM-dd');
      if ([6, 8, 12, 13, 14, 15, 17].includes(i) && /^\d+$/.test(String(x))) return Number(x);
      return x;
    });
    if (linha) sh.getRange(linha, 1, 1, 18).setValues([v]);
    else { const nova = sh.getLastRow() + 1; sh.getRange(nova, 1, 1, 18).setValues([v]); onde[f.id] = nova; }
  });
  apagar.sort((a, b) => b - a).forEach(l => sh.deleteRow(l));
  SpreadsheetApp.flush();
  chamar_('noite_encanto_exp_exportar_ok', { p_token: TOKEN, p_itens: fila.map(f => ({ id: f.id, em: f.em })) });
  console.log('Do app para a planilha: ' + fila.length);
  return fila.length;
}

// Resumo (hash) de um conjunto de linhas, para só mandar ao app quando algo mudou.
function resumo_(v) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(v), Utilities.Charset.UTF_8));
}

// Fora do horário de trabalho (seg a sex, 6h às 19h) roda só a cada 15 minutos, para poupar a cota diária do Google.
function horarioDeTrabalho_() {
  const agora = new Date();
  const dia = Number(Utilities.formatDate(agora, TZ, 'u')); // 1 = segunda ... 7 = domingo
  const hora = Number(Utilities.formatDate(agora, TZ, 'H'));
  return dia <= 5 && hora >= 6 && hora < 19;
}

// Roda a cada minuto (gatilho) e no botão "Puxar do AppSheet agora" (forcar = true).
function sincronizarRecentes(forcar) {
  forcar = forcar === true;
  if (!forcar && !horarioDeTrabalho_() && new Date().getMinutes() % 15 !== 0) return { enviados: 0, recebidos: 0 };
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(forcar ? 60000 : 5000)) return { enviados: 0, recebidos: 0 };
  try {
    const props = PropertiesService.getScriptProperties();
    const enviados = exportarDoApp();
    const sh = SpreadsheetApp.getActive().getSheetByName('Lançamento');
    const ultima = sh.getLastRow();

    // 1) lançamentos novos ou alterados no AppSheet (últimas linhas)
    const linhas = lancamentos_(ultima - RECENTES + 1);
    const h = resumo_(linhas);
    let n = 0;
    if (forcar || enviados || h !== props.getProperty('resumoRecentes')) {
      n = enviarEmLotes_('lancamentos', linhas);
      props.setProperty('resumoRecentes', h);
    }

    // 2) lançamentos apagados no AppSheet: quando a lista de códigos muda, manda a lista inteira
    const ids = sh.getRange(2, 1, ultima - 1, 1).getValues().map(r => String(r[0]).trim()).filter(Boolean);
    const hi = resumo_(ids);
    if (ids.length >= 1000 && (forcar || hi !== props.getProperty('resumoIds'))) {
      const r = rpc_('lancamentos_ids', ids);
      props.setProperty('resumoIds', hi);
      if (r.gravados) console.log('Apagados no app (apagados na planilha): ' + r.gravados);
    }
    if (enviados || n) console.log('Do app: ' + enviados + ' | do AppSheet: ' + n);
    return { enviados: enviados, recebidos: n };
  } finally { trava.releaseLock(); }
}

// Botão "Puxar do AppSheet agora" (o app chama este endereço com o token).
function doPost(e) {
  const saida = (o) => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  if (!e || !e.parameter || e.parameter.token !== TOKEN) return saida({ ok: false, erro: 'Não autorizado' });
  try { const r = sincronizarRecentes(true); return saida({ ok: true, enviados: r.enviados, recebidos: r.recebidos }); }
  catch (err) { return saida({ ok: false, erro: String(err && err.message || err) }); }
}

function sincronizarTudo() {
  exportarDoApp();
  const ss = SpreadsheetApp.getActive();
  const esp = ss.getSheetByName('Espaços');
  const espacos = esp.getRange(2, 2, Math.max(1, esp.getLastRow() - 1), 1).getValues().map(r => [cel_(r[0])]);
  console.log('Boxes: ' + rpc_('espacos', espacos).gravados);

  const cli = ss.getSheetByName('Clientes');
  const clientes = cli.getRange(2, 1, Math.max(1, cli.getLastRow() - 1), 28).getValues()
    .filter(r => String(r[1]).trim() !== '')
    .map(r => [cel_(r[1]), cel_(r[27]), cel_(r[2])]);
  console.log('Clientes: ' + enviarEmLotes_('clientes', clientes));

  const linhas = lancamentos_(2);
  console.log('Lançamentos: ' + linhas.length + ' lidos, ' + enviarEmLotes_('lancamentos', linhas) + ' novos/alterados');
  if (linhas.length >= 1000) {
    const apagados = rpc_('lancamentos_ids', linhas.map(r => String(r[0])));
    console.log('Apagados no app (não existem mais na planilha): ' + (apagados.gravados || 0));
  }
}

function instalar() {
  desinstalar();
  ScriptApp.newTrigger('sincronizarRecentes').timeBased().everyMinutes(1).create();
  ScriptApp.newTrigger('sincronizarTudo').timeBased().atHour(3).everyDays(1).inTimezone(TZ).create();
  sincronizarTudo();
}

// Só troca os gatilhos (sem reenviar tudo): a cada 1 minuto + tudo às 3h.
function reagendar() {
  desinstalar();
  ScriptApp.newTrigger('sincronizarRecentes').timeBased().everyMinutes(1).create();
  ScriptApp.newTrigger('sincronizarTudo').timeBased().atHour(3).everyDays(1).inTimezone(TZ).create();
}

function desinstalar() {
  ScriptApp.getProjectTriggers()
    .filter(t => ['sincronizarRecentes', 'sincronizarTudo'].includes(t.getHandlerFunction()))
    .forEach(t => ScriptApp.deleteTrigger(t));
}
