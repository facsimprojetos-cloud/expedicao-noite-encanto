/**
 * Expedição Noite Encanto — envia a planilha "EXPEDIÇÃO NOITE ENCANTO" (AppSheet) para o Supabase.
 * Fica dentro da planilha (Extensões > Apps Script).
 *
 *  - instalar(): roda uma vez. Envia tudo (boxes, clientes, histórico de lançamentos) e cria os gatilhos:
 *      * a cada 5 minutos: envia os lançamentos mais recentes (o "lançar mercadoria" do Meu dia sai daqui)
 *      * todo dia às 3h: envia tudo de novo e apaga do app o que foi apagado na planilha
 *  - Quando a gerência passar a lançar pelo app (Cadastros > Armazém), o Supabase passa a ignorar os envios.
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

function rpc_(tipo, linhas) {
  const r = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/noite_encanto_exp_importar', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY },
    payload: JSON.stringify({ p_token: TOKEN, p_tipo: tipo, p_linhas: linhas }),
  });
  if (r.getResponseCode() >= 300) throw new Error(tipo + ': ' + r.getResponseCode() + ' ' + r.getContentText());
  return JSON.parse(r.getContentText());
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

function sincronizarRecentes() {
  const sh = SpreadsheetApp.getActive().getSheetByName('Lançamento');
  const linhas = lancamentos_(sh.getLastRow() - RECENTES + 1);
  const n = enviarEmLotes_('lancamentos', linhas);
  console.log('Recentes: ' + linhas.length + ' lidos, ' + n + ' novos/alterados');
}

function sincronizarTudo() {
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
  ScriptApp.newTrigger('sincronizarRecentes').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('sincronizarTudo').timeBased().atHour(3).everyDays(1).inTimezone(TZ).create();
  sincronizarTudo();
}

function desinstalar() {
  ScriptApp.getProjectTriggers()
    .filter(t => ['sincronizarRecentes', 'sincronizarTudo'].includes(t.getHandlerFunction()))
    .forEach(t => ScriptApp.deleteTrigger(t));
}
