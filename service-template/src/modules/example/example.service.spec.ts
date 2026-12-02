import { AppException } from '../../common/errors/app.exception';
import { ExampleService } from './example.service';

describe('ExampleService', () => {
  const service = new ExampleService();

  it('echoes the text and increases the version', () => {
    const result = service.echo({ text: 'hi', version: 1 });
    expect(result.text).toBe('hi');
    expect(result.version).toBe(2);
  });

  it('refuses the forbidden text with a BUSINESS_RULE error', () => {
    try {
      service.echo({ text: 'Forbidden', version: 0 });
      fail('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(AppException);
      expect((e as AppException).code).toBe('BUSINESS_RULE');
      expect((e as AppException).reason).toBe('INVALID_STATE');
    }
  });
});
