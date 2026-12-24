import type { ProxyErrorResponse } from '@fuse/shared';

const notReady: ProxyErrorResponse = { error: 'The Fuse service is not ready yet.' };

export default { fetch: () => Response.json(notReady, { status: 503 }) };
