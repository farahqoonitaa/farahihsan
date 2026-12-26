/**
 * Keeps the sample companies (PT EPS, PT POJ, Pindo Deli, DAAZ) out of answers about anyone else's report.
 * Only a request that says isSample: true may be answered with the sample figures.
 */
const SAMPLE_NAMES = /Era Permata|\bEPS\b|Pesonna|\bPOJ\b|Pindo|DAAZ|Pegadaian|Konsolidasi Grup 6 entitas/i;

const isSampleContext = ctx => !!ctx && ctx.isSample === true;
const mentionsSample = text => SAMPLE_NAMES.test(text || '');

const LABELS = [
  [['revCY', 'salesCY', 'sales', 'revenue'], 'Pendapatan'], [['revPY', 'salesPY'], 'Pendapatan periode pembanding'],
  [['cogsCY', 'cogs'], 'Beban pokok pendapatan'], [['opexCY', 'opex'], 'Beban usaha'], [['opexPY'], 'Beban usaha periode pembanding'],
  [['opProfitCY', 'operatingProfit'], 'Laba usaha'],
  [['niCY', 'netIncome', 'netProfit', 'netProfitCY', 'ni'], 'Laba bersih'],
  [['ca', 'currentAssetsCY', 'currentAssets'], 'Aset lancar'], [['cl', 'currentLiabCY', 'currentLiab', 'currentLiabilities'], 'Liabilitas jangka pendek'],
  [['ta', 'totalAssetsCY', 'totalAssets'], 'Total aset'], [['tl', 'totalLiabCY', 'totalLiabilities'], 'Total liabilitas'], [['eq', 'equityCY', 'equity'], 'Total ekuitas'],
  [['arAct', 'receivablesAct'], 'Piutang usaha'], [['arTar', 'receivablesRKAP'], 'Target piutang (RKAP)']
];

const fmt = n => n.toLocaleString('id-ID', { maximumFractionDigits: 2 });

function answerFromFigures(ctx = {}) {
  const value = keys => {
    const key = keys.find(k => ctx[k] !== null && ctx[k] !== undefined && ctx[k] !== '' && Number.isFinite(Number(ctx[k])));
    return key ? Number(ctx[key]) : null;
  };
  const figures = LABELS.map(([keys, label]) => [label, value(keys)]).filter(([, v]) => v !== null);
  const get = label => { const hit = figures.find(f => f[0] === label); return hit ? hit[1] : null; };
  const title = `**${ctx.entityName || 'Entitas belum teridentifikasi'}**${ctx.period ? `, ${ctx.period}` : ''}`;
  if (!figures.length) return `${title}\n\nBelum ada angka dari laporan ini. Unggah laporan atau isi angkanya terlebih dahulu.`;

  const ratios = [];
  const growth = (cur, prev) => (cur !== null && prev > 0 ? ((cur - prev) / prev) * 100 : null);
  const revGrowth = growth(get('Pendapatan'), get('Pendapatan periode pembanding'));
  const opexGrowth = growth(get('Beban usaha'), get('Beban usaha periode pembanding'));
  const ca = get('Aset lancar'), cl = get('Liabilitas jangka pendek'), tl = get('Total liabilitas'), eq = get('Total ekuitas');
  const ar = get('Piutang usaha'), target = get('Target piutang (RKAP)');
  if (revGrowth !== null) ratios.push(['Pertumbuhan pendapatan', `${fmt(revGrowth)}%`]);
  if (opexGrowth !== null) ratios.push(['Pertumbuhan beban usaha', `${fmt(opexGrowth)}%`]);
  if (ca !== null && cl !== null) ratios.push(['Modal kerja bersih', fmt(ca - cl)]);
  if (ca !== null && cl > 0) ratios.push(['Current ratio', `${fmt(ca / cl)}x`]);
  if (tl !== null && eq > 0) ratios.push(['DER', `${fmt(tl / eq)}x`]);
  if (ar !== null && target > 0) ratios.push(['RTC piutang', `${fmt((ar / target) * 100)}%`]);

  const list = rows => rows.map(([label, v]) => `• **${label}:** ${typeof v === 'number' ? fmt(v) : v}`).join('\n');
  const findings = Array.isArray(ctx.findings) ? ctx.findings.filter(f => typeof f === 'string' && f) : [];
  return [
    title,
    `**Angka laporan**${ctx.currency ? ` (${ctx.currency})` : ''}\n${list(figures)}`,
    ratios.length ? `**Hasil hitung**\n${list(ratios)}` : '',
    findings.length ? `**Temuan otomatis**\n${findings.map((f, i) => `${i + 1}. ${f}`).join('\n')}` : '',
    'Pos yang tidak disebut di atas belum ada angkanya.'
  ].filter(Boolean).join('\n\n');
}

module.exports = { isSampleContext, mentionsSample, answerFromFigures };
