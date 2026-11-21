#!/usr/bin/env node
/**
 * Domain availability checker — no API key required.
 *
 * Primary:  RDAP (RFC 9083) — checks the registry directly.
 * Fallback: WHOIS over TCP port 43 — used when RDAP doesn't know the TLD.
 *
 * Usage:
 *   node check_domains.mjs google.com yandex.ru
 *   node check_domains.mjs --file domains.txt
 *   cat domains.txt | node check_domains.mjs -
 *
 * Options:
 *   --file, -f FILE     read domains from a text file (one per line)
 *   -                   read domains from stdin
 *   --concurrency, -c N parallel requests (default: 10)
 *   --timeout, -t N     per-request timeout in seconds (default: 10)
 *   --csv               output as CSV (status,domain)
 */

import * as fs from "node:fs";
import * as net from "node:net";
import * as readline from "node:readline";

// ── Config ───────────────────────────────────────────────────────────────────

const RDAP_BOOTSTRAP = "https://rdap.org/domain/";

const WHOIS_SERVERS = {
  com:  "whois.verisign-grs.com",
  net:  "whois.verisign-grs.com",
  org:  "whois.pir.org",
  io:   "whois.nic.io",
  app:  "whois.nic.google",
  dev:  "whois.nic.google",
  page: "whois.nic.google",
  ai:   "whois.nic.ai",
  co:   "whois.nic.co",
  me:   "whois.nic.me",
  ru:   "whois.tcinet.ru",
  su:   "whois.tcinet.ru",
  info: "whois.afilias.net",
  biz:  "whois.biz",
  us:   "whois.nic.us",
  de:   "whois.denic.de",
  uk:   "whois.nic.uk",
  eu:   "whois.eu",
  fr:   "whois.nic.fr",
  nl:   "whois.domain-registry.nl",
  ca:   "whois.cira.ca",
  au:   "whois.auda.org.au",
};

const NOT_FOUND_PHRASES = [
  "no match",
  "not found",
  "no entries found",
  "domain not found",
  "no data found",
  "object does not exist",
  "status: available",
  "no object found",
  "this domain name has not been registered",
  "available for registration",
];

// ── Colors ───────────────────────────────────────────────────────────────────

const C = process.stdout.isTTY;
const GREEN  = C ? "\x1b[32m" : "";
const RED    = C ? "\x1b[31m" : "";
const YELLOW = C ? "\x1b[33m" : "";
const RESET  = C ? "\x1b[0m"  : "";

const LABEL = {
  FREE:    `${GREEN}[ FREE  ]${RESET}`,
  TAKEN:   `${RED}[ TAKEN ]${RESET}`,
  UNKNOWN: `${YELLOW}[   ?   ]${RESET}`,
  ERROR:   `${YELLOW}[ ERROR ]${RESET}`,
};

// ── RDAP ─────────────────────────────────────────────────────────────────────

async function rdapCheck(domain, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(RDAP_BOOTSTRAP + domain, {
      signal: controller.signal,
      headers: { Accept: "application/rdap+json" },
    });

    if (res.ok) {
      await res.body?.cancel();
      return { domain, status: "TAKEN" };
    }

    if (res.status === 404) {
      try {
        const data = await res.json();
        if ("errorCode" in data || "title" in data) {
          return { domain, status: "FREE" };
        }
      } catch {
        // non-JSON — TLD not supported by rdap.org
      }
      return null;
    }

    if (res.status === 400 || res.status === 422) return null;

    await res.body?.cancel();
    return { domain, status: "ERROR", detail: `HTTP ${res.status}` };
  } catch (err) {
    if (err.name === "AbortError") return { domain, status: "ERROR", detail: "timeout" };
    return null; // network error → try WHOIS
  } finally {
    clearTimeout(timer);
  }
}

// ── WHOIS ────────────────────────────────────────────────────────────────────

function whoisQuery(server, query, timeoutMs) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const socket = net.createConnection({ host: server, port: 43 });
    const timer = setTimeout(() => socket.destroy(new Error("timeout")), timeoutMs);

    socket.on("connect", () => socket.write(`${query}\r\n`));
    socket.on("data", (chunk) => chunks.push(chunk));
    socket.on("end", () => {
      clearTimeout(timer);
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    socket.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function discoverWhoisServer(tld, timeoutMs) {
  try {
    const resp = await whoisQuery("whois.iana.org", tld, timeoutMs);
    for (const line of resp.split("\n")) {
      const trimmed = line.trim().toLowerCase();
      if (trimmed.startsWith("whois:")) {
        const server = trimmed.split(":")[1]?.trim();
        if (server) return server;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function whoisCheck(domain, timeoutMs) {
  const tld = domain.split(".").pop().toLowerCase();
  const server = WHOIS_SERVERS[tld] ?? (await discoverWhoisServer(tld, timeoutMs));

  if (!server) return { domain, status: "UNKNOWN", detail: "no whois server found" };

  try {
    const resp = await whoisQuery(server, domain, timeoutMs);
    const lower = resp.toLowerCase();
    const isFree = NOT_FOUND_PHRASES.some((p) => lower.includes(p));
    return { domain, status: isFree ? "FREE" : "TAKEN", detail: "whois" };
  } catch (err) {
    return { domain, status: "ERROR", detail: `whois: ${err.message}` };
  }
}

// ── Check ─────────────────────────────────────────────────────────────────────

async function check(domain, timeoutMs) {
  domain = domain.trim().toLowerCase();
  const rdap = await rdapCheck(domain, timeoutMs);
  return rdap ?? whoisCheck(domain, timeoutMs);
}

// ── Concurrency pool ─────────────────────────────────────────────────────────

async function pLimit(tasks, concurrency) {
  const results = new Array(tasks.length);
  let idx = 0;
  const worker = async () => {
    while (idx < tasks.length) {
      const i = idx++;
      results[i] = await tasks[i]();
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return results;
}

// ── CLI ───────────────────────────────────────────────────────────────────────

async function readStdin() {
  const rl = readline.createInterface({ input: process.stdin });
  const lines = [];
  for await (const line of rl) {
    const t = line.trim();
    if (t && !t.startsWith("#")) lines.push(t);
  }
  return lines;
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const domains = [];
  let file = null, concurrency = 10, timeout = 10, csv = false, stdin = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--file" || a === "-f")        file = args[++i];
    else if (a === "--concurrency" || a === "-c") concurrency = parseInt(args[++i], 10);
    else if (a === "--timeout"     || a === "-t") timeout     = parseInt(args[++i], 10);
    else if (a === "--csv")   csv   = true;
    else if (a === "-")       stdin = true;
    else if (!a.startsWith("-")) domains.push(a);
  }

  return { domains, file, concurrency, timeout, csv, stdin };
}

async function main() {
  const { domains: cli, file, concurrency, timeout, csv, stdin } = parseArgs(process.argv);
  const all = [];

  if (stdin) all.push(...await readStdin());
  if (file)  all.push(...fs.readFileSync(file, "utf8").split("\n").map(l => l.trim()).filter(l => l && !l.startsWith("#")));
  all.push(...cli);

  const domains = [...new Set(all.filter(d => d && !d.startsWith("#")))];

  if (!domains.length) {
    console.error("Usage: node check_domains.mjs [--file FILE] [--csv] [--concurrency N] [--timeout N] [DOMAIN ...]");
    process.exit(1);
  }

  const ms = timeout * 1000;

  if (csv) {
    console.log("status,domain");
  } else {
    console.log(`\nChecking ${domains.length} domain(s) via RDAP (no API key)...\n`);
  }

  const results = await pLimit(domains.map(d => () => check(d, ms)), concurrency);

  for (const r of results) {
    if (csv) {
      console.log(`${r.status},${r.domain}`);
    } else {
      const suffix = r.detail ? `  (${r.detail})` : "";
      console.log(`  ${LABEL[r.status]}  ${r.domain}${suffix}`);
    }
  }

  if (!csv) {
    const free  = results.filter(r => r.status === "FREE").length;
    const taken = results.filter(r => r.status === "TAKEN").length;
    console.log(`\n  ${GREEN}${free} free${RESET}  ·  ${RED}${taken} taken${RESET}  ·  ${results.length - free - taken} unknown\n`);
  }
}

main().catch(err => { console.error(err); process.exit(1); });
