# cassandra-driver ControlConnection reconnect test: results (stock driver)

- Driver: stock 4.10.0, unmodified npm package
- Started: 2026-12-29T02:14:38.339Z
- Duration: 272.6 s
- Status: **6 of 9 Issues Reproduced**
- Full log: [results-stock.console-output.log](results-stock.console-output.log)

## Checks

| Result | Check |
| --- | --- |
| **Reproduced** | A: Host object replaced on reconnect; old Host pool not shut down (keeps reconnecting/connected) |
| **Reproduced** | A: client.shutdown() leaves sockets/pools of replaced Hosts open |
| **Reproduced** | B: ControlConnection health listeners registered more than once |
| **Reproduced** | B2: ControlConnection connection event handlers (topology/status/schema) registered more than once |
| **Reproduced** | B: More than one concurrent ControlConnection reconnect loop |
| not seen | C: ControlConnection._refresh() rejected (error discarded or unhandled) |
| not seen | Client did not recover within 120 s after Cassandra restarted |
| not seen | C: ControlConnection has no connection and no reconnect scheduled after recovery |
| **Reproduced** | A, F: Process does not exit by itself after client.shutdown() (still alive after 10 s) |

## Process exit

Exit code: 1 (at least one issue reproduced)

**Process still alive 10 s after client.shutdown()**, forced exit ([L1527](results-stock.console-output.log#L1527)). Active resources: `["TTYWrap","TTYWrap","TCPSocketWrap","TCPSocketWrap","TCPSocketWrap","TCPSocketWrap","TCPSocketWrap","TCPSocketWrap","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout"]`

## Cycles

"Fallback recoveries" counts reconnects through `_initializeConnection()` (the NODEJS-632 path that triggers the defects). "Event handlers" is the number of `nodeTopologyChange` listeners on the ControlConnection connection. "Recovered after" is measured from the moment Cassandra answers cqlsh to the first successful query.

| Cycle | Reconnect loops (expected 1) | Fallback attempts | Fallback recoveries | Host replaced | Alive replaced Hosts | 'socketClose' listeners | 'down' listeners | Event handlers | Open sockets | Recovered after | Log (down / up) |
| ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 0.9 | 15 | 1 | yes | 1 | 3 | 3 | 2 | 2 | 12018 ms | [L168](results-stock.console-output.log#L168) / [L235](results-stock.console-output.log#L235) |
| 2 | 1.9 | 30 | 2 | yes | 2 | 6 | 5 | 4 | 4 | 13020 ms | [L536](results-stock.console-output.log#L536) / [L657](results-stock.console-output.log#L657) |
| 3 | 3.7 | 60 | 4 | yes | 3 | 12 | 9 | 8 | 7 | 13035 ms | [L1249](results-stock.console-output.log#L1249) / [L1480](results-stock.console-output.log#L1480) |

## Snapshots

| Snapshot | 'socketClose' listeners | 'down' listeners | Event handlers | Alive replaced Hosts | Open sockets | Log |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| baseline (connected) | 2 | 2 | 1 | 0 | 1 | [L13](results-stock.console-output.log#L13) |
| after client.shutdown() | 12 | 9 | 8 | 3 | 6 | [L1495](results-stock.console-output.log#L1495) |

## ControlConnection._refresh() rejections / unhandled rejections

None.

## Driver

- Variant: stock
- Directory: `/home/user1/VSCodeProjects/cassandra-test/node_modules/cassandra-driver`
- Version: 4.10.0
- Git: not a git checkout

## Environment

| Setting | Value |
| --- | --- |
| Node.js | v24.18.0 |
| OS | Linux 6.19.3-edge-rockchip64 |
| cassandra-driver | 4.10.0 |
| Driver variant | stock |
| Driver directory | /home/user1/VSCodeProjects/cassandra-test/node_modules/cassandra-driver |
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
