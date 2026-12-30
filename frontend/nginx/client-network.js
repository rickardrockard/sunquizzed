// The client's address as the limits count it (ADR 0020): an IPv6 address becomes its /64 network,
// which one home has to itself and can take any number of addresses from. An IPv4 address is kept.
function network(r) {
  const bytes = r.rawVariables.binary_remote_addr;
  if (bytes.length !== 16) {
    return r.remoteAddress;
  }
  // An IPv4 address written as IPv6 (::ffff:192.0.2.1) is that IPv4 address.
  if (bytes.toString('hex', 0, 12) === '00000000000000000000ffff') {
    return `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`;
  }
  const groups = [0, 2, 4, 6].map((i) => bytes.readUInt16BE(i).toString(16));
  return `${groups.join(':')}::`;
}

export default { network };
