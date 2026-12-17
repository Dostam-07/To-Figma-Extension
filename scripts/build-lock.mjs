import { mkdir, open, rm } from "node:fs/promises";
import { resolve } from "node:path";

/** Concurrent builds and packagers must never share staging or final output. */
export async function lockBuild() {
  await mkdir("dist", { recursive: true });
  const path = resolve("dist/.build-lock");
  let file;
  try {
    file = await open(path, "wx");
  } catch {
    throw Error("Another build or package operation holds dist/.build-lock. Wait for it to finish. After an interrupted process, remove that lock before retrying.");
  }
  await file.writeFile(String(process.pid));
  return async () => {
    await file.close();
    await rm(path);
  };
}

export async function invalidateArchives() {
  for (const name of ["Browser-Extension", "Figma-Plugin", "Local-Bridge", "Complete", "Source"])
    await rm(resolve("dist", "To-Figma-" + name + ".zip"), { force: true });
  await rm(resolve("dist/SHA256SUMS.txt"), { force: true });
}
