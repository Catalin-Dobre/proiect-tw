import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client.js';
import {
  decisionError,
  decisionSuccess,
  describeConfig,
  indexBy,
  pendingReviews,
  rejectCommentError,
} from './review.js';

const analysis = (id, status, extra = {}) => ({ id, status, name: `Analiza ${id}`, ...extra });

describe('pendingReviews', () => {
  it('păstrează doar analizele trimise, cele mai vechi primele', () => {
    const analyses = [
      analysis(7, 'SUBMITTED'),
      analysis(2, 'DRAFT'),
      analysis(3, 'SUBMITTED'),
      analysis(4, 'PUBLISHED'),
      analysis(5, 'REJECTED'),
      analysis(6, 'ARCHIVED'),
    ];
    expect(pendingReviews(analyses).map((item) => item.id)).toEqual([3, 7]);
  });

  it('nu modifică lista primită', () => {
    const analyses = [analysis(2, 'SUBMITTED'), analysis(1, 'SUBMITTED')];
    pendingReviews(analyses);
    expect(analyses.map((item) => item.id)).toEqual([2, 1]);
  });
});

describe('describeConfig', () => {
  it('traduce configurația analizei pentru admin', () => {
    expect(
      describeConfig({
        filters: { dateFrom: '2026-01-01', region: 'Nord', channel: 'store' },
        groupBy: 'month',
        metric: 'avgRevenue',
        chartType: 'line',
      }),
    ).toEqual({
      grouping: 'lună',
      metric: 'venit mediu',
      chart: 'linie',
      filters: 'de la: 2026-01-01, regiune: Nord, canal: magazin',
    });
  });

  it('fără filtre și fără configurație nu se strică', () => {
    expect(describeConfig({ groupBy: 'none', metric: 'count', chartType: 'pie' })).toEqual({
      grouping: 'fără grupare',
      metric: 'număr de înregistrări',
      chart: 'circular',
      filters: 'fără filtre',
    });
    expect(describeConfig(undefined)).toEqual({
      grouping: '—',
      metric: '—',
      chart: '—',
      filters: 'fără filtre',
    });
  });

  it('ignoră filtrele goale și afișează ca atare valorile necunoscute', () => {
    expect(
      describeConfig({ filters: { region: '', product: 'Laptop', extra: 'x' }, groupBy: 'zi' }),
    ).toMatchObject({ grouping: 'zi', filters: 'produs: Laptop, extra: x' });
  });
});

describe('indexBy', () => {
  it('face un dicționar id → valoare', () => {
    const map = indexBy(
      [
        { id: 1, email: 'a@x.ro' },
        { id: 2, email: 'b@x.ro' },
      ],
      (user) => user.email,
    );
    expect(map.get(2)).toBe('b@x.ro');
    expect(map.get(3)).toBeUndefined();
  });
});

describe('rejectCommentError', () => {
  it('cere un comentariu care nu e doar spații', () => {
    expect(rejectCommentError('')).toMatch(/motivul respingerii/);
    expect(rejectCommentError('   ')).toMatch(/motivul respingerii/);
    expect(rejectCommentError('Lipsesc filtrele de dată')).toBeNull();
  });
});

describe('decisionError', () => {
  const apiError = (status, extra = {}) =>
    new ApiError({ status, code: 'X', message: 'mesajul serverului', ...extra });

  it('la 409 cere reîncărcarea listei (analiza s-a schimbat între timp)', () => {
    expect(decisionError(apiError(409))).toEqual({
      text: expect.stringContaining('modificată între timp'),
      stale: true,
    });
  });

  it('la 404 cere tot reîncărcarea listei', () => {
    expect(decisionError(apiError(404)).stale).toBe(true);
  });

  it('la 400 arată primul detaliu al serverului, altfel mesajul lui', () => {
    const withDetails = apiError(400, {
      details: [{ field: 'comment', message: 'Comentariul este obligatoriu la respingere' }],
    });
    expect(decisionError(withDetails)).toEqual({
      text: 'Comentariul este obligatoriu la respingere',
      stale: false,
    });
    expect(decisionError(apiError(400)).text).toBe('mesajul serverului');
  });

  it.each([
    [0, /Serverul nu răspunde/],
    [401, /Sesiunea a expirat/],
    [403, /drepturi de administrator/],
    [500, /nu a putut fi salvată/],
  ])('explică eroarea %i fără reîncărcare', (status, expected) => {
    const result = decisionError(apiError(status));
    expect(result.text).toMatch(expected);
    expect(result.stale).toBe(false);
  });
});

describe('decisionSuccess', () => {
  it('confirmă publicarea și respingerea', () => {
    const item = analysis(1, 'SUBMITTED', { name: 'Vânzări Nord' });
    expect(decisionSuccess(item, 'publish')).toMatch(/„Vânzări Nord” a fost publicată/);
    expect(decisionSuccess(item, 'reject')).toMatch(/„Vânzări Nord” a fost respinsă/);
  });
});
