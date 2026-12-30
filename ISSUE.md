# Issue

cassandra-driver 4.10.0: reconnecting after an all-hosts-down outage leaks Host pools and multiplies reconnect loops
(Apache Cassandra)

## Goal

1. Reproduce the driver defects below with `test.ts` (`npm run test:stock`) against a local Apache Cassandra node.
2. Capture output (logs, counters, summary) for an upstream bug report to `apache/cassandra-nodejs-driver`.
3. Check whether the fixes in `patches/` hold (`npm run test:patched`).

## Environment

| Item | Value |
|---|---|
| Driver | `cassandra-driver` **4.10.0** (Apache Cassandra Node.js Driver) |
| Database | Apache Cassandra 5.0.9, Docker image `arm64v8/cassandra:5.0`, single node at `127.0.1.1:9042` (`config.json`) |
| Node.js | v24.18.0 |
| OS | Linux 6.19.3 (aarch64), Docker 26.1.5 |

`test.ts` controls the database through `lib/DbTools.ts`, which runs `docker stop` and `docker start`.

## Production symptom

The issue was first seen in a long-running Node.js service that uses this driver with a 2-node YugabyteDB cluster (YCQL).
Every few weeks or months both nodes were briefly unreachable. After the database recovered, some clients never
reconnected, and queries failed until the process was restarted.

The stack traces showed the failure on the driver's fallback path:

```
error ControlConnection: ControlConnection failed to acquire a connection NoHostAvailableError: All host(s) tried for query failed. ...
    at ControlConnection._borrowFirstConnection (lib/control-connection.js:309:15)
    at async ControlConnection._initializeConnection (lib/control-connection.js:528:7)
    at async ControlConnection._refreshControlConnection (lib/control-connection.js:443:9)
    at async ControlConnection._refresh (lib/control-connection.js:472:7)
warning ControlConnection: ControlConnection could not reconnect, scheduling reconnection in 2000ms
```

The test reproduces defects on that path.

## Results

Both runs used the defaults (3 cycles, 15 s outage, 500 prepared statements) on 2026-12-28, local time. The reports show
UTC, which was already 2026-12-29.

| Check | Defect | Stock | Patched |
|---|---|---|---|
| Host object replaced on reconnect; old Host pool not shut down | A | **Reproduced** | not seen |
| `client.shutdown()` leaves sockets/pools of replaced Hosts open | A | **Reproduced** | not seen |
| Health listeners registered more than once | B | **Reproduced** | not seen |
| Connection event handlers registered more than once | B2 | **Reproduced** | not seen |
| More than one concurrent reconnect loop | B | **Reproduced** | not seen |
| `_refresh()` rejected | C | not seen | not seen |
| Client did not recover within 120 s | - | not seen | not seen |
| No connection and no reconnect scheduled after recovery | C | not seen | not seen |
| Process does not exit by itself after `client.shutdown()` | A, F | **Reproduced** | not seen |
| Exit code | | `1` | `0` |

The patched run used all five patches. Each cycle had one fallback recovery, and the client recovered every time (after
1005, 2017 and 6 ms). No sockets or timers were left after `client.shutdown()`.

### Stock driver, per cycle

| Cycle | Reconnect loops | Fallback attempts | Fallback recoveries | Alive replaced Hosts | 'socketClose' listeners | 'down' listeners | Event handlers | Open sockets | Recovered after |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| baseline | - | - | - | 0 | 2 | 2 | 1 | 1 | - |
| 1 | 0.9 | 15 | 1 | 1 | 3 | 3 | 2 | 2 | 12018 ms |
| 2 | 1.9 | 30 | 2 | 2 | 6 | 5 | 4 | 4 | 13020 ms |
| 3 | 3.7 | 60 | 4 | 3 | 12 | 9 | 8 | 7 | 13035 ms |
| after `client.shutdown()` | - | - | - | 3 | 12 | 9 | 8 | 6 | - |

The number of reconnect loops about doubled with each outage.

### Log excerpts (stock driver)

Defect A, the Host is replaced and its pool stays open:

```
[+68.318s] event hostRemove Host#1 127.0.1.1:9042 -> replaced by Host#2; old Host pool closing=false
[+68.318s] event hostAdd Host#2 127.0.1.1:9042
[+68.336s] ControlConnection recovered through _initializeConnection() (fallback recovery #1)
[+88.768s]     replaced    : Host#1 127.0.1.1:9042 up=true connections=1 reconnectScheduled=false poolClosing=false
```

Defect A, after `client.shutdown()`:

```
[+262.598s]     replaced    : Host#1 127.0.1.1:9042 up=true connections=1 reconnectScheduled=false poolClosing=false
[+262.598s]     open TCP sockets to :127.0.1.1:9042 = 6; queries ok=0 failed=0
[+272.610s] !! process still alive 10 s after client.shutdown(); active resources: ["TTYWrap","TTYWrap","TCPSocketWrap", ...
```

Defects B and B2, listeners after cycle 3 and loops during its outage:

```
[+208.074s]     ControlConnection reconnect attempts in 15002 ms: 28 => ~3.7 concurrent reconnect loop(s) (expected: 1)
[+259.594s]     listeners: 'socketClose' on CC connection=12, 'down' on CC host=9
[+259.594s]     connection event handlers (nodeTopologyChange) on CC connection=8
```

## Client options

```js
new Client({
  contactPoints: ['127.0.1.1:9042'],     // advertise_address from config.json + port 9042
  localDataCenter: local.data_center,    // read from system.local ("datacenter1")
  policies: { reconnection: new policies.reconnection.ConstantReconnectionPolicy(2000) },
  rePrepareOnUp: true                    // REPREPARE_ON_UP; false is a control run
})
```

All other options keep the driver defaults, including `socketOptions.readTimeout` (12000 ms).

A separate short-lived client first creates the keyspace `test` (`SimpleStrategy`, replication factor = number of
servers, at most 3), the table `test.kv` and one row.

## Terms

| Term | Meaning in cassandra-driver 4.10.0 |
|---|---|
| Host | The driver's object for one node, stored in `client.hosts` by address. It is UP or DOWN and owns one connection pool. Queries only go to UP Hosts. |
| Host pool | `host.pool`. The connections to one Host. It reconnects on its own timer. |
| Control connection | `client.controlConnection`. One connection the driver uses to read cluster metadata and receive server events. |
| Health listeners | `down` / `ignore` on the control Host and `socketClose` on the control connection. They start `_refresh()`. |
| Reconnect loop | `_refresh()` and its retry timer, which restore the control connection. |
| Normal path | `_borrowAConnection()` reuses a connection from an UP Host. |
| Fallback path | Added in driver 4.6.3 by NODEJS-632 ("Re-resolve contact points on reconnect when all nodes are unavailable"). Used when no Host is UP: the driver resolves the contact points again and calls `_initializeConnection()`, which was written for the first connect. |
| Fallback recovery | A successful `_initializeConnection()` after the first connect. |
| Replaced Host | A Host that is no longer in `client.hosts` because a new Host was created for the same address. |

## Defects

Line numbers are for `node_modules/cassandra-driver/lib/` in the npm package 4.10.0. Unless another file is named, they
refer to `control-connection.js`.

The defects need the fallback path. It runs when the control connection retries while no Host is UP. A Host only becomes
UP after its own pool connects and, with `rePrepareOnUp`, after all known statements are prepared again. This makes the
defects timing dependent.

### A: the Host is replaced but the old one is never shut down (reproduced)

- `_initializeConnection()` (516) calls `_refreshHosts(true, true)` (535), which calls `_setLocalInfo()` (734).
- When `initializing` is true, `_setLocalInfo()` always creates a new `Host` (750) and stores it (751), even if there
  already is one for that endpoint.
- `HostMap.set()` (`host.js` 558) emits `remove` for the old Host. The client's handler (`client.js` 1044) only removes
  its listeners. Nothing calls `shutdown()` on it.
- `Client._shutdown()` (`client.js` 883) only shuts down the Hosts in `client.hosts`, so the old pool, its sockets and
  its timers stay alive.

### B: health listeners are registered twice (reproduced)

- `_initializeConnection()` calls `_setHealthListeners()` (551), then `_refresh()` calls it again (506) for the same Host
  and connection.
- Each call has its own guard, so the next disconnect starts one `_refresh()` loop per call.

### B2: connection event handlers are registered twice (reproduced)

- `_initializeConnection()` calls `_registerToConnectionEvents()` (536), then `_refresh()` calls it again (492).
- Every topology, status and schema event is then handled more than once.

### C: concurrent `_refresh()` loops can end silently (hypothesis, not seen)

- Every `_refresh()` (455) starts by setting `this.connection` to null. With several loops, one can clear the connection
  another one is using.
- The `catch` block then reads `this.connection.endpoint` (495), which would throw a `TypeError`.
- The health listeners call `_refresh()` through `promiseUtils.toBackground()` (248), which discards the rejection, so
  that loop would stop without scheduling a retry.

### D: connection leaked in `_initializeConnection()` (found in code, not tested)

- If the setup after connecting fails, the `catch` block (543) records the error and tries the next contact point. The
  open connection is never closed.
- Testing this needs a server that accepts the connection and then fails the metadata queries.

### E: Hosts dropped during partial recovery (hypothesis, not tested)

- `setPeersInfo()` (782) shuts down and removes every Host that is missing from `system.peers` (850, 854).
- This matters if the database leaves nodes that are down out of `system.peers`. That was suspected for YugabyteDB and
  has not been checked for either database. It needs several nodes.

### F: heartbeat timer left behind when the server closes a connection during startup (reproduced)

- Sending the `STARTUP` request starts the connection's heartbeat timer (`_setIdleTimeout()`, `connection.js` 589).
- If the server closes the socket before replying, the `close` handler in `bindSocketListeners()` sets `isSocketOpen` to
  false and then calls `close()`. `close()` (732) returns early because the connection was never `connected`, so
  `clearAndInvokePending()` does not run.
- The timer is not cleared, and the `STARTUP` request waits for the full 12 s read timeout instead of failing at once.
- `client.shutdown()` does not know about these connections, so the timers (30 s by default) delay the process exit.
- A separate test of one connection showed the leftover timer with the stock driver. In a full run with only patches
  `0001`-`0004`, it was the only remaining problem: two timers and no sockets were left, and the test exited with `1`.
- Patch `0005` fixes it by calling `clearAndInvokePending()` in the `close` handler when the connection was not
  `connected`. Connection attempts that the server closes during startup now also fail at once, so more attempts fit in
  the same time (27 fallback attempts per cycle instead of 14 or 15).

## Expected behavior

- Reconnecting should reuse the existing `Host` for an endpoint, or shut the old one down.
- Health listeners and event handlers should be registered once per connection, so there is only one reconnect loop.
- A failure inside `_refresh()` should always be logged and schedule a retry.
- Connections that fail their setup should be closed.
- `client.shutdown()` should release every socket and timer the client created.

## Running the test

Requirements: Docker (usable without `sudo`), Node.js 20 or later, and `git` for the patched driver.

```
npm install
npm run db:start
npm run test:stock
npm run setup-patched-driver
npm run test:patched
npm run db:stop
```

- `db:start` creates the container and waits until Cassandra answers `cqlsh`. It **deletes the data directory** in
  `config.json` first, and refuses to run while the container is running.
- `db:stop` stops and removes the container and **deletes its data directory**.
- `test.ts` needs Cassandra to be running when it starts. It stops and starts the container itself, and leaves it running
  when it completes normally.
- `setup-patched-driver` clones the driver at tag `v4.10.0` into `vendor/cassandra-nodejs-driver` and applies `patches/`.
  The npm script passes `--force`, which deletes an existing clone.

The stock run above took 273 s and the patched run 233 s. The results are written to `results/`:

| File | Content |
|---|---|
| `results-<variant>.md` | Report with checks, cycles, versions and links to log lines |
| `results-<variant>.json` | The same data as JSON |
| `results-<variant>.console-output.log` | Full log |

### What each cycle does

1. Stop the container with `docker stop` and wait until it has stopped. Cassandra gets up to 60 s to shut down cleanly.
2. Wait 13 s. An attempt made during the shutdown can hang until the 12 s read timeout, which would lower the loop count.
3. Count the reconnect attempts for `OUTAGE_MS` and take the "database down" snapshot.
4. Start the container and wait until Cassandra answers `cqlsh`.
5. Run a query every second until one succeeds, for up to 120 s. If none does, the test stops after this cycle.
6. Wait 20 s and take the "database up again" snapshot. The wait is longer than the read timeout plus the retry delay, so
   a loop that is still running is not reported as defect C.

During the whole test, one prepared `SELECT` runs per second, cycling through `PREPARED_STATEMENTS` statements that differ
only by `LIMIT`.

### Exit codes

| Code | Meaning |
|---|---|
| `0` | Nothing reproduced, and the fallback path ran |
| `1` | At least one check reproduced |
| `2` | Fatal error or invalid settings |
| `3` | Inconclusive: nothing reproduced, but the fallback path never ran. Run it again. |

### Environment variables

| Variable | Default | Description |
|---|---|---|
| `CYCLES` | `3` | Number of stop/start cycles |
| `OUTAGE_MS` | `15000` | How long reconnect attempts are counted in each outage. The outage itself is longer (13 s wait plus Cassandra's startup). |
| `PREPARED_STATEMENTS` | `500` | Number of prepared statements (1-500). More statements keep the Host DOWN longer while they are prepared again. |
| `REPREPARE_ON_UP` | `true` | `false` turns off `rePrepareOnUp`, as a control |
| `VERBOSE` | not set | `1` logs all driver classes, except `verbose` level messages |
| `DRIVER` | `stock` | `stock` or `patched`. The npm scripts set it. |
| `DRIVER_PATH` | `vendor/cassandra-nodejs-driver` | Directory of the patched driver |
| `RESULTS_FILE` | `results/results-<variant>.md` | Report file. The JSON file goes next to it. |
| `LOG_FILE` | `results/results-<variant>.console-output.log` | Log file |

### config.json

Top-level parameters:

| Parameter | Description |
|---|---|
| `docker_image` | Image for all servers. Optional, default `arm64v8/cassandra:5.0`. On x86-64 use `cassandra:5.0`. |
| `servers` | List of servers. The first one is the seed. |

Parameters of each server in `servers`:

| Parameter | Description |
|---|---|
| `docker_container` | Container name. Must be different for each server. |
| `advertise_address` | Host IP on which port 9042 is published. Must be different for each server. |
| `base_dir` | Data directory, mounted at `/var/lib/cassandra` |
| `max_heap_size` | Optional, default `2G` |

`docker_image` and `max_heap_size` only take effect when the container is created. The port is always 9042.

## How the values are measured

| Column | Meaning |
|---|---|
| Reconnect loops | Reconnect attempts logged while counting × 2000 ms ÷ elapsed time. 1.5 or more counts as reproduced. |
| Fallback attempts | `Refreshing contact points and retrying` log messages in the cycle |
| Fallback recoveries | Successful `_initializeConnection()` calls in the cycle, not counting the first connect |
| Host replaced | A Host was replaced by a new one for the same address during the cycle |
| Alive replaced Hosts | Replaced Hosts, from all cycles so far, whose pool is not closing and has connections or a pending reconnect |
| 'socketClose' / 'down' listeners | Listeners on the control connection / control Host. The baseline is 2 because the pool / the client also adds one. |
| Event handlers | `nodeTopologyChange` listeners on the control connection |
| Open sockets | Open TCP sockets of the process to the contact points |
| Recovered after | Time from Cassandra answering `cqlsh` to the first successful query. It does not include Cassandra's startup. |

### Instrumentation

The stock run uses the unmodified npm package. `test.ts` reads driver internals and wraps two methods on the
`ControlConnection` instance: `_refresh()`, to record rejections before rethrowing them, and `_initializeConnection()`, to
count fallback recoveries. Neither wrapper changes the outcome of the call.

## Patches

One commit per fix on top of `v4.10.0`. Patches `0001`-`0004` change `lib/control-connection.js`. Patch `0005` changes
`lib/connection.js` and adds a unit test:

| Patch | Defect | Change |
|---|---|---|
| `0001` | A | Reuse the existing `Host`, then prepare the statements again and mark it UP |
| `0002` | B, B2 | Skip the repeated setup after the fallback, and allow only one set of health listeners |
| `0003` | C | Run one `_refresh()` at a time with a single retry timer, and always log and reschedule on failure |
| `0004` | D | Close the connection when the setup in `_initializeConnection()` fails |
| `0005` | F | Clear the heartbeat timer and fail the pending request when the socket closes during startup |

With all five patches, the driver's full unit suite passes (1353 tests, 1 pending), compared with 1352 passing and 1
pending on `v4.10.0`. The extra test is the one added by `0005`; it fails without the fix. Patches `0001`-`0004` have no unit tests yet. Unit tests for `0001` and `0002` are implemented at a related project here: https://github.com/dgalicia-quasardata/cassandra-nodejs-driver/commit/7768ee4c1d3a66ea1fe56b072c1a405d1bfa926d

To change a fix, commit it in `vendor/cassandra-nodejs-driver`, delete the old files in `patches/`, and run
`git format-patch v4.10.0 -o ../../patches` from that directory. Then run the unit tests again.

### Unit testing the patches

`npm run test:unit` applies patches to a clean checkout of the driver and runs the driver's own unit tests. It needs
`git` and network access, but not Docker or a running Cassandra.

```
npm run test:unit                                  # all of patches/*.patch, as a set
npm run test:unit -- patches/0005-*.patch          # one patch
npm run test:unit -- patches/0001-*.patch /tmp/new-fix.patch
```

- The patches are applied together, in the order given, and the tests run once. The default order is by file name. A
  patch that builds on an earlier one needs that one listed before it.
- `git format-patch` files and plain diffs both work. Paths are relative to the directory where you run the command.
- The checkout is in `node_modules/.cache/driver-unit-tests` and is reset on every run. `vendor/` is not used, so commits
  made there are only tested after they are exported to `patches/`.
- The exit code is `0` if all tests pass. It is not `0` if a patch file is missing, a patch does not apply, or a test
  fails.
- The driver's suite checks license headers, so a patch that adds a source file without the Apache header fails.

Pending tests are tests that were skipped. One is always skipped, because the type of a UDT vector cannot be guessed. Five
more need the native `kerberos` module. The script downloads a prebuilt binary, or compiles it if there is none, which
needs `make`, Python, a C++ compiler and the Kerberos headers (`libkrb5-dev` on Debian and Ubuntu). If neither works, it
prints a warning and those five are skipped too (1348 passing, 6 pending with all patches).

| Variable | Default | Description |
|---|---|---|
| `DRIVER_REF` | `v4.10.0` | Tag or branch of the driver to test against |
| `DRIVER_REPO_URL` | the Apache repository on GitHub | Repository to fetch the driver from |

### Fixed problem in patch 0001

The first version of patch `0001` called `host.checkIsUp()` to bring the reused Host UP. That schedules a new pool
connection, but the pool skips it when the control connection's own connection already fills the pool. The Host then
stayed DOWN and every query failed, although the control connection had recovered.

The patch now calls `host._onNewConnectionOpen()`, which prepares the statements again and marks the Host UP, as for any
newly opened connection.

In cycles 1 and 2 of the patched run, the pool also opened its own connection, so those cycles do not prove the fix. In
cycle 3 the control connection's own connection was the only one in the pool, and the Host still came UP. A separate
test, done before patch `0005` was added, made the control connection recover first, with one restart per version:

| Patch 0001 | Host after the restart | Queries |
|---|---|---|
| First version | DOWN for the whole 75 s | all failed |
| Current version | UP | 100 of 100 succeeded |

## Results for just testing patches 0001 and 0002

Results for just testing patches 0001 and 0002 are shown in `results-patches-0001-0002-only` folder.

The files were obtained from the `results` folder after removing patches `0003-5` from the `patches` folder and running the following commands:

```
npm install
npm run db:start
npm run test:stock
npm run setup-patched-driver
npm run test:patched
npm run db:stop
```

## Limitations

- The defects depend on timing, so the numbers differ between runs.
- Only a single node was tested. `test.ts` reads `config.json` only. `config.cluster.json` lists three nodes, but all
  three have the same `docker_container` name, which must be fixed before it can be used.
- Defects D and E are not covered by the test.
