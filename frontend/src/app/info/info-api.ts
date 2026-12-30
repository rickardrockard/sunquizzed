import { httpResource } from '@angular/common/http';
import { Service } from '@angular/core';

export interface AppInfo {
  message: string;
  /** Which version of the app runs on the server, as `sunquizzed-start version` says it. */
  version?: string;
}

@Service()
export class InfoApi {
  /** Call from an injection context; the request ends with that context. */
  appInfo() {
    return httpResource<AppInfo>(() => ({ url: '/api/info', timeout: 10_000 }), {
      parse: parseAppInfo,
    });
  }
}

function parseAppInfo(body: unknown): AppInfo {
  const { message, version } = (body ?? {}) as Partial<AppInfo>;
  if (typeof message !== 'string') {
    throw new Error('Unexpected response from /api/info');
  }
  return { message, version: typeof version === 'string' ? version : undefined };
}
