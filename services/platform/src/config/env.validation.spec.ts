import { DEV_JWT_SECRET, validateEnv } from './env.validation';

const valid = {
  NODE_ENV: 'development',
  PORT: '3006',
  SERVICE_NAME: 'inventory-service',
  API_PREFIX: 'api/v1/inventory',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: DEV_JWT_SECRET,
  CORS_ORIGIN: 'http://localhost:5173',
};

describe('validateEnv', () => {
  it('accepts a complete configuration and converts PORT to a number', () => {
    expect(validateEnv(valid).PORT).toBe(3006);
  });

  it('refuses to start when a variable is missing', () => {
    const { DATABASE_URL: _omit, ...rest } = valid;
    expect(() => validateEnv(rest)).toThrow(/DATABASE_URL/);
  });

  it('rejects an API_PREFIX that is not api/v1/<service>', () => {
    expect(() => validateEnv({ ...valid, API_PREFIX: 'inventory' })).toThrow(
      /API_PREFIX/,
    );
  });

  it('refuses the development secret in production', () => {
    expect(() => validateEnv({ ...valid, NODE_ENV: 'production' })).toThrow(
      /production/,
    );
  });
});
