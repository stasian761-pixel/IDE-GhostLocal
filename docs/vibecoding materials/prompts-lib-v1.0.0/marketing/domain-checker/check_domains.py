#!/usr/bin/env python3
"""
Domain availability checker — no API key required.

Primary:  RDAP (RFC 9083) — checks the registry directly.
Fallback: WHOIS over TCP port 43 — used when RDAP doesn't know the TLD.

Both methods check *registration*, not DNS — so a parked domain with no
website is still correctly reported as TAKEN.

Usage:
    python3 check_domains.py google.com yandex.ru
    python3 check_domains.py --file domains.txt
    cat domains.txt | python3 check_domains.py -

Options:
    --file FILE       read domains from a text file (one per line)
    -                 read domains from stdin
    --concurrency N   parallel requests (default: 10)
    --timeout N       per-request timeout in seconds (default: 10)
    --csv             output as CSV (status,domain)
"""

import argparse
import concurrent.futures
import socket
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass
from enum import Enum

RDAP_BOOTSTRAP = "https://rdap.org/domain/{domain}"

# ANSI colors (disabled automatically when not a TTY)
USE_COLOR = sys.stdout.isatty()

GREEN = "\033[32m" if USE_COLOR else ""
RED = "\033[31m" if USE_COLOR else ""
YELLOW = "\033[33m" if USE_COLOR else ""
RESET = "\033[0m" if USE_COLOR else ""


class Status(Enum):
    FREE = "FREE"
    TAKEN = "TAKEN"
    UNKNOWN = "UNKNOWN"
    ERROR = "ERROR"


@dataclass
class Result:
    domain: str
    status: Status
    detail: str = ""


def rdap_check(domain: str, timeout: int) -> Result:
    url = RDAP_BOOTSTRAP.format(domain=domain)
    req = urllib.request.Request(url, headers={"Accept": "application/rdap+json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            resp.read()  # drain body
            return Result(domain, Status.TAKEN)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            # A real "domain not registered" RDAP 404 contains a JSON body with
            # an "errorCode" field. An empty/non-JSON 404 means rdap.org doesn't
            # know the TLD — fall through to WHOIS in that case.
            try:
                body = e.read().decode(errors="replace").strip()
                import json as _json
                data = _json.loads(body)
                if "errorCode" in data or "title" in data:
                    return Result(domain, Status.FREE)
            except Exception:
                pass
            # Empty or non-RDAP body → TLD not supported, try WHOIS
            return None  # type: ignore[return-value]
        if e.code in (400, 422):
            return None  # type: ignore[return-value]
        return Result(domain, Status.ERROR, f"HTTP {e.code}")
    except urllib.error.URLError as e:
        reason = str(e.reason)
        if "Name or service not known" in reason or "nodename nor servname" in reason:
            return None  # type: ignore[return-value]
        return Result(domain, Status.ERROR, reason)
    except Exception as e:
        return Result(domain, Status.ERROR, str(e))


# Known WHOIS servers per TLD. For anything not listed here we ask whois.iana.org
# first to discover the authoritative server.
_WHOIS_SERVERS: dict[str, str] = {
    "com": "whois.verisign-grs.com",
    "net": "whois.verisign-grs.com",
    "org": "whois.pir.org",
    "io":  "whois.nic.io",
    "app": "whois.nic.google",
    "dev": "whois.nic.google",
    "page": "whois.nic.google",
    "ai":  "whois.nic.ai",
    "co":  "whois.nic.co",
    "me":  "whois.nic.me",
    "ru":  "whois.tcinet.ru",
    "su":  "whois.tcinet.ru",
    "info": "whois.afilias.net",
    "biz":  "whois.biz",
    "us":   "whois.nic.us",
    "de":   "whois.denic.de",
    "uk":   "whois.nic.uk",
    "eu":   "whois.eu",
    "fr":   "whois.nic.fr",
    "nl":   "whois.domain-registry.nl",
    "ca":   "whois.cira.ca",
    "au":   "whois.auda.org.au",
}

# Phrases in WHOIS response that indicate the domain is NOT registered.
_NOT_FOUND = (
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
)


def _whois_query(server: str, domain: str, timeout: int) -> str:
    """Raw WHOIS TCP query. Returns response text."""
    with socket.create_connection((server, 43), timeout=timeout) as sock:
        sock.sendall(f"{domain}\r\n".encode())
        chunks = []
        while True:
            chunk = sock.recv(4096)
            if not chunk:
                break
            chunks.append(chunk)
        return b"".join(chunks).decode(errors="replace")


def _discover_whois_server(tld: str, timeout: int) -> str | None:
    """Ask whois.iana.org for the authoritative WHOIS server for a TLD."""
    try:
        resp = _whois_query("whois.iana.org", tld, timeout)
        for line in resp.splitlines():
            line = line.strip().lower()
            if line.startswith("whois:"):
                server = line.split(":", 1)[1].strip()
                if server:
                    return server
    except Exception:
        pass
    return None


def whois_check(domain: str, timeout: int) -> Result:
    tld = domain.rsplit(".", 1)[-1].lower()
    server = _WHOIS_SERVERS.get(tld) or _discover_whois_server(tld, timeout)
    if not server:
        return Result(domain, Status.UNKNOWN, "no whois server found")

    try:
        resp = _whois_query(server, domain, timeout).lower()
    except Exception as e:
        return Result(domain, Status.ERROR, f"whois: {e}")

    if any(phrase in resp for phrase in _NOT_FOUND):
        return Result(domain, Status.FREE, "whois")
    # Response has content but no "not found" phrase → assume registered
    return Result(domain, Status.TAKEN, "whois")


def check(domain: str, timeout: int) -> Result:
    domain = domain.strip().lower()
    if not domain or domain.startswith("#"):
        return None  # type: ignore[return-value]

    result = rdap_check(domain, timeout)
    if result is not None:
        return result
    # RDAP failed or TLD unsupported — fall back to WHOIS (checks registry, not DNS)
    return whois_check(domain, timeout)


STATUS_LABEL = {
    Status.FREE:    f"{GREEN}[ FREE  ]{RESET}",
    Status.TAKEN:   f"{RED}[ TAKEN ]{RESET}",
    Status.UNKNOWN: f"{YELLOW}[   ?   ]{RESET}",
    Status.ERROR:   f"{YELLOW}[ ERROR ]{RESET}",
}


def fmt_result(r: Result, csv_mode: bool) -> str:
    if csv_mode:
        return f"{r.status.value},{r.domain}"
    suffix = f"  ({r.detail})" if r.detail else ""
    return f"  {STATUS_LABEL[r.status]}  {r.domain}{suffix}"


def collect_domains(args) -> list[str]:
    domains: list[str] = []

    if args.stdin:
        domains += [line.strip() for line in sys.stdin if line.strip()]

    if args.file:
        with open(args.file) as f:
            domains += [line.strip() for line in f if line.strip()]

    if args.domains:
        domains += args.domains

    # deduplicate, preserve order
    seen: set[str] = set()
    result = []
    for d in domains:
        if d and not d.startswith("#") and d not in seen:
            seen.add(d)
            result.append(d)
    return result


def main():
    parser = argparse.ArgumentParser(
        description="Check domain availability via RDAP (no API key needed).",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("domains", nargs="*", metavar="DOMAIN")
    parser.add_argument("--file", "-f", metavar="FILE", help="text file with domains (one per line)")
    parser.add_argument("--concurrency", "-c", type=int, default=10, metavar="N")
    parser.add_argument("--timeout", "-t", type=int, default=10, metavar="SEC")
    parser.add_argument("--csv", action="store_true", help="CSV output: status,domain")

    # support "-" as stdin marker
    args = parser.parse_args()
    args.stdin = "-" in args.domains
    args.domains = [d for d in args.domains if d != "-"]

    domains = collect_domains(args)
    if not domains:
        parser.print_help()
        sys.exit(1)

    if args.csv:
        print("status,domain")
    else:
        print(f"\nChecking {len(domains)} domain(s) via RDAP (no API key)...\n")

    results: list[Result] = [None] * len(domains)  # type: ignore[list-item]

    with concurrent.futures.ThreadPoolExecutor(max_workers=args.concurrency) as pool:
        future_to_idx = {
            pool.submit(check, d, args.timeout): i
            for i, d in enumerate(domains)
        }
        for future in concurrent.futures.as_completed(future_to_idx):
            idx = future_to_idx[future]
            try:
                results[idx] = future.result()
            except Exception as e:
                results[idx] = Result(domains[idx], Status.ERROR, str(e))

    for r in results:
        if r is not None:
            print(fmt_result(r, args.csv))

    if not args.csv:
        free = sum(1 for r in results if r and r.status == Status.FREE)
        taken = sum(1 for r in results if r and r.status == Status.TAKEN)
        print(f"\n  {GREEN}{free} free{RESET}  ·  {RED}{taken} taken{RESET}  ·  {len(domains) - free - taken} unknown\n")


if __name__ == "__main__":
    main()
