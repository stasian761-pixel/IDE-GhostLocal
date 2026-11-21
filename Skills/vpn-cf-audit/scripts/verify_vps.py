#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
verify_vps.py - Automated Remote Diagnostics Probe for VPN VPS Server
Part of the vpn-cf-audit skill.
"""

import sys
import json
import time
import argparse
import paramiko

DEFAULT_HOST = "132.243.29.40"
DEFAULT_USER = "root"
DEFAULT_PASS = "Passtemp1234"
DEFAULT_PORT = 22

def run_ssh_command(ssh, cmd, timeout=15):
    try:
        stdin, stdout, stderr = ssh.exec_command(cmd, timeout=timeout)
        out = stdout.read().decode("utf-8", errors="replace").strip()
        err = stderr.read().decode("utf-8", errors="replace").strip()
        exit_code = stdout.channel.recv_exit_status()
        return exit_code, out, err
    except Exception as e:
        return -1, "", str(e)

def audit_vps(host=DEFAULT_HOST, user=DEFAULT_USER, password=DEFAULT_PASS, port=DEFAULT_PORT):
    report = {
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "target_vps": {"host": host, "user": user, "port": port},
        "ssh_connectivity": False,
        "kernel": {},
        "services": {},
        "listening_ports": [],
        "xray_config_analysis": {},
        "cloudflared_status": {},
        "outbound_probes": {},
        "warnings": [],
        "errors": []
    }

    ssh = paramiko.SSHClient()
    ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())

    print(f"[*] Connecting to {host}:{port} as {user}...")
    try:
        ssh.connect(host, port=port, username=user, password=password, timeout=12)
        report["ssh_connectivity"] = True
        print("[+] SSH connection established successfully.")
    except Exception as e:
        report["errors"].append(f"SSH connection failed: {e}")
        print(f"[-] SSH Error: {e}")
        return report

    try:
        # 1. Kernel and BBR / IP Forwarding checks
        print("[*] Inspecting Kernel, BBR and Sysctl settings...")
        _, uname_out, _ = run_ssh_command(ssh, "uname -sr")
        _, bbr_out, _ = run_ssh_command(ssh, "sysctl -n net.ipv4.tcp_congestion_control 2>/dev/null")
        _, fwd_out, _ = run_ssh_command(ssh, "sysctl -n net.ipv4.ip_forward 2>/dev/null")
        _, qdisc_out, _ = run_ssh_command(ssh, "sysctl -n net.core.default_qdisc 2>/dev/null")

        report["kernel"] = {
            "uname": uname_out,
            "bbr_enabled": (bbr_out.strip() == "bbr"),
            "congestion_control": bbr_out.strip(),
            "default_qdisc": qdisc_out.strip(),
            "ip_forward": (fwd_out.strip() == "1")
        }

        if not report["kernel"]["bbr_enabled"]:
            report["warnings"].append(
                f"TCP BBR is not active (current: '{bbr_out}'). Packet loss and jitter on long connections (Antigravity/Gemini) will be higher. Recommend: 'sysctl -w net.ipv4.tcp_congestion_control=bbr'."
            )
        if not report["kernel"]["ip_forward"]:
            report["warnings"].append(
                "IP forwarding is disabled (net.ipv4.ip_forward=0). Wireguard/Tun routing will drop forward traffic."
            )

        # 2. Inspect Core Services (Xray, Cloudflared, Hysteria, Tuic)
        print("[*] Checking status of core services...")
        services_to_check = ["xray", "cloudflared", "hysteria-server", "tuic"]
        for svc in services_to_check:
            code, status_out, _ = run_ssh_command(
                ssh, f"systemctl is-active {svc} 2>/dev/null; systemctl is-enabled {svc} 2>/dev/null"
            )
            lines = status_out.splitlines()
            is_active = lines[0].strip() == "active" if len(lines) > 0 else False
            is_enabled = lines[1].strip() == "enabled" if len(lines) > 1 else False
            report["services"][svc] = {
                "active": is_active,
                "enabled": is_enabled,
                "raw": status_out.strip()
            }
            if not is_active:
                report["warnings"].append(f"Service '{svc}' is not active (status: {status_out.strip()})")

        # 3. Listening Ports Check
        print("[*] Checking listening network sockets (ss -tulpn)...")
        _, ports_out, _ = run_ssh_command(ssh, "ss -tulpn | grep -E 'xray|cloudflared|hysteria|tuic'")
        for line in ports_out.splitlines():
            line = line.strip()
            if line:
                report["listening_ports"].append(line)

        # 4. Xray Configuration In-Depth Analysis
        print("[*] Analyzing /root/Xray/server_config.json...")
        code, xray_cfg_str, _ = run_ssh_command(ssh, "cat /root/Xray/server_config.json 2>/dev/null")
        if code == 0 and xray_cfg_str:
            try:
                xray_cfg = json.loads(xray_cfg_str)
                inbounds = xray_cfg.get("inbounds", [])
                outbounds = xray_cfg.get("outbounds", [])
                routing = xray_cfg.get("routing", {})

                inbound_summary = []
                for ib in inbounds:
                    tag = ib.get("tag", "untagged")
                    port = ib.get("port")
                    proto = ib.get("protocol")
                    net = ib.get("streamSettings", {}).get("network", "tcp")
                    sec = ib.get("streamSettings", {}).get("security", "none")
                    reality = ib.get("streamSettings", {}).get("realitySettings", {})
                    ws = ib.get("streamSettings", {}).get("wsSettings", {})
                    xhttp = ib.get("streamSettings", {}).get("xhttpSettings", {})
                    inbound_summary.append({
                        "tag": tag,
                        "port": port,
                        "protocol": proto,
                        "network": net,
                        "security": sec,
                        "dest": reality.get("dest"),
                        "serverNames": reality.get("serverNames", []),
                        "ws_path": ws.get("path"),
                        "xhttp_path": xhttp.get("path")
                    })

                outbound_summary = []
                warp_present = False
                warp_mtu = None
                for ob in outbounds:
                    tag = ob.get("tag", "untagged")
                    proto = ob.get("protocol")
                    if tag == "warp" or proto == "wireguard":
                        warp_present = True
                        warp_mtu = ob.get("settings", {}).get("mtu", 1420)
                    outbound_summary.append({"tag": tag, "protocol": proto})

                # Check routing rules for Google/Gemini/Antigravity
                rules = routing.get("rules", [])
                ai_routes = []
                for r in rules:
                    domains = r.get("domain", [])
                    out_tag = r.get("outboundTag")
                    matches = [d for d in domains if any(k in d for k in ["gemini", "google", "antigravity", "openai", "anthropic"])]
                    if matches:
                        ai_routes.append({"domains_count": len(domains), "sample_matches": matches[:5], "target_outbound": out_tag})

                report["xray_config_analysis"] = {
                    "inbounds": inbound_summary,
                    "outbounds": outbound_summary,
                    "warp_outbound_configured": warp_present,
                    "warp_mtu": warp_mtu,
                    "ai_routes_to_warp": ai_routes
                }

                if not warp_present:
                    report["warnings"].append(
                        "No Cloudflare WARP outbound found in Xray config. Outbound AI/Gemini requests will use direct VPS IP, which may be blocked or flagged with 429."
                    )
                elif warp_mtu and warp_mtu > 1280:
                    report["warnings"].append(
                        f"WARP MTU is set to {warp_mtu}. Cloudflare recommends MTU 1280 for Wireguard encapsulation to prevent packet fragmentation hangs in long streaming responses."
                    )

            except Exception as ex:
                report["errors"].append(f"Failed to parse Xray config JSON: {ex}")

        # 5. Cloudflared Tunnel Log & Trycloudflare URL
        print("[*] Checking Cloudflare Tunnel status and active public URL...")
        _, cf_log, _ = run_ssh_command(
            ssh, "grep -oE 'https://[a-zA-Z0-9-]+\\.trycloudflare\\.com' /var/log/cloudflared.log 2>/dev/null | tail -n 1"
        )
        _, cf_health, _ = run_ssh_command(
            ssh, "tail -n 25 /var/log/cloudflared.log 2>/dev/null | grep -E 'Registered tunnel connection|ERR|WRN'"
        )
        report["cloudflared_status"] = {
            "active_trycloudflare_url": cf_log.strip() if cf_log else None,
            "recent_events": [line.strip() for line in cf_health.splitlines() if line.strip()]
        }
        if not cf_log.strip():
            report["warnings"].append(
                "Could not find an active https://*.trycloudflare.com URL in /var/log/cloudflared.log."
            )

        # 6. Outbound Probe from VPS: Direct & WARP
        print("[*] Probing outbound connectivity from VPS to Google Gemini and Cloudflare trace...")
        _, gemini_curl, _ = run_ssh_command(
            ssh, "curl -s -o /dev/null -w '%{http_code} time=%{time_total}s' --connect-timeout 5 https://generativelanguage.googleapis.com"
        )
        _, direct_trace, _ = run_ssh_command(
            ssh, "curl -s --connect-timeout 4 https://cloudflare.com/cdn-cgi/trace"
        )
        report["outbound_probes"] = {
            "gemini_api_endpoint": gemini_curl.strip(),
            "direct_egress_trace": {
                line.split("=")[0]: line.split("=")[1] for line in direct_trace.splitlines() if "=" in line
            }
        }

    finally:
        ssh.close()
        print("[*] SSH connection closed.")

    return report

def format_markdown_report(report):
    md = []
    md.append("# 🛡️ Отчет диагностики VPS сервера VPN (`132.243.29.40`)")
    md.append(f"**Время проверки:** `{report.get('timestamp')}`\n")

    if not report.get("ssh_connectivity"):
        md.append("> ❌ **КРИТИЧЕСКАЯ ОШИБКА:** Не удалось подключиться к серверу по SSH!")
        for err in report.get("errors", []):
            md.append(f"- `{err}`")
        return "\n".join(md)

    k = report.get("kernel", {})
    md.append("## 1. Состояние ядра и оптимизация сети")
    md.append(f"- **Ядро:** `{k.get('uname')}`")
    md.append(f"- **BBR Контроль перегрузок:** `{'✅ Включен (bbr)' if k.get('bbr_enabled') else '⚠️ Отключен (' + str(k.get('congestion_control')) + ')'}`")
    md.append(f"- **IP Forwarding:** `{'✅ Включен (1)' if k.get('ip_forward') else '❌ Отключен (0)'}`")
    md.append(f"- **Очередь (qdisc):** `{k.get('default_qdisc')}`\n")

    md.append("## 2. Статус служб VPN и Cloudflare")
    md.append("| Служба | Состояние (Active) | Автозапуск (Enabled) | Вердикт |")
    md.append("| :--- | :--- | :--- | :--- |")
    for svc, data in report.get("services", {}).items():
        v = "✅ OK" if data.get("active") else "❌ ОСТАНОВЛЕНА"
        md.append(f"| `{svc}` | `{data.get('active')}` | `{data.get('enabled')}` | {v} |")
    md.append("")

    md.append("## 3. Активные порты и протоколы Xray")
    md.append("| Tag | Порт | Протокол | Сеть / Безопасность | Dest / Path |")
    md.append("| :--- | :--- | :--- | :--- | :--- |")
    inbounds = report.get("xray_config_analysis", {}).get("inbounds", [])
    for ib in inbounds:
        tag = ib.get("tag")
        p = ib.get("port")
        proto = ib.get("protocol")
        sec = f"{ib.get('network')}/{ib.get('security')}"
        dest = ib.get("dest") or ib.get("ws_path") or ib.get("xhttp_path") or "-"
        md.append(f"| `{tag}` | `{p}` | `{proto}` | `{sec}` | `{dest}` |")
    md.append("")

    cf = report.get("cloudflared_status", {})
    url = cf.get("active_trycloudflare_url") or "Не определен"
    md.append("## 4. Cloudflare Quick Tunnel")
    md.append(f"- **Текущий публичный URL:** `{url}`")
    md.append("- **Последние события туннеля:**")
    for ev in cf.get("recent_events", [])[-3:]:
        md.append(f"  - `{ev}`")
    md.append("")

    md.append("## 5. Доступность Gemini & Google AI с сервера")
    gemini_res = report.get("outbound_probes", {}).get("gemini_api_endpoint", "N/A")
    md.append(f"- **Запрос к generativelanguage.googleapis.com:** `{gemini_res}`")
    trace = report.get("outbound_probes", {}).get("direct_egress_trace", {})
    md.append(f"- **Egress IP / Страна:** `{trace.get('ip', 'N/A')}` ({trace.get('loc', 'N/A')}, ASN: `{trace.get('asnumber', 'N/A')}`)\n")

    if report.get("warnings"):
        md.append("## ⚠️ Обнаруженные риски и предупреждения")
        for w in report.get("warnings"):
            md.append(f"- {w}")
        md.append("")

    return "\n".join(md)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="VPS Remote Audit Probe")
    parser.add_argument("--host", default=DEFAULT_HOST, help="Server IP")
    parser.add_argument("--user", default=DEFAULT_USER, help="SSH user")
    parser.add_argument("--password", default=DEFAULT_PASS, help="SSH password")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="SSH port")
    parser.add_argument("--json", action="store_true", help="Output JSON format")
    args = parser.parse_args()

    rep = audit_vps(host=args.host, user=args.user, password=args.password, port=args.port)
    if args.json:
        print(json.dumps(rep, indent=2, ensure_ascii=False))
    else:
        print(format_markdown_report(rep))
