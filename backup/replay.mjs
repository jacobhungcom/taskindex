// src/core/tags.ts
var TAG_KINDS = ["general", "person", "place"];

// src/core/perspective-rules.ts
var object = (x) => !!x && typeof x === "object" && !Array.isArray(x);
var keys = (x, allowed) => Object.keys(x).every((k) => allowed.includes(k));
var id = (x) => typeof x === "string" && x.length > 0 && x.length <= 200;
var AVAILABILITY = ["firstAvailable", "available", "remaining", "everything"];
function validCondition(x) {
  if (!object(x) || typeof x.type !== "string") return false;
  switch (x.type) {
    case "availability":
      return keys(x, ["type", "value"]) && AVAILABILITY.includes(String(x.value));
    case "inbox":
    case "untagged":
      return keys(x, ["type"]);
    case "project":
    case "folder":
    case "tag":
      return keys(x, ["type", "id"]) && id(x.id);
    case "tagKind":
      return keys(x, ["type", "value"]) && ["general", "person", "place"].includes(String(x.value));
    case "flagged":
      return keys(x, ["type", "value"]) && typeof x.value === "boolean";
    case "due":
    case "planned":
    case "completed":
      return keys(x, ["type", "withinDays"]) && Number.isInteger(x.withinDays) && Number(x.withinDays) >= 0 && Number(x.withinDays) <= 366;
    case "noDue":
      return keys(x, ["type"]);
    case "deferred":
      return keys(x, ["type", "value"]) && typeof x.value === "boolean";
    case "status":
      return keys(x, ["type", "value"]) && ["active", "onHold", "completed", "dropped"].includes(String(x.value));
    case "estimate":
      return keys(x, ["type", "maxMinutes"]) && Number.isInteger(x.maxMinutes) && Number(x.maxMinutes) > 0 && Number(x.maxMinutes) <= 10080;
    case "text":
      return keys(x, ["type", "value"]) && typeof x.value === "string" && x.value.length > 0 && x.value.length <= 200;
    default:
      return false;
  }
}
function validRules(x, depth = 0) {
  if (!object(x) || !keys(x, ["match", "conditions"]) || !["all", "any", "none"].includes(String(x.match)) || !Array.isArray(x.conditions) || x.conditions.length > 50 || depth > 3) return false;
  return x.conditions.every((c) => object(c) && "match" in c ? validRules(c, depth + 1) : validCondition(c));
}
function validDisplay(x) {
  if (!object(x) || !keys(x, ["group", "sort", "layout"])) return false;
  return (x.group === void 0 || ["project", "tag", "due", "none"].includes(String(x.group))) && (x.sort === void 0 || ["outline", "due", "name"].includes(String(x.sort))) && (x.layout === void 0 || ["outline", "flat"].includes(String(x.layout)));
}

// src/core/rank.ts
var alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
var base = BigInt(alphabet.length);
function wouldCycle(state, entity, id3, parent) {
  if (parent === null) return false;
  const seen = /* @__PURE__ */ new Set([id3]);
  let cursor = parent;
  while (cursor) {
    if (seen.has(cursor)) return true;
    seen.add(cursor);
    const item = state.entities[entity][cursor];
    if (!item) return false;
    const next = item.fields[entity === "task" ? "location" : "parentId"]?.value;
    cursor = entity === "task" ? next && typeof next === "object" && "kind" in next && next.kind === "task" && "id" in next ? String(next.id) : null : typeof next === "string" ? next : null;
  }
  return false;
}

// src/core/repeat.ts
var object2 = (x) => !!x && typeof x === "object" && !Array.isArray(x);
var keys2 = (x, allowed) => Object.keys(x).every((k) => allowed.includes(k));
var day = (x) => typeof x === "string" && /^\d{4}-\d\d-\d\d$/.test(x);
var int = (x, min, max) => Number.isInteger(x) && Number(x) >= min && Number(x) <= max;
var monthDayOk = (d) => Number.isInteger(d) && (d === -1 || int(d, 1, 31));
function validRepeat(x) {
  if (x === null) return true;
  if (!object2(x) || !keys2(x, ["series", "occurrence", "rule", "method", "catchUp", "until", "basedOn", "count", "made"])) return false;
  if (typeof x.series !== "string" || !x.series || x.series.length > 150 || /[~/]/.test(x.series)) return false;
  if (!int(x.occurrence, 0, 1e9)) return false;
  if (!["fixed", "fromCompletion"].includes(String(x.method))) return false;
  if (x.catchUp !== void 0 && typeof x.catchUp !== "boolean") return false;
  if (x.until !== void 0 && !day(x.until)) return false;
  if (x.basedOn !== void 0 && !["due", "defer", "planned"].includes(String(x.basedOn))) return false;
  if (x.count !== void 0 && !int(x.count, 1, 1e5)) return false;
  if (x.made !== void 0 && !int(x.made, 0, 1e5)) return false;
  const r = x.rule;
  if (!object2(r) || !keys2(r, ["freq", "interval", "weekdays", "monthDays", "monthDay", "monthWeek"])) return false;
  if (!["minutely", "hourly", "daily", "weekly", "monthly", "yearly"].includes(String(r.freq)) || !int(r.interval, 1, 999)) return false;
  if (r.weekdays !== void 0 && (r.freq !== "weekly" || !Array.isArray(r.weekdays) || !r.weekdays.length || !r.weekdays.every((d) => int(d, 0, 6)) || new Set(r.weekdays).size !== r.weekdays.length)) return false;
  if (r.monthDays !== void 0 && (r.freq !== "monthly" || !Array.isArray(r.monthDays) || !r.monthDays.length || r.monthDays.length > 32 || !r.monthDays.every(monthDayOk) || new Set(r.monthDays).size !== r.monthDays.length)) return false;
  if (r.monthDay !== void 0 && (r.freq !== "monthly" || !monthDayOk(r.monthDay))) return false;
  if (r.monthWeek !== void 0) {
    const w = r.monthWeek;
    if (r.freq !== "monthly" || !object2(w) || !keys2(w, ["ordinal", "day"]) || ![1, 2, 3, 4, 5, -1, -2].includes(Number(w.ordinal)) || !(int(w.day, 0, 6) || ["day", "weekday", "weekend"].includes(String(w.day)))) return false;
  }
  const monthly = [r.monthDays, r.monthDay, r.monthWeek].filter((v) => v !== void 0).length;
  return monthly <= 1;
}
var value = (item, key) => item?.fields[key]?.value;
var isRepeatingFromCompletion = (item) => {
  const r = value(item, "repeat");
  return validRepeat(r) && !!r && r.method === "fromCompletion";
};

// src/core/payload.ts
var entities = ["task", "project", "folder", "tag", "perspective"];
var fields = {
  task: ["name", "note", "location", "rank", "deferAt", "plannedAt", "dueAt", "completedAt", "droppedAt", "status", "flagged", "estimateMinutes", "repeat"],
  project: ["name", "note", "folderId", "rank", "status", "kind", "deferAt", "dueAt", "completedAt", "flagged", "reviewIntervalDays", "repeat"],
  folder: ["name", "parentId", "rank"],
  tag: ["name", "parentId", "rank", "status", "kind", "note", "place"],
  perspective: ["name", "icon", "color", "rank", "rules", "display"]
};
var object3 = (x) => !!x && typeof x === "object" && !Array.isArray(x);
var keys3 = (x, allowed) => Object.keys(x).every((k) => allowed.includes(k));
var id2 = (x) => typeof x === "string" && x.length > 0 && x.length <= 200;
var coordinate = (x, limit) => typeof x === "number" && Number.isFinite(x) && Math.abs(x) <= limit;
var validPlace = (x) => object3(x) && keys3(x, ["address", "lat", "lng"]) && Object.keys(x).length > 0 && (x.address === void 0 || typeof x.address === "string" && x.address.length <= 500) && (x.lat === void 0 && x.lng === void 0 || coordinate(x.lat, 90) && coordinate(x.lng, 180));
var date = (x) => x === null || typeof x === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(x);
function validField(entity, field, value2) {
  if (!fields[entity].includes(field)) return false;
  if (field === "location") return object3(value2) && (value2.kind === "inbox" && keys3(value2, ["kind"]) || (value2.kind === "project" || value2.kind === "task") && id2(value2.id) && keys3(value2, ["kind", "id"]));
  if (field === "place") return value2 === null || validPlace(value2);
  if (field === "repeat") return validRepeat(value2);
  if (entity === "perspective" && field === "rules") return validRules(value2);
  if (entity === "perspective" && field === "display") return validDisplay(value2);
  if (entity === "perspective" && field === "color") return typeof value2 === "string" && /^#[0-9A-Fa-f]{6}$/.test(value2);
  if (entity === "perspective" && field === "icon") return typeof value2 === "string" && value2.length > 0 && value2.length <= 32;
  if (field === "rank") return value2 === null || typeof value2 === "string" && value2.length > 0 && value2.length <= 200 && /^[0-9A-Za-z]+$/.test(value2);
  if (["deferAt", "plannedAt", "dueAt", "completedAt", "droppedAt"].includes(field)) return date(value2);
  if (["flagged"].includes(field)) return typeof value2 === "boolean";
  if (["estimateMinutes", "reviewIntervalDays"].includes(field)) return value2 === null || typeof value2 === "number" && Number.isFinite(value2) && value2 >= 0;
  if (["folderId", "parentId"].includes(field)) return value2 === null || id2(value2);
  if (field === "status") return typeof value2 === "string" && (entity === "tag" ? ["active", "onHold", "dropped"] : ["active", "onHold", "completed", "dropped"]).includes(value2);
  if (field === "kind") return entity === "tag" ? value2 === null || TAG_KINDS.includes(value2) : ["sequential", "parallel", "singleActions"].includes(String(value2));
  return typeof value2 === "string";
}
function validatePayload(value2) {
  if (!object3(value2) || !keys3(value2, ["v", "ops"]) || value2.v !== 1 || !Array.isArray(value2.ops) || value2.ops.length < 1 || value2.ops.length > 500) return false;
  return value2.ops.every((raw) => {
    if (!object3(raw) || typeof raw.op !== "string") return false;
    if (raw.op === "tagAdd" || raw.op === "tagRemove") return keys3(raw, ["op", "taskId", "tagId"]) && id2(raw.taskId) && id2(raw.tagId);
    if (!entities.includes(raw.entity) || !id2(raw.id)) return false;
    const entity = raw.entity;
    if (raw.op === "delete" || raw.op === "restore") return keys3(raw, ["op", "entity", "id"]);
    if (raw.op === "set") return keys3(raw, ["op", "entity", "id", "field", "value"]) && typeof raw.field === "string" && validField(entity, raw.field, raw.value);
    if (raw.op === "create") return keys3(raw, ["op", "entity", "id", "fields"]) && object3(raw.fields) && Object.entries(raw.fields).every(([f, v]) => validField(entity, f, v));
    return false;
  });
}
var asPayload = (value2) => validatePayload(value2) ? value2 : null;

// src/core/canonical.ts
function canonical(value2) {
  if (Array.isArray(value2)) return `[${value2.map(canonical).join(",")}]`;
  if (value2 && typeof value2 === "object") return `{${Object.entries(value2).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
  return JSON.stringify(value2);
}

// src/core/state.ts
var cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
var empty = () => ({ entities: { task: {}, project: {}, folder: {}, tag: {}, perspective: {} }, conflicts: [], transactions: {}, tips: {}, tagVersions: {}, linear: true, lastTxId: null });
var stableStringify = (state) => canonical(state);
function replay(log) {
  const state = empty();
  for (const tx of [...log].sort((a, b) => a.seq - b.seq)) applyInPlace(state, tx);
  return state;
}
function apply(state, tx) {
  if (state.transactions[tx.id]) return state;
  const s = structuredClone(state);
  return applyInPlace(s, tx);
}
function applyInPlace(s, tx) {
  if (s.transactions[tx.id]) return s;
  const linearStep = s.linear && (s.lastTxId === null ? tx.parents.length === 0 : tx.parents.length === 1 && tx.parents[0] === s.lastTxId);
  const ancestors = /* @__PURE__ */ new Map();
  const isAncestor = (candidate) => {
    if (candidate === tx.id) return true;
    if (linearStep && !!s.transactions[candidate]) return true;
    if (ancestors.has(candidate)) return ancestors.get(candidate);
    const target = s.transactions[candidate];
    if (!target) return false;
    const seen = /* @__PURE__ */ new Set();
    const stack = [...tx.parents];
    while (stack.length) {
      const id3 = stack.pop();
      if (id3 === candidate) {
        ancestors.set(candidate, true);
        return true;
      }
      if (seen.has(id3)) continue;
      seen.add(id3);
      const p = s.transactions[id3];
      if (p && p.seq > target.seq) stack.push(...p.parents);
    }
    ancestors.set(candidate, false);
    return false;
  };
  const incoming = (value2) => ({ value: value2, hlc: tx.hlc, txId: tx.id, seq: tx.seq });
  const wins = (a, b) => cmp(a.hlc, b.hlc) > 0 || a.hlc === b.hlc && cmp(a.txId, b.txId) > 0;
  const conflict = (entity, id3, field, winner, loser, reason) => s.conflicts.push({ entity, id: id3, field, winner, loser, reason, txId: tx.id });
  const write = (entity, id3, field, value2, generated = false) => {
    const item = s.entities[entity][id3];
    if (!item) {
      conflict(entity, id3, field, void 0, incoming(value2), "\u627E\u4E0D\u5230\u9805\u76EE");
      return;
    }
    const next = incoming(value2), prev = item.fields[field];
    if (prev && prev.txId !== tx.id && !isAncestor(prev.txId)) {
      const earliest = generated && (entity === "task" || entity === "project") && ["dueAt", "deferAt", "plannedAt"].includes(field) && isRepeatingFromCompletion(item) && typeof prev.value === "string" && typeof value2 === "string";
      if (earliest) {
        const newWins2 = String(value2) < String(prev.value);
        conflict(entity, id3, field, newWins2 ? next : prev, newWins2 ? prev : next, "\u9019\u4E00\u671F\u5728\u5169\u53F0\u88DD\u7F6E\u90FD\u52FE\u4E86\u5B8C\u6210\uFF0C\u4EE5\u8F03\u65E9\u5B8C\u6210\u70BA\u6E96");
        if (newWins2) item.fields[field] = next;
        return;
      }
      const newWins = wins(next, prev);
      if (canonical(next.value) !== canonical(prev.value)) conflict(entity, id3, field, newWins ? next : prev, newWins ? prev : next);
      if (!newWins) return;
    }
    const parent = entity === "task" && field === "location" && value2 && typeof value2 === "object" && "kind" in value2 && value2.kind === "task" && "id" in value2 ? String(value2.id) : (entity === "folder" || entity === "tag") && field === "parentId" && typeof value2 === "string" ? value2 : null;
    if (parent !== null && wouldCycle(s, entity, id3, parent)) {
      conflict(entity, id3, field, prev, next, "\u79FB\u52D5\u6703\u5F62\u6210\u8FF4\u5708");
      return;
    }
    item.fields[field] = next;
    if (field === "deleted") item.deleted = Boolean(value2);
  };
  const tag = (op, taskId, tagId) => {
    const item = s.entities.task[taskId];
    if (!item) {
      conflict("task", taskId, `tag:${tagId}`, void 0, incoming(op), "\u627E\u4E0D\u5230\u9805\u76EE");
      return;
    }
    const key = `${taskId}\0${tagId}`, record = s.tagVersions[key] ?? {};
    const side = op === "tagAdd" ? "add" : "remove";
    record[side] = incoming(true);
    s.tagVersions[key] = record;
    const add = record.add, remove = record.remove;
    let present = !!add;
    if (add && remove) {
      if (add.txId === remove.txId) present = op === "tagAdd";
      else if (op === "tagRemove" && isAncestor(add.txId)) present = false;
      else if (op === "tagAdd" && isAncestor(remove.txId)) present = true;
      else {
        present = true;
        conflict("task", taskId, `tag:${tagId}`, add, remove);
      }
    }
    item.tags = item.tags.filter((x) => x !== tagId);
    if (present) item.tags.push(tagId);
    item.tags.sort(cmp);
  };
  const payload = asPayload(tx.payload);
  if (!payload) conflict("task", "", "payload", void 0, void 0, "\u683C\u5F0F\u4E0D\u652F\u63F4");
  else for (const op of payload.ops) {
    if (op.op === "create") {
      const existing = s.entities[op.entity][op.id];
      if (!existing) s.entities[op.entity][op.id] = { id: op.id, fields: {}, deleted: false, tags: [] };
      else if ((op.entity === "task" || op.entity === "project") && op.id.includes("~") && "repeat" in op.fields) {
        const first = Object.values(existing.fields).sort((a, b) => a.seq - b.seq)[0];
        if (first && first.txId !== tx.id && !isAncestor(first.txId)) conflict(op.entity, op.id, "repeat", first, incoming(op.fields.repeat), "\u5169\u53F0\u88DD\u7F6E\u90FD\u7522\u751F\u4E86\u9019\u4E00\u671F\u91CD\u8907\u4EFB\u52D9\uFF0C\u5DF2\u5408\u6210\u4E00\u7B46");
      }
      for (const [field, value2] of Object.entries(op.fields).sort(([a], [b]) => a === "repeat" ? -1 : b === "repeat" ? 1 : cmp(a, b))) write(op.entity, op.id, field, value2, (op.entity === "task" || op.entity === "project") && op.id.includes("~"));
    } else if (op.op === "set") write(op.entity, op.id, op.field, op.value);
    else if (op.op === "delete" || op.op === "restore") write(op.entity, op.id, "deleted", op.op === "delete");
    else if (op.op === "tagAdd" || op.op === "tagRemove") tag(op.op, op.taskId, op.tagId);
  }
  s.transactions[tx.id] = { seq: tx.seq, parents: [...tx.parents], deviceId: tx.deviceId };
  for (const p of tx.parents) delete s.tips[p];
  s.tips[tx.id] = true;
  s.linear = linearStep;
  s.lastTxId = tx.id;
  return s;
}
var frontier = (state) => Object.keys(state.tips).sort(cmp);
function taskStatus(item) {
  const explicit = item.fields.status?.value;
  if (explicit === "active" || explicit === "onHold" || explicit === "completed" || explicit === "dropped") return explicit;
  return item.fields.completedAt?.value ? "completed" : "active";
}
function tagDescendants(state, tagId) {
  const result = /* @__PURE__ */ new Set();
  const root = state.entities.tag[tagId];
  if (!root || root.deleted) return result;
  result.add(tagId);
  let changed = true;
  while (changed) {
    changed = false;
    for (const tag of Object.values(state.entities.tag)) {
      if (tag.deleted || result.has(tag.id)) continue;
      const parent = tag.fields.parentId?.value;
      if (typeof parent === "string" && result.has(parent)) {
        result.add(tag.id);
        changed = true;
      }
    }
  }
  return result;
}
var MAX_CONTAINER_DEPTH = 128;
function taskContainerChain(state, id3, memo) {
  const path = [], seen = /* @__PURE__ */ new Set();
  let cursor = id3, base2 = { root: void 0, closed: false, deleted: false };
  while (true) {
    const cached = memo.get(cursor);
    if (cached) {
      base2 = cached;
      break;
    }
    if (seen.has(cursor) || path.length >= MAX_CONTAINER_DEPTH) break;
    const item = state.entities.task[cursor];
    if (!item) break;
    seen.add(cursor);
    path.push(cursor);
    const location = item.fields.location?.value;
    if (location?.kind === "task" && typeof location.id === "string") {
      cursor = location.id;
      continue;
    }
    if (location?.kind === "project" || location?.kind === "inbox") base2 = { root: location, closed: false, deleted: false };
    break;
  }
  for (let index = path.length - 1; index >= 0; index--) {
    const item = state.entities.task[path[index]];
    const status = taskStatus(item);
    base2 = { root: base2.root, closed: base2.closed || status === "completed" || status === "dropped", deleted: base2.deleted || item.deleted };
    memo.set(item.id, base2);
  }
  return base2;
}
function folderDescendants(state, folderId) {
  const found = /* @__PURE__ */ new Set(), root = state.entities.folder[folderId];
  if (!root || root.deleted) return found;
  const children = /* @__PURE__ */ new Map();
  for (const folder of Object.values(state.entities.folder)) {
    if (folder.deleted) continue;
    const parent = folder.fields.parentId?.value;
    if (typeof parent !== "string") continue;
    const siblings = children.get(parent) ?? [];
    siblings.push(folder.id);
    children.set(parent, siblings);
  }
  const queue = [[folderId, 0]];
  for (let index = 0; index < queue.length; index++) {
    const [id3, depth] = queue[index];
    if (found.has(id3)) continue;
    found.add(id3);
    if (depth >= MAX_CONTAINER_DEPTH) continue;
    for (const child of children.get(id3) ?? []) if (!found.has(child)) queue.push([child, depth + 1]);
  }
  return found;
}
function query(state, filter = {}) {
  const result = [];
  const matchingTags = filter.tagId ? tagDescendants(state, filter.tagId) : null;
  const folders = filter.folderId ? folderDescendants(state, filter.folderId) : null;
  const folderProjects = folders ? new Set(Object.values(state.entities.project).filter((project) => !project.deleted && folders.has(String(project.fields.folderId?.value ?? ""))).map((project) => project.id)) : null;
  const chainMemo = /* @__PURE__ */ new Map();
  for (const item of Object.values(state.entities.task)) {
    const get = (k) => item.fields[k]?.value;
    const location = get("location");
    const chain = taskContainerChain(state, item.id, chainMemo);
    const project = chain.root?.kind === "project" ? state.entities.project[chain.root.id] : void 0;
    if (!filter.includeDeleted && (chain.deleted || project?.deleted)) continue;
    if (!filter.includeCompleted && (chain.closed || project && ["completed", "dropped"].includes(String(project.fields.status?.value)))) continue;
    const status = taskStatus(item);
    if (filter.inbox && location?.kind !== "inbox") continue;
    if (filter.projectId && (!state.entities.project[filter.projectId] || (filter.includeDescendants === false ? location?.kind !== "project" || location.id !== filter.projectId : chain.root?.kind !== "project" || chain.root.id !== filter.projectId))) continue;
    if (folderProjects && !(chain.root?.kind === "project" && folderProjects.has(chain.root.id))) continue;
    if (matchingTags && !item.tags.some((id3) => matchingTags.has(id3))) continue;
    if (filter.dueBefore && (!(typeof get("dueAt") === "string") || String(get("dueAt")) > filter.dueBefore)) continue;
    if (filter.flagged !== void 0 && get("flagged") !== filter.flagged) continue;
    if (filter.keyword && !`${get("name") ?? ""} ${get("note") ?? ""}`.toLowerCase().includes(filter.keyword.toLowerCase())) continue;
    result.push({ id: item.id, name: String(get("name") ?? ""), status, note: get("note"), location, rank: get("rank"), dueAt: get("dueAt"), deferAt: get("deferAt"), plannedAt: get("plannedAt"), completedAt: get("completedAt"), flagged: get("flagged"), deleted: item.deleted, tags: [...item.tags] });
  }
  return result.sort((a, b) => cmp(a.id, b.id));
}
function compactTasks(state, views, includeDeleted = false) {
  const memo = /* @__PURE__ */ new Map();
  return views.map((view) => {
    const row = { id: view.id, name: view.name, status: view.status };
    for (const date2 of ["dueAt", "deferAt", "plannedAt"]) if (view[date2]) row[date2] = view[date2];
    if (view.flagged === true) row.flagged = true;
    if (includeDeleted && view.deleted) row.deleted = true;
    if (view.note) row.hasNote = true;
    const root = taskContainerChain(state, view.id, memo).root;
    if (root?.kind === "project") {
      row.projectId = root.id;
      const project = state.entities.project[root.id];
      if (project) row.projectName = String(project.fields.name?.value ?? "");
    }
    if (view.location?.kind === "task") {
      row.parentId = view.location.id;
      const parent = state.entities.task[view.location.id];
      if (parent) row.parentName = String(parent.fields.name?.value ?? "");
    }
    const tags = view.tags.map((id3) => ({ id: id3, item: state.entities.tag[id3] })).filter((pair) => pair.item && !pair.item.deleted).sort((a, b) => cmp(a.id, b.id));
    if (tags.length) {
      row.tagIds = tags.map((pair) => pair.id);
      row.tagNames = tags.map((pair) => String(pair.item.fields.name?.value ?? ""));
    }
    return row;
  });
}
function compactProjects(state, includeDeleted = false) {
  return Object.values(state.entities.project).filter((project) => includeDeleted || !project.deleted).map((project) => {
    const get = (name) => project.fields[name]?.value;
    const row = { id: project.id, name: String(get("name") ?? "") };
    for (const name of ["status", "kind", "dueAt"]) if (get(name) != null) row[name] = get(name);
    if (get("flagged") === true) row.flagged = true;
    const folderId = get("folderId");
    if (typeof folderId === "string") {
      row.folderId = folderId;
      const names = [], seen = /* @__PURE__ */ new Set();
      let cursor = folderId;
      while (cursor && names.length < MAX_CONTAINER_DEPTH && !seen.has(cursor)) {
        seen.add(cursor);
        const folder = state.entities.folder[cursor];
        if (!folder) break;
        names.push(String(folder.fields.name?.value ?? ""));
        const parent = folder.fields.parentId?.value;
        cursor = typeof parent === "string" ? parent : null;
      }
      if (names.length) row.folderPath = names.reverse().join("/");
    }
    return row;
  });
}
export {
  apply,
  applyInPlace,
  compactProjects,
  compactTasks,
  folderDescendants,
  frontier,
  query,
  replay,
  stableStringify,
  tagDescendants,
  taskContainerChain,
  taskStatus
};
