/**
 * The address that players are told: the configured public one, or the one this page is open on.
 */
export function joinAddress(publicUrl: string | undefined, origin: string) {
  const url = new URL(publicUrl ?? origin);
  return {
    /** As typed: host and port. */
    host: url.host,
    /** The two parts of `host`, between which it may be broken over two lines. */
    hostname: url.hostname,
    portSuffix: url.port ? `:${url.port}` : '',
    origin: url.origin,
    port: url.port,
    /** On another device, such an address means that device. */
    localOnly: /^(localhost|.*\.localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1?\])\.?$/.test(
      url.hostname,
    ),
    configured: publicUrl !== undefined,
  };
}
