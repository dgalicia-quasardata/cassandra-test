# cassandra-driver ControlConnection reconnect test: results (patched driver)

- Driver: patched 4.10.0 (v4.10.0-5-g839f8df), **modified driver** (see Driver below)
- Started: 2026-12-29T00:02:32.550Z
- Duration: 239.3 s
- Status: **fix holds: no issue reproduced in 3 fallback recoveries**
- Full log: [results-patched.console-output.log](results-patched.console-output.log) (`Lnnn` links below point to lines in this log)

## Checks

| Result | Check |
| --- | --- |
| not seen | Host object replaced on reconnect; old Host pool not shut down (keeps reconnecting/connected) |
| not seen | client.shutdown() leaves sockets/pools of replaced Hosts open |
| not seen | ControlConnection health listeners registered more than once |
| not seen | ControlConnection connection event handlers (topology/status/schema) registered more than once |
| not seen | More than one concurrent ControlConnection reconnect loop |
| not seen | ControlConnection._refresh() rejected (error discarded or unhandled) |
| not seen | Client did not recover within 120 s after Cassandra restarted |
| not seen | ControlConnection has no connection and no reconnect scheduled after recovery (defect C signature) |
| not seen | Process does not exit by itself after client.shutdown() (still alive after 10 s) |

## Process exit

Exit code: 0

Process exited on its own after client.shutdown().

## Cycles

"Fallback recoveries" counts reconnects through `_initializeConnection()` (the NODEJS-632 path that triggers the defects). "Event handlers" is the number of `nodeTopologyChange` listeners on the ControlConnection connection. "Recovered after" is measured from the moment Cassandra answers cqlsh to the first successful query.

| Cycle | Reconnect loops (expected 1) | Fallback attempts | Fallback recoveries | Host replaced | Alive replaced Hosts | 'socketClose' listeners | 'down' listeners | Event handlers | Open sockets | Recovered after | Log (down / up) |
| ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 1.1 | 28 | 1 | no | 0 | 2 | 2 | 1 | 2 | 6 ms | [L265](results-patched.console-output.log#L265) / [L404](results-patched.console-output.log#L404) |
| 2 | 0.9 | 28 | 1 | no | 0 | 2 | 2 | 1 | 2 | 26 ms | [L639](results-patched.console-output.log#L639) / [L789](results-patched.console-output.log#L789) |
| 3 | 0.9 | 28 | 1 | no | 0 | 2 | 2 | 1 | 2 | 12 ms | [L1019](results-patched.console-output.log#L1019) / [L1171](results-patched.console-output.log#L1171) |

## Snapshots

| Snapshot | 'socketClose' listeners | 'down' listeners | Event handlers | Alive replaced Hosts | Open sockets | Log |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| baseline (connected) | 2 | 2 | 1 | 0 | 1 | [L18](results-patched.console-output.log#L18) |
| after client.shutdown() | 2 | 2 | 1 | 0 | 0 | [L1179](results-patched.console-output.log#L1179) |

## ControlConnection._refresh() rejections / unhandled rejections

None.

## Driver

- Variant: patched
- Directory: `/home/user1/VSCodeProjects/cassandra-test/vendor/cassandra-nodejs-driver`
- Version: 4.10.0
- Git: `v4.10.0-5-g839f8df`
- Changes on top of v4.10.0:

  - `839f8df Connection: clear the heartbeat timer when the socket closes during startup`
  - `3ba3bb1 ControlConnection: close the connection when _initializeConnection() setup fails`
  - `556151c ControlConnection: run one _refresh() at a time and always reschedule on failure`
  - `c482e5c ControlConnection: register health listeners and connection events once per reconnection`
  - `e2f567d ControlConnection: reuse the existing Host when reconnecting through _initializeConnection`

## Environment

| Setting | Value |
| --- | --- |
| Node.js | v24.18.0 |
| OS | Linux 6.19.3-edge-rockchip64 |
| cassandra-driver | 4.10.0 (v4.10.0-5-g839f8df) |
| Driver variant | patched |
| Driver directory | /home/user1/VSCodeProjects/cassandra-test/vendor/cassandra-nodejs-driver |
| Contact point | 127.0.1.1:9042 |
| Docker containers | cassandra1 |
| Cycles | 3 |
| Outage per cycle | 15000 ms (+13000 ms after docker stop returned) |
| Reconnect delay (ConstantReconnectionPolicy) | 2000 ms |
| Settle time after recovery | 20000 ms |
| Prepared statements in the workload | 500 |
| rePrepareOnUp | true |
| Cassandra release_version | 5.0.9 |
| Cassandra data_center | datacenter1 |

Database version:

```
cassandra1: Cassandra 5.0.9, image arm64v8/cassandra:5.0 (sha256:761db2fafcbc71310b7e6c4cd08749a03679f808ef96749e54d83957b865be7d)
```
