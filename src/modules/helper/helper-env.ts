import { NodeEnv } from '@volontariapp/config';

/**
 * The token helpers mint access, admin and internal tokens without authentication:
 * they are only loaded on a developer machine, never in test, production or an unknown env.
 */
export function isTokenHelperEnabled(nodeEnv: NodeEnv): boolean {
  return nodeEnv === NodeEnv.DEVELOPMENT || nodeEnv === NodeEnv.LOCAL;
}
