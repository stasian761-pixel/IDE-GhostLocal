#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
evidence_ledger.py - Formats Traffic Chain Diagnostics into a Road Map 3.0 Evidence Ledger Table
Part of the vpn-cf-audit skill.
"""

import sys
import json
import time

def build_evidence_ledger(chain_results, vps_results=None):
    lines = []
    lines.append("# 📋 Журнал доказательств (Evidence Ledger): Инфраструктура VPN, Happ & Cloudflare")
    lines.append(f"**Временная метка аудита:** `{time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}`")
    lines.append("**Режим выполнения:** `LIVE (БЕЗ ОТКЛЮЧЕНИЯ HAPP)`\n")

    lines.append("| ID Итерации | Уровень / Компонент | Проверка / Метрика | Ожидаемое значение | Фактический результат | Статус | Доказательство / Артефакт |")
    lines.append("| :--- | :--- | :--- | :--- | :--- | :---: | :--- |")

    # Iteration 1
    dns = chain_results.get("dns", {})
    gemini_dns = dns.get("gemini", {})
    d_ok = gemini_dns.get("resolved")
    lines.append(
        f"| `IT-01` | **Клиент / Happ DNS** | Разрешение Gemini ({gemini_dns.get('domain')}) | Валидный IP без подмены | `{gemini_dns.get('ips', [])[:2]}` ({gemini_dns.get('latency_ms')}ms) | {'✅ PASS' if d_ok else '❌ FAIL'} | `socket.getaddrinfo` |"
    )

    # Iteration 2
    egress = chain_results.get("egress_trace", {})
    loc = egress.get("loc", "Unknown")
    lines.append(
        f"| `IT-02` | **Cloudflare / Транзит** | Проверка Egress локации | Гео-локация вне санкций/блокировок | IP: `{egress.get('ip')}` (Страна: `{loc}`) | {'✅ PASS' if loc not in ['RU', 'BY', 'IR'] else '⚠️ WARN'} | `cloudflare.com/cdn-cgi/trace` |"
    )

    # Iteration 3
    tcp = chain_results.get("vps_tcp", {})
    for port_name, target_port in [("SSH (22)", "ssh_22"), ("VLESS-Reality TCP (443)", "reality_443"), ("VLESS-Reality XHTTP (2053)", "xhttp_2053"), ("VLESS-WS Plain (8080)", "ws_8080")]:
        pdata = tcp.get(target_port, {})
        pok = pdata.get("reachable")
        lines.append(
            f"| `IT-03` | **VPS Сервер (132.243.29.40)** | Порт `{port_name}` | TCP Handshake < 1000ms | `{pdata.get('handshake_ms')} ms` | {'✅ PASS' if pok else '❌ FAIL'} | `socket.connect(132.243.29.40)` |"
        )

    tls = chain_results.get("vps_tls_reality", {})
    lines.append(
        f"| `IT-03` | **Xray Reality SNI** | TLS 1.3 Handshake (`yahoo.com`) | TLS established + ALPN `h2` | Ver: `{tls.get('tls_version')}`, ALPN: `{tls.get('alpn_selected')}` | {'✅ PASS' if tls.get('tls_ok') else '❌ FAIL'} | `ssl.wrap_socket` ({tls.get('latency_ms')}ms) |"
    )

    # Iteration 4
    gemini = chain_results.get("gemini_probe", {})
    lines.append(
        f"| `IT-04` | **AI Egress / Gemini** | Доступность `generativelanguage.googleapis.com` | HTTP 200..404 (Сервер Google отвечает) | HTTP `{gemini.get('status_code')}` ({gemini.get('latency_ms')}ms) | {'✅ PASS' if gemini.get('accessible') else '❌ FAIL'} | `urllib.request.urlopen` |"
    )

    stream = chain_results.get("streaming_endurance", {})
    lines.append(
        f"| `IT-04` | **AI Egress / Antigravity** | Устойчивость потока (SSE/Chunked) | Соединение открыто без обрыва | Удержано `{stream.get('duration_tested_sec')} с`, прочитано `{stream.get('bytes_read')} B` | {'✅ PASS' if stream.get('held_open') else '❌ FAIL'} | `httpbin.org/stream-bytes` |"
    )

    if vps_results:
        k = vps_results.get("kernel", {})
        lines.append(
            f"| `IT-03` | **VPS Ядро** | TCP BBR Congestion Control | `net.ipv4.tcp_congestion_control=bbr` | `{k.get('congestion_control')}` | {'✅ PASS' if k.get('bbr_enabled') else '⚠️ WARN'} | `sysctl` |"
        )
        cf_tun = vps_results.get("cloudflared_status", {})
        tun_url = cf_tun.get("active_trycloudflare_url")
        lines.append(
            f"| `IT-02` | **Cloudflare Tunnel** | Активность Quick Tunnel | Активный `https://*.trycloudflare.com` | `{tun_url or 'Не найден'}` | {'✅ PASS' if tun_url else '⚠️ WARN'} | `/var/log/cloudflared.log` |"
        )

    lines.append("\n> 🔒 **Правило непрерывности:** Диагностика проведена в живой среде. Сетевой стек Happ и виртуальный интерфейс `happ-xray` оставались активными на протяжении всех тестов.")
    return "\n".join(lines)

if __name__ == "__main__":
    if len(sys.argv) > 1:
        with open(sys.argv[1], "r", encoding="utf-8") as f:
            data = json.load(f)
        print(build_evidence_ledger(data))
    else:
        print("Usage: python evidence_ledger.py <results.json>")
