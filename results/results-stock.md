# cassandra-driver ControlConnection reconnect test: results (stock driver)

- Driver: stock 4.10.0, unmodified npm package
- Started: 2026-12-28T23:28:18.580Z
- Duration: 264.9 s
- Status: **6 of 9 issues REPRODUCED**
- Full log: [results-stock.console-output.log](results-stock.console-output.log) (`Lnnn` links below point to lines in this log)

## Checks

| Result | Check |
| --- | --- |
| **REPRODUCED** | Host object replaced on reconnect; old Host pool not shut down (keeps reconnecting/connected) |
| **REPRODUCED** | client.shutdown() leaves sockets/pools of replaced Hosts open |
| **REPRODUCED** | ControlConnection health listeners registered more than once |
| **REPRODUCED** | ControlConnection connection event handlers (topology/status/schema) registered more than once |
| **REPRODUCED** | More than one concurrent ControlConnection reconnect loop |
| not seen | ControlConnection._refresh() rejected (error discarded or unhandled) |
| not seen | Client did not recover within 120 s after Cassandra restarted |
| not seen | ControlConnection has no connection and no reconnect scheduled after recovery (defect C signature) |
| **REPRODUCED** | Process does not exit by itself after client.shutdown() (still alive after 10 s) |

## Process exit

Exit code: 1 (at least one issue reproduced)

**Process still alive 10 s after client.shutdown()**, forced exit ([L1311](results-stock.console-output.log#L1311)). Active resources: `["TCPSocketWrap","TCPSocketWrap","TCPSocketWrap","TCPSocketWrap","TCPSocketWrap","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout","Timeout"]`

## Cycles

"Fallback recoveries" counts reconnects through `_initializeConnection()` (the NODEJS-632 path that triggers the defects). "Event handlers" is the number of `nodeTopologyChange` listeners on the ControlConnection connection. "Recovered after" is measured from the moment Cassandra answers cqlsh to the first successful query.

| Cycle | Reconnect loops (expected 1) | Fallback attempts | Fallback recoveries | Host replaced | Alive replaced Hosts | 'socketClose' listeners | 'down' listeners | Event handlers | Open sockets | Recovered after | Log (down / up) |
| ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 0.9 | 15 | 1 | yes | 1 | 3 | 3 | 2 | 2 | 8012 ms | [L168](results-stock.console-output.log#L168) / [L235](results-stock.console-output.log#L235) |
| 2 | 1.9 | 29 | 1 | yes | 2 | 4 | 4 | 3 | 3 | 11 ms | [L536](results-stock.console-output.log#L536) / [L644](results-stock.console-output.log#L644) |
| 3 | 2.8 | 45 | 3 | yes | 3 | 9 | 7 | 6 | 6 | 9010 ms | [L1091](results-stock.console-output.log#L1091) / [L1268](results-stock.console-output.log#L1268) |

## Snapshots

| Snapshot | 'socketClose' listeners | 'down' listeners | Event handlers | Alive replaced Hosts | Open sockets | Log |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| baseline (connected) | 2 | 2 | 1 | 0 | 1 | [L13](results-stock.console-output.log#L13) |
| after client.shutdown() | 9 | 7 | 6 | 3 | 5 | [L1281](results-stock.console-output.log#L1281) |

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
