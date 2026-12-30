# cassandra-driver ControlConnection reconnect test: results (patched driver)

- Driver: patched 4.10.0 (v4.10.0-2-g5051cf5), **modified driver** (see Driver below)
- Started: 2026-12-30T02:54:04.376Z
- Duration: 263.1 s
- Status: **fix does NOT hold: 1 of 9 issues still reproduce**
- Full log: [results-patched.console-output.log](results-patched.console-output.log)

## Checks

| Result | Check |
| --- | --- |
| not seen | A: Host object replaced on reconnect; old Host pool not shut down (keeps reconnecting/connected) |
| not seen | A: client.shutdown() leaves sockets/pools of replaced Hosts open |
| not seen | B: ControlConnection health listeners registered more than once |
| not seen | B2: ControlConnection connection event handlers (topology/status/schema) registered more than once |
| not seen | B: More than one concurrent ControlConnection reconnect loop |
| not seen | C: ControlConnection._refresh() rejected (error discarded or unhandled) |
| not seen | Client did not recover within 120 s after Cassandra restarted |
| not seen | C: ControlConnection has no connection and no reconnect scheduled after recovery |
| **Reproduced** | A, F: Process does not exit by itself after client.shutdown() (still alive after 10 s) |

## Process exit

Exit code: 1 (at least one issue reproduced)

**Process still alive 10 s after client.shutdown()**, forced exit ([L680](results-patched.console-output.log#L680)). Active resources: `["TTYWrap","TTYWrap","Timeout","Timeout","Timeout","Timeout"]`

## Cycles

"Fallback recoveries" counts reconnects through `_initializeConnection()` (the NODEJS-632 path that triggers the defects). "Event handlers" is the number of `nodeTopologyChange` listeners on the ControlConnection connection. "Recovered after" is measured from the moment Cassandra answers cqlsh to the first successful query.

| Cycle | Reconnect loops (expected 1) | Fallback attempts | Fallback recoveries | Host replaced | Alive replaced Hosts | 'socketClose' listeners | 'down' listeners | Event handlers | Open sockets | Recovered after | Log (down / up) |
| ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 0.9 | 14 | 1 | no | 0 | 2 | 2 | 1 | 1 | 11022 ms | [L168](results-patched.console-output.log#L168) / [L217](results-patched.console-output.log#L217) |
| 2 | 0.9 | 15 | 1 | no | 0 | 2 | 2 | 1 | 2 | 14023 ms | [L372](results-patched.console-output.log#L372) / [L433](results-patched.console-output.log#L433) |
| 3 | 0.9 | 15 | 1 | no | 0 | 2 | 2 | 1 | 1 | 1020 ms | [L586](results-patched.console-output.log#L586) / [L647](results-patched.console-output.log#L647) |

## Snapshots

| Snapshot | 'socketClose' listeners | 'down' listeners | Event handlers | Alive replaced Hosts | Open sockets | Log |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| baseline (connected) | 2 | 2 | 1 | 0 | 1 | [L15](results-patched.console-output.log#L15) |
| after client.shutdown() | 2 | 2 | 1 | 0 | 0 | [L655](results-patched.console-output.log#L655) |

## ControlConnection._refresh() rejections / unhandled rejections

None.

## Driver

- Variant: patched
- Directory: `/home/user1/VSCodeProjects/cassandra-test/vendor/cassandra-nodejs-driver`
- Version: 4.10.0
- Git: `v4.10.0-2-g5051cf5`
- Changes on top of v4.10.0:

  - `5051cf5 ControlConnection: register health listeners and connection events once per reconnection`
  - `985900e ControlConnection: reuse the existing Host when reconnecting through _initializeConnection`

## Environment

| Setting | Value |
| --- | --- |
| Node.js | v24.18.0 |
| OS | Linux 6.19.3-edge-rockchip64 |
| cassandra-driver | 4.10.0 (v4.10.0-2-g5051cf5) |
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
