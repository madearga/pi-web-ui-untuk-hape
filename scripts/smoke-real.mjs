/**
 * Opt-in real-Pi smoke check. Non-token-spending: it initializes the real
 * adapter and lists authenticated models (auth checks only, no model calls).
 * Run with: npm run smoke:real
 */
import { RealAdapter } from "../dist-server/server/adapter/real.js";

const adapter = await RealAdapter.create({});
const boot = await adapter.getBootstrap();
console.log(`pi version: ${boot.pi.version}`);
console.log(`agentDir: ${boot.pi.agentDir}`);
console.log(`sessionDir: ${boot.pi.sessionDir}`);
console.log(`hasAuth: ${boot.pi.hasAuth}`);
console.log(`authenticated models: ${boot.pi.authenticatedModels.length}`);
if (boot.pi.authenticatedModels.length === 0) {
  console.log("No authenticated model. Run `pi` and `/login` locally, then retry.");
  process.exit(1);
}
console.log("Real Pi adapter initialized OK (no model tokens spent).");
process.exit(0);
