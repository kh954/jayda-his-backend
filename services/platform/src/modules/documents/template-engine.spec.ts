import { AppException } from '../../common/errors/app.exception';
import {
  assertTemplateConsistent,
  normaliseParams,
  renderMessage,
} from '../notifications/message-text';
import {
  assertSafeTemplate,
  escapeHtml,
  fill,
  placeholdersOf,
  wrapPage,
} from './template-engine';

const reasonOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as AppException).reason;
  }
  return null;
};

describe('document template engine', () => {
  it('lists placeholders once, sorted, including dotted names', () => {
    expect(placeholdersOf('{{ b }} {{a}} {{ patient.name }} {{b}}')).toEqual([
      'a',
      'b',
      'patient.name',
    ]);
  });

  it('fills values and escapes HTML', () => {
    const out = fill('<p>{{ name }}</p><p>{{ p.age }}</p>', {
      name: '<script>x</script>',
      p: { age: 31 },
    });
    expect(out).toBe('<p>&lt;script&gt;x&lt;/script&gt;</p><p>31</p>');
    expect(escapeHtml(`"'&`)).toBe('&quot;&#39;&amp;');
  });

  it('reports every missing value', () => {
    try {
      fill('{{ a }} {{ b }} {{ c }}', { a: 'x', c: null });
      fail('should throw');
    } catch (e) {
      expect((e as AppException).reason).toBe('MISSING_TEMPLATE_DATA');
      expect((e as AppException).details).toEqual({ missing: ['b', 'c'] });
    }
  });

  it('refuses objects and arrays as values', () => {
    expect(reasonOf(() => fill('{{ a }}', { a: { x: 1 } }))).toBe(
      'INVALID_TEMPLATE_DATA',
    );
    expect(reasonOf(() => fill('{{ a }}', { a: [1] }))).toBe(
      'INVALID_TEMPLATE_DATA',
    );
  });

  it.each([
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '<a href="javascript:alert(1)">x</a>',
    '<iframe src="x"></iframe>',
    '{{ two words }}',
  ])('refuses unsafe template %s', (body) => {
    expect(reasonOf(() => assertSafeTemplate(body))).toBe('UNSAFE_TEMPLATE');
  });

  it('accepts a normal Arabic template', () => {
    expect(() =>
      assertSafeTemplate('<h1 style="text-align:center">تصريح {{ mrn }}</h1>'),
    ).not.toThrow();
  });

  it('wraps Arabic pages right-to-left with the paper size', () => {
    const page = wrapPage('<p>x</p>', {
      title: 'T<1>',
      locale: 'AR',
      paperSize: 'LABEL',
    });
    expect(page).toContain('dir="rtl"');
    expect(page).toContain('size: 50mm 25mm');
    expect(page).toContain('<title>T&lt;1&gt;</title>');
    expect(
      wrapPage('', { title: 't', locale: 'EN', paperSize: 'A4' }),
    ).toContain('dir="ltr"');
  });
});

describe('notification message rules', () => {
  it('params must match the bodies exactly', () => {
    expect(() =>
      assertTemplateConsistent(
        'IN_APP',
        ['room'],
        ['غرفة {{ room }}', 'Room {{room}}'],
      ),
    ).not.toThrow();
    expect(
      reasonOf(() =>
        assertTemplateConsistent('IN_APP', ['room', 'extra'], ['{{ room }}']),
      ),
    ).toBe('TEMPLATE_PARAMS_MISMATCH');
    expect(
      reasonOf(() => assertTemplateConsistent('IN_APP', [], ['{{ room }}'])),
    ).toBe('TEMPLATE_PARAMS_MISMATCH');
  });

  it('SMS and WhatsApp refuse clinical or identifying params, in-app allows them', () => {
    for (const p of [
      'diagnosis',
      'labResult',
      'nationalId',
      'patientName',
      'mrn',
    ]) {
      expect(
        reasonOf(() => assertTemplateConsistent('SMS', [p], [`{{ ${p} }}`])),
      ).toBe('SENSITIVE_PARAM');
    }
    expect(() =>
      assertTemplateConsistent('IN_APP', ['mrn'], ['{{ mrn }}']),
    ).not.toThrow();
    expect(() =>
      assertTemplateConsistent(
        'WHATSAPP',
        ['clinicName', 'available'],
        ['{{ clinicName }} {{ available }}'],
      ),
    ).not.toThrow();
  });

  it('normalises params to strings and reports every problem', () => {
    expect(normaliseParams(['a', 'n'], { a: 'x', n: 5 })).toEqual({
      a: 'x',
      n: '5',
    });
    try {
      normaliseParams(['a', 'b', 'c'], { a: '', c: { x: 1 }, z: 1 });
      fail('should throw');
    } catch (e) {
      expect((e as AppException).reason).toBe('INVALID_PARAMS');
      expect((e as AppException).details).toMatchObject({
        missing: ['a', 'b'],
        unexpected: ['z'],
        invalid: ['c'],
      });
    }
    expect(reasonOf(() => normaliseParams(['a'], { a: 'x'.repeat(101) }))).toBe(
      'INVALID_PARAMS',
    );
  });

  it('renders plain text without escaping', () => {
    expect(
      renderMessage('Room {{ r }} at {{t}}', { r: '1<2', t: '10:00' }),
    ).toBe('Room 1<2 at 10:00');
  });
});
