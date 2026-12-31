import { BlockList, isIP } from 'node:net';

const PRIVATE_V4 = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const;
/** Every address outside the global 2000::/3 range, plus the tunnels inside it that can carry a private IPv4. */
const TUNNELS_V6 = [
  ['2001::', 32],
  ['2001:db8::', 32],
  ['2002::', 16],
] as const;

const blockedV4 = new BlockList();
const tunnels = new BlockList();
const globalV6 = new BlockList();
PRIVATE_V4.forEach(([net, prefix]) => blockedV4.addSubnet(net, prefix, 'ipv4'));
TUNNELS_V6.forEach(([net, prefix]) => tunnels.addSubnet(net, prefix, 'ipv6'));
globalV6.addSubnet('2000::', 3, 'ipv6');

export const isPublicAddress = (address: string) => {
  const family = isIP(address);
  if (family === 4) return !blockedV4.check(address, 'ipv4');
  return family === 6 && globalV6.check(address, 'ipv6') && !tunnels.check(address, 'ipv6');
};
