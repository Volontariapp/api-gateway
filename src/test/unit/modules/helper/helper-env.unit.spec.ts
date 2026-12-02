import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import { NodeEnv } from '@volontariapp/config';
import { isTokenHelperEnabled } from '../../../../modules/helper/helper-env.js';

describe('isTokenHelperEnabled (Unit)', () => {
  it.each([NodeEnv.DEVELOPMENT, NodeEnv.LOCAL])('should load the token helpers in %s', (env) => {
    expect(isTokenHelperEnabled(env)).toBe(true);
  });

  it.each([NodeEnv.PRODUCTION, NodeEnv.TEST])(
    'should never load the token helpers in %s',
    (env) => {
      expect(isTokenHelperEnabled(env)).toBe(false);
    },
  );
});
