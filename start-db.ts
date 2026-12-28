import { isRunning, loadConfig, removeContainers, removeData, startCluster } from "./lib/DbTools";

async function main(): Promise<void> {
  const servers = loadConfig(__dirname);

  // Refuse to continue while any server is up, so its data directory is not deleted underneath it.
  // If docker is unavailable, isRunning() throws before anything is deleted.
  const running: string[] = [];
  for (const server of servers) {
    if (await isRunning(server)) running.push(server.docker_container);
  }
  if (running.length > 0) {
    console.error("Cassandra is still running in: " + running.join(", ") + ".");
    console.error("Run `npm run stop-db` first, then run `npm run start-db` again.");
    process.exitCode = 1;
    return;
  }

  // Leftover containers are removed too, so the new ones use the current settings in config.json.
  await removeContainers(servers);
  removeData(servers);
  await startCluster(servers);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});