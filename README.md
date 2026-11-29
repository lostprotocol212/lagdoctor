# lagdoctor

[![CI](https://github.com/lostprotocol212/lagdoctor/actions/workflows/ci.yml/badge.svg)](https://github.com/lostprotocol212/lagdoctor/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE) [![Zero Dependencies](https://img.shields.io/badge/dependencies-0-emerald.svg)](#) [![SARIF 2.1.0](https://img.shields.io/badge/SARIF-2.1.0-orange.svg)](#) [![MCP Ready](https://img.shields.io/badge/MCP-stdio-purple.svg)](#mcp-mode)

Instant zero-dependency lag, CPU steal & crash log profiler for **Minecraft (Paper, Purpur, Folia, Spark)**, **FiveM FXServer**, **Rust**, **Palworld**, and **Project Zomboid**. Separates culprit plugins/mods from oversold VPS `%st` CPU steal, JVM GC freezes, and slow `fsync` disk storage.

![lagdoctor preview](assets/demo.svg)

---

## Diagnostic Attribution Pipeline

```mermaid
flowchart TD
  Log["Console / latest.log (10 MB bounded tail)"] --> Detect["Engine Auto-Detector (MC / FiveM / Rust / Palworld / PZ)"]
  Detect --> Parse["Single-Pass Analyzer (Peak + p95 Stalls, GC, OOM, Disk, Security)"]
  Parse --> Blame{"Culprit Plugin/Mod Found?"}
  Blame -->|"Yes"| Mod["Flagged Plugin / Resource + Line Number"]
  Blame -->|"No + Stall >= 2000ms"| Host["likelyHostBottleneck: Check Host %st Steal & fsync"]
```

---

## Quickstart (Zero Install)

```bash
# Profile latest.log cleanly (safe on multi-GB logs via 10 MB bounded tail read)
npx lagdoctor logs/latest.log

# Output copy-paste Markdown summary for Discord / Reddit / GitHub
npx lagdoctor logs/latest.log --share

# Calculate container-safe Java 21 Generational ZGC flags leaving 25% OS headroom
npx lagdoctor --flags --ram 8

# Emit SARIF 2.1.0 diagnostics
npx lagdoctor logs/latest.log --sarif > lagdoctor.sarif
```

---

## Supported Engines & CLI Contract

| Engine | Auto-Detection Signals | Diagnostic Checks |
| --- | --- | --- |
| **Minecraft** | Paper, Purpur, Folia, Spigot, `spark.lucko.me` | Peak & p95 tick lag, plugin exceptions, chunk deadlock, ZGC vs G1GC, RCON/Log4j |
| **FiveM / RedM** | FXServer, `txAdmin`, `citizen-server` | Server thread hitch warnings, `[script:...]` culprits, `0.0.0.0:40120` txAdmin |
| **Rust / Palworld / PZ** | Oxide/uMod, `PalServer`, `PZServer`, ARK, Valheim | Main-loop stalls, `OutOfMemoryError`/`oom-kill`, `SQLite_BUSY`/`ENOSPC`, bind collisions |

## MCP Mode

```json
{ "mcpServers": { "lagdoctor": { "command": "npx", "args": ["lagdoctor@1.2.0", "--mcp"] } } }
```

Browser zero-signup profiler: [serversareup.com/tools/game-log-analyzer](https://serversareup.com/tools/game-log-analyzer). Moving a starter or active 5+ player game community off an oversold host? Apply free at [serversareup.com/free-game-servers](https://serversareup.com/free-game-servers).
