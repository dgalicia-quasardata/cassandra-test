import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const DEFAULT_IMAGE = "arm64v8/cassandra:5.0";
const DEFAULT_MAX_HEAP_SIZE = "2G";
const NETWORK = "cassandra-net";
/** Port on which every server accepts CQL connections, at its advertise_address. */
export const CQL_PORT = 9042;
const READY_TIMEOUT_MS = 180000;
const READY_POLL_MS = 3000;
const CQLSH_TIMEOUT_MS = 30000;
// Time Cassandra gets to shut down cleanly before Docker kills it (Docker's default is 10).
const STOP_GRACE_SECONDS = 60;

export type DockerImage = "arm64v8/cassandra:5.0"|string

export interface ServerConfig {
  docker_container: string;
  /** Host IP on which the CQL port is published. Must be different for each server. */
  advertise_address: string;
  base_dir: string;
  /** Defaults to arm64v8/cassandra:5.0. Only used when the container is created. */
  image?: DockerImage;
  /** Defaults to 2G. Only used when the container is created. */
  max_heap_size?: string;
}

export interface Config {
  docker_image: DockerImage
  servers: ServerConfig[];
}

interface ContainerState {
  running: boolean;
  networks: string[];
}

// Expands a leading "~" to the user's home directory (the shell does not do this for JSON values).
function expandHome(p: string): string {
  return p.startsWith("~") ? join(homedir(), p.slice(1)) : p;
}

/**
 * Reads `config.json` from `dir` and returns new server objects with `base_dir` resolved against `dir`.
 * The returned objects are copies, so callers can change them safely.
 */
export function loadConfig(dir: string): ServerConfig[] {
  const config: Config = JSON.parse(readFileSync(join(dir, "config.json"), "utf-8"));
  return config.servers.map((server) => ({
    ...server,
    base_dir: resolve(dir, expandHome(server.base_dir)),
    image: config.docker_image || DEFAULT_IMAGE
  }));
}

/** Runs one docker command without blocking the event loop and returns its stdout. */
async function docker(args: string[], timeout = 0): Promise<string> {
  const { stdout } = await execFileAsync("docker", args, { timeout });
  return stdout;
}

function errorText(err: unknown): string {
  const e = err as Error & { stderr?: string };
  return e.stderr?.trim() || e.message;
}

/** Returns undefined if the container does not exist. Throws on any other docker error. */
async function inspectContainer(name: string): Promise<ContainerState | undefined> {
  try {
    const [info] = JSON.parse(await docker(["container", "inspect", name]));
    return {
      running: info.State.Running,
      networks: Object.keys(info.NetworkSettings.Networks),
    };
  } catch (err) {
    if (/no such container/i.test(errorText(err))) return undefined;
    throw err;
  }
}

async function ensureNetwork(): Promise<void> {
  try {
    await docker(["network", "inspect", NETWORK]);
  } catch (err) {
    if (!/not found|no such network/i.test(errorText(err))) throw err;
    await docker(["network", "create", NETWORK]);
  }
}

async function createContainer(server: ServerConfig, seed: ServerConfig): Promise<void> {
  const image = server.image

  if (!image) {
    throw new Error('The server.image must be provided.')
  }

  const { uid, gid } = userInfo();

  console.log(`Downloading ${image}`);
  await docker(["pull", "--quiet", image]);
  await ensureNetwork();

  console.log(`Creating container ${server.docker_container}`);
  // Nodes talk to each other over the docker network, where the seed is found by container name.
  // advertise_address is only reachable from the host, so it is announced to clients only.
  // --user keeps the files in base_dir owned by the current user.
  await docker([
    "run",
    "--detach",
    `--name=${server.docker_container}`,
    `--network=${NETWORK}`,
    `--user=${uid}:${gid}`,
    `--publish=${server.advertise_address}:${CQL_PORT}:${CQL_PORT}`,
    `--volume=${server.base_dir}:/var/lib/cassandra`,
    `--env=CASSANDRA_BROADCAST_RPC_ADDRESS=${server.advertise_address}`,
    `--env=CASSANDRA_SEEDS=${seed.docker_container}`,
    `--env=MAX_HEAP_SIZE=${server.max_heap_size ?? DEFAULT_MAX_HEAP_SIZE}`,
    image,
  ]);
}

/** Waits until the server answers CQL queries. Throws if its container stops or the wait times out. */
async function waitUntilReady(server: ServerConfig): Promise<void> {
  const name = server.docker_container;
  const deadline = Date.now() + READY_TIMEOUT_MS;

  for (;;) {
    try {
      await docker(["exec", name, "cqlsh", "-e", "DESCRIBE CLUSTER"], CQLSH_TIMEOUT_MS);
      return;
    } catch {
      // Not ready yet.
    }
    if (!(await isRunning(server))) {
      const { stdout, stderr } = await execFileAsync("docker", ["logs", "--tail=30", name]);
      throw new Error(`Container ${name} stopped while starting. Recent logs:\n${stdout}${stderr}`);
    }
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for ${name}. Check: docker logs ${name}`);
    }
    await sleep(READY_POLL_MS);
  }
}

/** Returns true if the server's container is running, even if Cassandra is not ready for queries yet. */
export async function isRunning(server: ServerConfig): Promise<boolean> {
  return (await inspectContainer(server.docker_container))?.running ?? false;
}

/** Returns the image and Cassandra version of a running server. Throws if its container is not running. */
export async function getVersion(server: ServerConfig): Promise<string> {
  const name = server.docker_container;
  const image = (await docker(["container", "inspect", "--format", "{{.Config.Image}} ({{.Image}})", name])).trim();
  const version = (await docker(["exec", name, "cassandra", "-v"])).trim();
  return "Cassandra " + version + ", image " + image;
}

/**
 * Starts the servers in order, waiting for each to accept queries before starting the next.
 * The first server is the seed; every other server joins it. Missing containers are created; existing ones
 * keep the settings they were created with. Throws at the first failure, leaving the rest unstarted.
 */
export async function startCluster(servers: ServerConfig[]): Promise<void> {
  const [seed] = servers;
  if (!seed) return;

  for (const server of servers) {
    const name = server.docker_container;
    const container = await inspectContainer(name);

    if (container && servers.length > 1 && !container.networks.includes(NETWORK)) {
      throw new Error(
        `Container ${name} is not on the ${NETWORK} network, so it cannot form a cluster. ` +
          `Stop it and call removeContainers() to have it recreated; its data is kept.`,
      );
    }

    console.log(`Starting ${name} at ${server.advertise_address}`);
    // Docker would create a missing directory as root, which Cassandra could not write to.
    mkdirSync(server.base_dir, { recursive: true });
    if (!container) await createContainer(server, seed);
    else if (!container.running) await docker(["start", name]);

    await waitUntilReady(server);
    console.log(`${name} is ready at ${server.advertise_address}:${CQL_PORT}`);
  }
}

/**
 * Stops the servers in reverse order, so the seed goes down last. Missing containers count as stopped.
 * A failed stop does not throw. Returns the names of the containers that could not be stopped.
 */
export async function stopCluster(servers: ServerConfig[]): Promise<string[]> {
  const failures: string[] = [];

  for (const server of [...servers].reverse()) {
    const name = server.docker_container;
    console.log(`Stopping ${name}`);
    try {
      if (await isRunning(server)) await docker(["stop", "-t", String(STOP_GRACE_SECONDS), name]);
    } catch (err) {
      failures.push(name);
      console.error(`Failed to stop ${name}: ${errorText(err)}`);
    }
  }

  return failures;
}

/**
 * Removes the servers' stopped containers but keeps their data, so that the next startCluster() recreates
 * them with the current settings. Throws if a container is still running.
 */
export async function removeContainers(servers: ServerConfig[]): Promise<void> {
  for (const server of servers) {
    const name = server.docker_container;
    if (!(await inspectContainer(name))) continue;
    console.log(`Removing container ${name}`);
    await docker(["rm", name]);
  }
}

/** Deletes the data directory of each server. Call only after every server is stopped. */
export function removeData(servers: ServerConfig[]): void {
  for (const server of servers) {
    console.log(`Removing ${server.base_dir}`);
    rmSync(server.base_dir, { recursive: true, force: true });
  }
}
