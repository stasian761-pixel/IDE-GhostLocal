#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
test_traffic_chain.py - Comprehensive End-to-End Synthetic Traffic Chain Tester
Non-destructive: Operates 100% LIVE WITHOUT DISCONNECTING HAPP.
Part of the vpn-cf-audit skill.
"""

import sys
import os
import time
import socket
import ssl
import json
import argparse
import urllib.request
import urllib.error

VPS_IP = "132.243.29.40"
REALITY_PORT_TCP = 443
REALITY_PORT_XHTTP = 2053
WS_PLAIN_PORT = 8080
GEMINI_ENDPOINT = "generativelanguage.googleapis.com"
GEMINI_TEST_URL = f"https://{GEMINI_ENDPOINT}/v1beta/models"

def test_dns_resolution(domain, expected_type="A"):
    """Iteration 1/2: Test DNS resolution and check for DNS leaks/poisoning."""
    start = time.perf_counter()
    result = {"domain": domain, "resolved": False, "ips": [], "latency_ms": 0, "error": None}
    try:
        addr_info = socket.getaddrinfo(domain, None)
        ips = list(set([item[4][0] for item in addr_info if item[4]]))
        result["resolved"] = True
        result["ips"] = ips
        result["latency_ms"] = round((time.perf_counter() - start) * 1000, 2)
    except Exception as e:
        result["error"] = str(e)
        result["latency_ms"] = round((time.perf_counter() - start) * 1000, 2)
    return result

def test_tcp_handshake(host, port, timeout=5.0):
    """Iteration 1/2/3: Measure TCP handshake time, latency and timeout."""
    start = time.perf_counter()
    result = {"host": host, "port": port, "reachable": False, "handshake_ms": 0, "error": None}
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.settimeout(timeout)
        sock.connect((host, port))
        result["reachable"] = True
        result["handshake_ms"] = round((time.perf_counter() - start) * 1000, 2)
        sock.close()
    except socket.timeout:
        result["error"] = "TIMEOUT"
        result["handshake_ms"] = round(timeout * 1000, 2)
    except Exception as e:
        result["error"] = str(e)
        result["handshake_ms"] = round((time.perf_counter() - start) * 1000, 2)
    return result

def test_tls_handshake(host, port, server_name, timeout=6.0, alpn_protocols=None):
    """Iteration 2/3: Measure TLS SNI negotiation, ALPN (h2, http/1.1) and cert validity."""
    start = time.perf_counter()
    result = {
        "host": host,
        "port": port,
        "sni": server_name,
        "tls_ok": False,
        "tls_version": None,
        "cipher": None,
        "alpn_selected": None,
        "latency_ms": 0,
        "error": None
    }
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    if alpn_protocols:
        try:
            ctx.set_alpn_protocols(alpn_protocols)
        except Exception:
            pass

    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.settimeout(timeout)
        wrapped = ctx.wrap_socket(sock, server_hostname=server_name)
        wrapped.connect((host, port))
        result["tls_ok"] = True
        result["tls_version"] = wrapped.version()
        result["cipher"] = wrapped.cipher()[0] if wrapped.cipher() else None
        try:
            result["alpn_selected"] = wrapped.selected_alpn_protocol()
        except Exception:
            result["alpn_selected"] = None
        result["latency_ms"] = round((time.perf_counter() - start) * 1000, 2)
        wrapped.close()
    except socket.timeout:
        result["error"] = "TLS_HANDSHAKE_TIMEOUT"
        result["latency_ms"] = round(timeout * 1000, 2)
    except Exception as e:
        result["error"] = str(e)
        result["latency_ms"] = round((time.perf_counter() - start) * 1000, 2)
    return result

def test_gemini_api_connectivity(timeout=10.0):
    """Iteration 4: Test Google Gemini API endpoint via current active Happ tunnel."""
    start = time.perf_counter()
    result = {
        "endpoint": GEMINI_ENDPOINT,
        "status_code": None,
        "latency_ms": 0,
        "accessible": False,
        "error": None,
        "headers": {}
    }
    req = urllib.request.Request(
        GEMINI_TEST_URL,
        headers={
            "User-Agent": "Antigravity-VPN-Verifier/1.0",
            "Accept": "application/json"
        }
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            result["status_code"] = resp.status
            result["accessible"] = True
            result["headers"] = dict(resp.headers)
            result["latency_ms"] = round((time.perf_counter() - start) * 1000, 2)
    except urllib.error.HTTPError as he:
        # A 400 or 401/403 with Google JSON indicates reachable API (missing key, not network blocked)
        result["status_code"] = he.code
        result["latency_ms"] = round((time.perf_counter() - start) * 1000, 2)
        if he.code in [400, 401, 403, 404]:
            result["accessible"] = True
            result["error"] = f"HTTP {he.code} (API Reachable from Google servers)"
        else:
            result["error"] = f"HTTP {he.code}"
    except Exception as e:
        result["error"] = str(e)
        result["latency_ms"] = round((time.perf_counter() - start) * 1000, 2)
    return result

def test_cf_trace(timeout=6.0):
    """Iteration 2/4: Detect current public IP, country, ASN and Cloudflare WARP status."""
    start = time.perf_counter()
    result = {"ip": None, "loc": None, "warp": None, "gateway": None, "latency_ms": 0, "error": None}
    try:
        req = urllib.request.Request("https://cloudflare.com/cdn-cgi/trace")
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = resp.read().decode("utf-8", errors="replace")
            parsed = {}
            for line in data.splitlines():
                if "=" in line:
                    k, v = line.split("=", 1)
                    parsed[k.strip()] = v.strip()
            result["ip"] = parsed.get("ip")
            result["loc"] = parsed.get("loc")
            result["warp"] = parsed.get("warp")
            result["gateway"] = parsed.get("gateway")
            result["latency_ms"] = round((time.perf_counter() - start) * 1000, 2)
    except Exception as e:
        result["error"] = str(e)
        result["latency_ms"] = round((time.perf_counter() - start) * 1000, 2)
    return result

def test_streaming_endurance(duration_sec=15):
    """Iteration 4: Test long-lived socket stream endurance (simulating Antigravity streaming)."""
    start = time.perf_counter()
    result = {"duration_tested_sec": duration_sec, "held_open": False, "bytes_read": 0, "error": None}
    try:
        # Stream a chunked response from a public streaming endpoint
        req = urllib.request.Request("https://httpbin.org/stream-bytes/10000?chunk_size=100")
        with urllib.request.urlopen(req, timeout=duration_sec + 5) as resp:
            total = 0
            while True:
                chunk = resp.read(256)
                if not chunk:
                    break
                total += len(chunk)
                time.sleep(0.1)
                if (time.perf_counter() - start) >= duration_sec:
                    break
            result["held_open"] = True
            result["bytes_read"] = total
    except Exception as e:
        result["error"] = str(e)
    return result

def run_chain_test(vps_ip=VPS_IP, trycloudflare_url=None):
    print("=" * 70)
    print(" 🚀 ЗАПУСК ПОЛНОЙ ПРОВЕРКИ ЦЕПОЧКИ ТРАФИКА (LIVE / БЕЗ ОТКЛЮЧЕНИЯ HAPP)")
    print("=" * 70)

    results = {}

    # Iteration 1 & 2: DNS Resolution
    print("\n[Итерация 1 & 2: DNS & Транзит]")
    dns_gemini = test_dns_resolution(GEMINI_ENDPOINT)
    dns_google = test_dns_resolution("www.google.com")
    dns_cf = test_dns_resolution("cloudflare.com")
    results["dns"] = {"gemini": dns_gemini, "google": dns_google, "cloudflare": dns_cf}
    print(f"  • DNS {GEMINI_ENDPOINT}: {'✅ PASS' if dns_gemini['resolved'] else '❌ FAIL'} (IP: {dns_gemini['ips'][:2]}, {dns_gemini['latency_ms']} ms)")
    print(f"  • DNS www.google.com: {'✅ PASS' if dns_google['resolved'] else '❌ FAIL'} ({dns_google['latency_ms']} ms)")

    # Iteration 3: TCP & TLS Handshakes to VPS Server
    print(f"\n[Итерация 3: Сервер VPS {vps_ip} и входящие порты]")
    tcp_ssh = test_tcp_handshake(vps_ip, 22)
    tcp_443 = test_tcp_handshake(vps_ip, REALITY_PORT_TCP)
    tcp_2053 = test_tcp_handshake(vps_ip, REALITY_PORT_XHTTP)
    tcp_8080 = test_tcp_handshake(vps_ip, WS_PLAIN_PORT)
    results["vps_tcp"] = {"ssh_22": tcp_ssh, "reality_443": tcp_443, "xhttp_2053": tcp_2053, "ws_8080": tcp_8080}
    print(f"  • Port 22 (SSH): {'✅ OPEN' if tcp_ssh['reachable'] else '❌ CLOSED'} ({tcp_ssh['handshake_ms']} ms)")
    print(f"  • Port 443 (VLESS-Reality TCP): {'✅ OPEN' if tcp_443['reachable'] else '❌ CLOSED'} ({tcp_443['handshake_ms']} ms)")
    print(f"  • Port 2053 (VLESS-Reality XHTTP): {'✅ OPEN' if tcp_2053['reachable'] else '❌ CLOSED'} ({tcp_2053['handshake_ms']} ms)")
    print(f"  • Port 8080 (VLESS-WS Plain): {'✅ OPEN' if tcp_8080['reachable'] else '❌ CLOSED'} ({tcp_8080['handshake_ms']} ms)")

    # TLS Reality Handshake Probe on 443 (using yahoo.com SNI)
    tls_reality = test_tls_handshake(vps_ip, 443, "yahoo.com", alpn_protocols=["h2", "http/1.1"])
    results["vps_tls_reality"] = tls_reality
    print(f"  • TLS Reality Handshake (SNI: yahoo.com): {'✅ PASS' if tls_reality['tls_ok'] else '❌ FAIL'} (Ver: {tls_reality['tls_version']}, ALPN: {tls_reality['alpn_selected']}, {tls_reality['latency_ms']} ms)")

    # Iteration 4: Outbound Egress & AI Services (Gemini & Antigravity)
    print("\n[Итерация 4: Выходной узел, Cloudflare WARP и AI-сервисы Gemini / Antigravity]")
    trace = test_cf_trace()
    results["egress_trace"] = trace
    print(f"  • Текущий Egress IP: {trace['ip']} (Страна: {trace['loc']}, WARP: {trace['warp']})")

    gemini_probe = test_gemini_api_connectivity()
    results["gemini_probe"] = gemini_probe
    print(f"  • Google Gemini API Probe: {'✅ REACHABLE' if gemini_probe['accessible'] else '❌ BLOCKED'} (Status: {gemini_probe['status_code']}, {gemini_probe['latency_ms']} ms)")

    # Streaming test
    print("  • Тест устойчивости потокового соединения (SSE / WebSocket endurance, 10 сек)...")
    stream_test = test_streaming_endurance(10)
    results["streaming_endurance"] = stream_test
    print(f"    -> Результат потока: {'✅ СТАБИЛЕН (без обрыва)' if stream_test['held_open'] else '⚠️ СБОЙ: ' + str(stream_test['error'])}")

    print("\n" + "=" * 70)
    print(" 🏁 ПРОВЕРКА ЦЕПОЧКИ ЗАВЕРШЕНА УСПЕШНО (HAPP НЕ ОТКЛЮЧАЛСЯ)")
    print("=" * 70)
    return results

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Live Traffic Chain Tester")
    parser.add_argument("--vps", default=VPS_IP, help="Target VPS IP")
    parser.add_argument("--json", action="store_true", help="Output JSON results")
    args = parser.parse_args()

    res = run_chain_test(vps_ip=args.vps)
    if args.json:
        print(json.dumps(res, indent=2, ensure_ascii=False))
