// Regulile cozii de revizuire, fără React, ca să se poată testa direct.

export const SUBMITTED = 'SUBMITTED';

const GROUP_BY = {
  none: 'fără grupare',
  month: 'lună',
  region: 'regiune',
  category: 'categorie',
  channel: 'canal',
};
const METRIC = {
  revenue: 'venit total',
  avgRevenue: 'venit mediu',
  quantity: 'cantitate',
  count: 'număr de înregistrări',
};
const CHART = { bar: 'bare', line: 'linie', pie: 'circular' };
const FILTER = {
  dateFrom: 'de la',
  dateTo: 'până la',
  region: 'regiune',
  category: 'categorie',
  product: 'produs',
  channel: 'canal',
};
const CHANNEL = { online: 'online', store: 'magazin' };

/** Analizele care așteaptă decizia adminului, cele mai vechi primele (id crescător). */
export function pendingReviews(analyses) {
  return analyses.filter((analysis) => analysis.status === SUBMITTED).sort((a, b) => a.id - b.id);
}

/** Configurația analizei, pe înțelesul adminului: { grouping, metric, chart, filters }. */
export function describeConfig(config = {}) {
  const filters = Object.entries(config.filters ?? {})
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => {
      const shown = key === 'channel' ? (CHANNEL[value] ?? value) : value;
      return `${FILTER[key] ?? key}: ${shown}`;
    });

  return {
    grouping: GROUP_BY[config.groupBy] ?? config.groupBy ?? '—',
    metric: METRIC[config.metric] ?? config.metric ?? '—',
    chart: CHART[config.chartType] ?? config.chartType ?? '—',
    filters: filters.length > 0 ? filters.join(', ') : 'fără filtre',
  };
}

/** Dicționar id → valoare, pentru emailul proprietarului și numele setului de date. */
export const indexBy = (items, valueOf) => new Map(items.map((item) => [item.id, valueOf(item)]));

/** Comentariul de respingere e obligatoriu (serverul îl cere la fel). */
export function rejectCommentError(comment) {
  return comment.trim() ? null : 'Scrie motivul respingerii; proprietarul îl va vedea.';
}

/**
 * Mesajul afișat când o decizie nu reușește. `stale: true` înseamnă că analiza nu mai e cea
 * văzută pe ecran și lista trebuie reîncărcată.
 */
export function decisionError(error) {
  switch (error?.status) {
    case 0:
      return { text: 'Serverul nu răspunde. Încearcă din nou.', stale: false };
    case 400:
      return { text: error.details?.[0]?.message ?? error.message, stale: false };
    case 401:
      return { text: 'Sesiunea a expirat. Autentifică-te din nou.', stale: false };
    case 403:
      return { text: 'Nu mai ai drepturi de administrator.', stale: false };
    case 404:
      return { text: 'Analiza nu mai există. Reîncarcă lista.', stale: true };
    case 409:
      return {
        text: 'Analiza a fost modificată între timp de altcineva. Reîncarcă lista și verifică din nou.',
        stale: true,
      };
    default:
      return { text: 'Decizia nu a putut fi salvată. Încearcă din nou.', stale: false };
  }
}

/** Mesajul de confirmare după o decizie reușită. */
export const decisionSuccess = (analysis, action) =>
  action === 'publish'
    ? `Analiza „${analysis.name}” a fost publicată și o pot vedea toți analiștii.`
    : `Analiza „${analysis.name}” a fost respinsă; proprietarul vede motivul și o poate revizui.`;
