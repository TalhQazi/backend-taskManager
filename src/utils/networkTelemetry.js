/**
 * Real-time LAN Card (NIC) capacity and load telemetry.
 *
 * Collects actual hardware/OS interface link speeds (capacity in Mbps) and
 * real-time RX/TX byte deltas (current load in Mbps and % of capacity).
 * Supports Linux (/sys/class/net + /proc/net/dev) and Windows (Get-NetAdapter /
 * Get-NetAdapterStatistics via PowerShell). Never fabricates speeds or traffic.
 */

const os = require("os");
const fs = require("fs");
const path = require("path");
const { exec } = require("child_process");

const SAMPLE_TTL_WARMUP_MS = 350;

// Stores previous interface byte counters keyed by interface name
const prevSamples = new Map();

function runCmd(cmd, timeout = 5000) {
  return new Promise((resolve) => {
    try {
      exec(cmd, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
        resolve({
          ok: !err,
          out: String(stdout || ""),
          err: String((err && err.message) || stderr || ""),
        });
      });
    } catch (e) {
      resolve({ ok: false, out: "", err: e.message });
    }
  });
}

function safeReadTrim(filePath) {
  try {
    return fs.readFileSync(filePath, "utf8").trim();
  } catch {
    return null;
  }
}

function getOsAddressesMap() {
  const map = new Map();
  const nets = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(nets)) {
    if (!Array.isArray(addrs)) continue;
    const valid = addrs.filter((a) => !a.internal);
    if (valid.length === 0) continue;
    const v4 = valid.find((a) => a.family === "IPv4" || a.family === 4);
    const v6 = valid.find((a) => a.family === "IPv6" || a.family === 6);
    map.set(name, {
      ipv4: v4 ? v4.address : "",
      ipv6: v6 ? v6.address : "",
      mac: (v4 || v6 || valid[0])?.mac || "",
    });
  }
  return map;
}

function parseLinkSpeedMbps(raw) {
  if (raw == null) return null;
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  const str = String(raw).trim();
  if (!str) return null;
  const gMatch = str.match(/^([\d.]+)\s*gbps$/i);
  if (gMatch) return Math.round(parseFloat(gMatch[1]) * 1000);
  const mMatch = str.match(/^([\d.]+)\s*mbps$/i);
  if (mMatch) return Math.round(parseFloat(mMatch[1]));
  const kMatch = str.match(/^([\d.]+)\s*kbps$/i);
  if (kMatch) return Number((parseFloat(kMatch[1]) / 1000).toFixed(2));
  const num = Number(str);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function isVirtualInterfaceName(name) {
  return /^(lo|docker\d*|br-|veth|virbr|tun\d*|tap\d*|wg\d*|tailscale|zt|Loopback|isatap|Teredo|Bluetooth)/i.test(
    String(name || "")
  );
}

function readLinuxProcNetDev() {
  const result = new Map();
  const raw = safeReadTrim("/proc/net/dev");
  if (!raw) return result;
  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    if (!line.includes(":")) continue;
    const [ifPart, statsPart] = line.split(":");
    const name = ifPart.trim();
    const nums = statsPart.trim().split(/\s+/).map(Number);
    if (nums.length >= 12) {
      result.set(name, {
        rxBytes: nums[0] || 0,
        rxPackets: nums[1] || 0,
        rxErrors: nums[2] || 0,
        rxDropped: nums[3] || 0,
        txBytes: nums[8] || 0,
        txPackets: nums[9] || 0,
        txErrors: nums[10] || 0,
        txDropped: nums[11] || 0,
      });
    }
  }
  return result;
}

async function collectLinuxInterfacesRaw() {
  const addrMap = getOsAddressesMap();
  const procMap = readLinuxProcNetDev();
  const sysNetDir = "/sys/class/net";
  let ifaceNames = [];

  try {
    ifaceNames = fs.readdirSync(sysNetDir);
  } catch {
    ifaceNames = [...new Set([...addrMap.keys(), ...procMap.keys()])];
  }

  const items = [];
  for (const name of ifaceNames) {
    if (name === "lo" || isVirtualInterfaceName(name)) continue;

    const baseDir = path.join(sysNetDir, name);
    const hasDevice = fs.existsSync(path.join(baseDir, "device"));
    const operStateRaw = safeReadTrim(path.join(baseDir, "operstate"));
    const carrierRaw = safeReadTrim(path.join(baseDir, "carrier"));
    const speedRaw = safeReadTrim(path.join(baseDir, "speed"));
    const duplexRaw = safeReadTrim(path.join(baseDir, "duplex"));
    const macRaw = safeReadTrim(path.join(baseDir, "address"));
    const addrInfo = addrMap.get(name);

    // Keep physical NICs and interfaces that have an assigned non-internal IP
    if (!hasDevice && !addrInfo) continue;

    let capacityMbps = parseLinkSpeedMbps(speedRaw);
    if (capacityMbps == null && operStateRaw === "up") {
      const et = await runCmd(`ethtool ${name} 2>/dev/null | grep -i "Speed:"`, 2000);
      if (et.ok && et.out) {
        const sp = et.out.match(/Speed:\s*([\d.]+\s*[GMK]b\/s|[\d]+Mb\/s)/i);
        if (sp) {
          capacityMbps = parseLinkSpeedMbps(sp[1].replace("/s", "ps"));
        }
      }
    }

    const procStats = procMap.get(name);
    const rxBytesSys = Number(safeReadTrim(path.join(baseDir, "statistics", "rx_bytes")));
    const txBytesSys = Number(safeReadTrim(path.join(baseDir, "statistics", "tx_bytes")));
    const rxErrSys = Number(safeReadTrim(path.join(baseDir, "statistics", "rx_errors")));
    const txErrSys = Number(safeReadTrim(path.join(baseDir, "statistics", "tx_errors")));

    const rxBytes = Number.isFinite(rxBytesSys) && rxBytesSys >= 0 ? rxBytesSys : procStats?.rxBytes || 0;
    const txBytes = Number.isFinite(txBytesSys) && txBytesSys >= 0 ? txBytesSys : procStats?.txBytes || 0;

    items.push({
      name,
      description: hasDevice ? "Physical Network Adapter" : "Network Interface",
      isPhysical: hasDevice,
      operState: operStateRaw || (addrInfo ? "up" : "unknown"),
      carrierUp: carrierRaw === "1" || operStateRaw === "up",
      duplex: duplexRaw || "unknown",
      mac: (macRaw && macRaw !== "00:00:00:00:00:00" ? macRaw : addrInfo?.mac) || "",
      ipv4: addrInfo?.ipv4 || "",
      ipv6: addrInfo?.ipv6 || "",
      capacityMbps,
      rxBytes,
      txBytes,
      rxErrors: Number.isFinite(rxErrSys) ? rxErrSys : procStats?.rxErrors || 0,
      txErrors: Number.isFinite(txErrSys) ? txErrSys : procStats?.txErrors || 0,
    });
  }

  return items;
}

async function collectWindowsInterfacesRaw() {
  const addrMap = getOsAddressesMap();
  const psScript = [
    "$ErrorActionPreference='SilentlyContinue'",
    "$adapters = Get-NetAdapter | Select-Object Name,InterfaceDescription,Status,LinkSpeed,FullDuplex,MacAddress,Virtual",
    "$stats = Get-NetAdapterStatistics | Select-Object Name,ReceivedBytes,SentBytes,ReceivedPacketErrors,OutboundPacketErrors",
    "@{ adapters = @($adapters); stats = @($stats) } | ConvertTo-Json -Depth 4",
  ].join("; ");

  const res = await runCmd(`powershell -NoProfile -Command "${psScript}"`, 6000);
  if (!res.ok || !res.out.trim()) {
    // Fallback strictly from os.networkInterfaces (no speed available)
    const fallback = [];
    for (const [name, addrInfo] of addrMap.entries()) {
      if (isVirtualInterfaceName(name)) continue;
      fallback.push({
        name,
        description: "Network Adapter",
        isPhysical: true,
        operState: "up",
        carrierUp: true,
        duplex: "unknown",
        mac: addrInfo.mac || "",
        ipv4: addrInfo.ipv4 || "",
        ipv6: addrInfo.ipv6 || "",
        capacityMbps: null,
        rxBytes: 0,
        txBytes: 0,
        rxErrors: 0,
        txErrors: 0,
      });
    }
    return fallback;
  }

  let parsed = {};
  try {
    parsed = JSON.parse(res.out);
  } catch {
    return [];
  }

  const adapters = Array.isArray(parsed.adapters) ? parsed.adapters : [];
  const stats = Array.isArray(parsed.stats) ? parsed.stats : [];
  const statsByName = new Map(stats.map((s) => [String(s.Name || ""), s]));

  const items = [];
  for (const a of adapters) {
    const name = String(a.Name || "").trim();
    if (!name || isVirtualInterfaceName(name)) continue;

    const addrInfo = addrMap.get(name);
    const isUp = String(a.Status || "").toLowerCase() === "up";
    if (!isUp && a.Virtual) continue;

    const st = statsByName.get(name);
    const capacityMbps = parseLinkSpeedMbps(a.LinkSpeed);
    const isPhysical = a.Virtual === false || (a.Virtual == null && !isVirtualInterfaceName(name));

    items.push({
      name,
      description: String(a.InterfaceDescription || "Network Adapter").trim(),
      isPhysical,
      operState: isUp ? "up" : String(a.Status || "down").toLowerCase(),
      carrierUp: isUp,
      duplex: a.FullDuplex === true ? "full" : a.FullDuplex === false ? "half" : "unknown",
      mac: String(a.MacAddress || addrInfo?.mac || "").trim(),
      ipv4: addrInfo?.ipv4 || "",
      ipv6: addrInfo?.ipv6 || "",
      capacityMbps,
      rxBytes: Number(st?.ReceivedBytes) || 0,
      txBytes: Number(st?.SentBytes) || 0,
      rxErrors: Number(st?.ReceivedPacketErrors) || 0,
      txErrors: Number(st?.OutboundPacketErrors) || 0,
    });
  }

  return items;
}

async function sampleRawOnce() {
  const platform = os.platform();
  if (platform === "linux") return collectLinuxInterfacesRaw();
  if (platform === "win32") return collectWindowsInterfacesRaw();

  // macOS / generic fallback
  const addrMap = getOsAddressesMap();
  const list = [];
  for (const [name, info] of addrMap.entries()) {
    if (isVirtualInterfaceName(name)) continue;
    list.push({
      name,
      description: "Network Interface",
      isPhysical: true,
      operState: "up",
      carrierUp: true,
      duplex: "unknown",
      mac: info.mac || "",
      ipv4: info.ipv4 || "",
      ipv6: info.ipv6 || "",
      capacityMbps: null,
      rxBytes: 0,
      txBytes: 0,
      rxErrors: 0,
      txErrors: 0,
    });
  }
  return list;
}

/**
 * Computes real LAN card capacities and live RX/TX load across host NICs.
 */
async function getNetworkHealth() {
  let now = Date.now();
  let currentList = await sampleRawOnce();

  // On cold start (no prior sample), take a quick follow-up reading so initial UI load shows live throughput.
  const hasAnyPrior = currentList.some((iface) => prevSamples.has(iface.name));
  if (!hasAnyPrior && currentList.length > 0) {
    for (const iface of currentList) {
      prevSamples.set(iface.name, { rxBytes: iface.rxBytes, txBytes: iface.txBytes, ts: now });
    }
    await new Promise((r) => setTimeout(r, SAMPLE_TTL_WARMUP_MS));
    now = Date.now();
    currentList = await sampleRawOnce();
  }

  const interfaces = currentList.map((iface) => {
    const prev = prevSamples.get(iface.name);
    let rxMbps = 0;
    let txMbps = 0;

    if (prev && now > prev.ts) {
      const elapsedSec = (now - prev.ts) / 1000;
      const rxDelta = iface.rxBytes >= prev.rxBytes ? iface.rxBytes - prev.rxBytes : 0;
      const txDelta = iface.txBytes >= prev.txBytes ? iface.txBytes - prev.txBytes : 0;
      rxMbps = Number((((rxDelta * 8) / elapsedSec) / 1_000_000).toFixed(3));
      txMbps = Number((((txDelta * 8) / elapsedSec) / 1_000_000).toFixed(3));
    }

    prevSamples.set(iface.name, { rxBytes: iface.rxBytes, txBytes: iface.txBytes, ts: now });

    const totalMbps = Number((rxMbps + txMbps).toFixed(3));
    const capacityMbps = iface.capacityMbps;
    const loadPercent =
      capacityMbps && capacityMbps > 0
        ? Number(Math.min(100, (totalMbps / capacityMbps) * 100).toFixed(2))
        : null;

    return {
      name: iface.name,
      description: iface.description,
      isPhysical: iface.isPhysical,
      operState: iface.operState,
      carrierUp: iface.carrierUp,
      duplex: iface.duplex,
      mac: iface.mac,
      ipv4: iface.ipv4,
      ipv6: iface.ipv6,
      capacityMbps,
      rxMbps,
      txMbps,
      totalMbps,
      loadPercent,
      rxBytesTotal: iface.rxBytes,
      txBytesTotal: iface.txBytes,
      rxErrors: iface.rxErrors,
      txErrors: iface.txErrors,
    };
  });

  // Sort: active physical interfaces with IP & highest speed first
  interfaces.sort((a, b) => {
    const score = (i) =>
      (i.operState === "up" ? 1000 : 0) +
      (i.isPhysical ? 500 : 0) +
      (i.ipv4 ? 200 : 0) +
      (i.capacityMbps ? 100 : 0);
    return score(b) - score(a);
  });

  const activeInterfaces = interfaces.filter((i) => i.operState === "up");
  const primary =
    activeInterfaces.find((i) => i.isPhysical && i.ipv4) ||
    activeInterfaces.find((i) => i.capacityMbps) ||
    activeInterfaces[0] ||
    interfaces[0] ||
    null;

  // Aggregate across active physical NICs (falling back to all active NICs if none marked physical)
  const pool = activeInterfaces.some((i) => i.isPhysical && i.capacityMbps)
    ? activeInterfaces.filter((i) => i.isPhysical)
    : activeInterfaces;

  const totalCapacityMbps = pool.reduce((sum, i) => sum + (i.capacityMbps || 0), 0);
  const rxMbps = Number(pool.reduce((sum, i) => sum + (i.rxMbps || 0), 0).toFixed(3));
  const txMbps = Number(pool.reduce((sum, i) => sum + (i.txMbps || 0), 0).toFixed(3));
  const totalMbps = Number((rxMbps + txMbps).toFixed(3));
  const availableMbps = totalCapacityMbps > 0 ? Number(Math.max(totalCapacityMbps - totalMbps, 0).toFixed(3)) : 0;
  const loadPercent =
    totalCapacityMbps > 0 ? Number(Math.min(100, (totalMbps / totalCapacityMbps) * 100).toFixed(2)) : null;

  let status = "healthy";
  if (interfaces.length === 0) {
    status = "unavailable";
  } else if (activeInterfaces.length === 0) {
    status = "down";
  } else if (loadPercent !== null && loadPercent >= 90) {
    status = "critical";
  } else if (loadPercent !== null && loadPercent >= 70) {
    status = "warning";
  }

  return {
    collectedAt: new Date(now).toISOString(),
    hostname: os.hostname(),
    platform: os.platform(),
    summary: {
      primaryName: primary?.name || "None",
      primaryDescription: primary?.description || "",
      primaryIpv4: primary?.ipv4 || "",
      interfaceCount: interfaces.length,
      activeCount: activeInterfaces.length,
      totalCapacityMbps,
      rxMbps,
      txMbps,
      totalMbps,
      availableMbps,
      loadPercent,
      status,
    },
    interfaces,
  };
}

module.exports = { getNetworkHealth };
