// Erkennt die LAN-IP des Laptops, damit die Handys den Server finden.
import os from 'node:os';

const PRIVATE_PATTERNS = [
  /^192\.168\./,
  /^10\./,
  /^172\.(1[6-9]|2[0-9]|3[0-1])\./,
];

function score(name) {
  const n = name.toLowerCase();
  if (n.includes('vethernet') || n.includes('virtualbox') || n.includes('vmware')
    || n.includes('hyper-v') || n.includes('docker') || n.includes('wsl')
    || n.includes('loopback') || n.includes('tailscale') || n.includes('zerotier')) return 30;
  if (n.includes('wlan') || n.includes('wi-fi') || n.includes('wifi') || n.includes('wl')) return 0;
  if (n.includes('ethernet') || n.includes('eth') || n.includes('en')) return 1;
  return 10;
}

/** Erste private IPv4-Adresse. WLAN wird bevorzugt, virtuelle Adapter zuletzt. */
export function lanIp() {
  const candidates = [];
  const ifaces = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(ifaces)) {
    for (const a of addrs ?? []) {
      const family = a.family === 'IPv4' || a.family === 4;
      if (!family || a.internal) continue;
      if (!PRIVATE_PATTERNS.some((p) => p.test(a.address))) continue;
      let rank = score(name);
      // Bekannte virtuelle Subnetze (VirtualBox Host-Only) nach hinten.
      if (/^192[.]168[.]56[.]/.test(a.address)) rank += 25;
      candidates.push({ name, address: a.address, rank });
    }
  }
  candidates.sort((a, b) => a.rank - b.rank);
  return candidates[0]?.address ?? '127.0.0.1';
}

/** Alle privaten IPv4-Adressen, für den Fall dass die erste nicht passt. */
export function allLanIps() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      const family = a.family === 'IPv4' || a.family === 4;
      if (!family || a.internal) continue;
      if (!PRIVATE_PATTERNS.some((p) => p.test(a.address))) continue;
      out.push({ name, address: a.address });
    }
  }
  return out;
}

export function urls(port) {
  const ip = lanIp();
  return {
    ip,
    port,
    lehrer: `http://localhost:${port}/teacher/`,
    beamer: `http://localhost:${port}/beamer/`,
    join: `http://${ip}:${port}/play/`,
  };
}
