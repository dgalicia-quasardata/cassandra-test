import { loadConfig, removeContainers, removeData, stopCluster } from "./lib/DbTools";

async function main(): Promise<void> {
  const servers = loadConfig(__dirname);

  const failures = await stopCluster(servers);
  if (failures.length > 0) {
    console.error(`Failed to stop: ${failures.join(", ")}`);
    process.exitCode = 1;
    return;
  }

  // Every node is stopped, so it is safe to delete their containers and data directories.
  await removeContainers(servers);
  removeData(servers);

  console.log("All Cassandra servers stopped.");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
