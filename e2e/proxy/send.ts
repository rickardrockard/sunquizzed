import { request as http, type IncomingMessage, type OutgoingHttpHeaders } from 'node:http';
import { request as https } from 'node:https';

/**
 * Sends a request with any headers, also those that a browser would not let a page set. `target`
 * replaces what the request line names.
 */
export function send(
  url: string,
  method: string,
  headers: OutgoingHttpHeaders,
  body?: string,
  target?: string,
): Promise<{ status: number; body: string; location?: string }> {
  return new Promise((resolve, reject) => {
    const start = url.startsWith('https:') ? https : http;
    const read = (response: IncomingMessage) => {
      let text = '';
      response.on('data', (chunk) => (text += chunk));
      response.on('end', () =>
        resolve({ status: response.statusCode!, body: text, location: response.headers.location }),
      );
    };
    const options = { method, headers, rejectUnauthorized: false, agent: false as const };
    const request = start(url, target ? { ...options, path: target } : options, read);
    request.on('upgrade', (response, socket) => {
      socket.destroy();
      resolve({ status: response.statusCode!, body: '' });
    });
    request.on('error', reject);
    request.end(body);
  });
}
