import { cp, mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoot = path.join(projectRoot, ".agents", "skills");
const targetRoot = path.join(projectRoot, ".claude", "skills");

async function main() {
  const sourceInfo = await stat(sourceRoot).catch(() => null);
  if (!sourceInfo?.isDirectory()) {
    throw new Error("Canonical skills directory not found: .agents/skills");
  }

  const skillNames = await readdir(sourceRoot);
  if (skillNames.length === 0) {
    throw new Error("No skills found in .agents/skills");
  }

  await mkdir(targetRoot, { recursive: true });

  for (const name of skillNames) {
    const source = path.join(sourceRoot, name);
    const info = await stat(source);
    if (!info.isDirectory()) continue;

    await cp(source, path.join(targetRoot, name), {
      recursive: true,
      force: true,
    });
    process.stdout.write(`Synced ${name}\n`);
  }

  process.stdout.write(
    `Synced ${skillNames.length} canonical skill folder(s) to .claude/skills/.\n`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
