const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

function emptyLibrary(deviceName) {
  return {
    format: "grove-library",
    formatVersion: 1,
    deviceId: `dev_${Date.now().toString(36)}`,
    deviceName: deviceName || os.hostname(),
    profiles: [],
    tombstones: [],
    runs: [],
    seeded: false,
  };
}

function readLibrary(file) {
  try {
    const raw = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.format !== "grove-library") return emptyLibrary();
    return {
      ...emptyLibrary(),
      ...parsed,
      profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
      tombstones: Array.isArray(parsed.tombstones) ? parsed.tombstones : [],
      runs: Array.isArray(parsed.runs) ? parsed.runs : [],
    };
  } catch (error) {
    if (error && error.code !== "ENOENT") {
      const backup = `${file}.bad-${Date.now()}`;
      try {
        fs.copyFileSync(file, backup);
      } catch {
        // The broken file stays put if it cannot be copied.
      }
    }
    return emptyLibrary();
  }
}

function writeLibrary(file, library) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(library, null, 2));
  fs.renameSync(tmp, file);
}

function mergeSave(current, incoming) {
  if (!incoming || typeof incoming !== "object") return current;
  const tombstones = new Map();
  for (const item of current.tombstones || []) tombstones.set(item.id, item);
  for (const item of incoming.tombstones || []) {
    if (!item?.id) continue;
    const prev = tombstones.get(item.id);
    if (!prev || (item.revision || 0) >= (prev.revision || 0)) tombstones.set(item.id, item);
  }

  const profiles = new Map();
  for (const profile of incoming.profiles || []) {
    if (profile?.id && Array.isArray(profile.nodes)) profiles.set(profile.id, profile);
  }
  for (const profile of current.profiles || []) {
    const other = profiles.get(profile.id);
    if (!other || (profile.revision || 0) > (other.revision || 0)) profiles.set(profile.id, profile);
  }
  for (const [id, tombstone] of tombstones) {
    const profile = profiles.get(id);
    if (profile && (tombstone.revision || 0) >= (profile.revision || 0)) profiles.delete(id);
  }

  const runs = new Map();
  for (const run of [...(current.runs || []), ...(incoming.runs || [])]) {
    if (!run?.id || !Array.isArray(run.path)) continue;
    const prev = runs.get(run.id);
    if (!prev || String(run.updatedAt || "") >= String(prev.updatedAt || "")) runs.set(run.id, run);
  }

  return {
    format: "grove-library",
    formatVersion: 1,
    deviceId: current.deviceId,
    deviceName: current.deviceName,
    seeded: Boolean(incoming.seeded || current.seeded),
    profiles: [...profiles.values()],
    tombstones: [...tombstones.values()],
    runs: [...runs.values()].sort((a, b) => (String(a.updatedAt) < String(b.updatedAt) ? 1 : -1)),
  };
}

function applyFieldSync(library, request) {
  let next = library;
  let adoptedProfiles = 0;
  let acceptedRuns = 0;
  for (const incoming of request.profiles || []) {
    if (!incoming?.id || !Array.isArray(incoming.nodes)) continue;
    const tombstone = (next.tombstones || []).find((item) => item.id === incoming.id);
    if (tombstone && tombstone.revision >= (incoming.revision || 0)) continue;
    const current = next.profiles.find((item) => item.id === incoming.id);
    if (!current || (incoming.revision || 0) > (current.revision || 0)) {
      next = {
        ...next,
        profiles: current
          ? next.profiles.map((item) => (item.id === incoming.id ? incoming : item))
          : [...next.profiles, incoming],
        tombstones: (next.tombstones || []).filter((item) => item.id !== incoming.id),
      };
      adoptedProfiles += 1;
    }
  }
  for (const run of request.runs || []) {
    if (!run?.id || !Array.isArray(run.path)) continue;
    const current = next.runs.find((item) => item.id === run.id);
    if (!current || String(run.updatedAt || "") > String(current.updatedAt || "")) {
      next = {
        ...next,
        runs: current ? next.runs.map((item) => (item.id === run.id ? run : item)) : [run, ...next.runs],
      };
      acceptedRuns += 1;
    }
  }
  next = {
    ...next,
    runs: [...next.runs].sort((a, b) => (String(a.updatedAt) < String(b.updatedAt) ? 1 : -1)),
  };
  return { library: next, adoptedProfiles, acceptedRuns };
}

function bundleFrom(library) {
  return {
    format: "grove-bundle",
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    profiles: library.profiles,
    runs: library.runs,
    tombstones: library.tombstones,
  };
}

module.exports = {
  emptyLibrary,
  readLibrary,
  writeLibrary,
  mergeSave,
  applyFieldSync,
  bundleFrom,
};
