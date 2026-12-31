import { pathToFileURL } from "node:url";
import { openPublicationIntake } from "../../international/archive/publication-runtime.mjs";
import { runCommand } from "./command.mjs";

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const state = await runCommand(process.argv.slice(2), process.stdin, () => openPublicationIntake(process.env));
  console.log(state);
  if (state === "error") process.exitCode = 1;
}
