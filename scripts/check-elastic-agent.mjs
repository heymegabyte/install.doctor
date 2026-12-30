import { accessSync, constants, statSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

// Inspect files directly. An executable discovered on PATH may be untrusted.
export function hasElasticAgent(searchPath) {
  return searchPath.split(delimiter).filter(isAbsolute).some(directory => {
    const file = join(directory, "elastic-agent");
    try {
      if (!statSync(file).isFile()) return false;
      accessSync(file, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

if (import.meta.main) {
  console.log(JSON.stringify({ executableFound: hasElasticAgent(process.env.PATH ?? "") }));
}
