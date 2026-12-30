// src/shared/events.ts
var FAMILY_EVENTS = new Set([
  "session.created",
  "session.deleted",
  "session.archived",
  "session.unarchived",
  "session.moved",
  "session.renamed",
  "session.forked"
]);
var CONTENT_EVENT = /^session\.(step|text|tool|compaction|reasoning|message|revert)\./;
function isFamilyEvent(type) {
  return FAMILY_EVENTS.has(type);
}
function isContentEvent(type) {
  return CONTENT_EVENT.test(type);
}

// src/shared/family.ts
function flattenFamily(rootId, sessions) {
  const byId = new Map;
  for (const session of sessions) {
    if (!byId.has(session.id))
      byId.set(session.id, session);
  }
  const root = byId.get(rootId);
  if (!root)
    return [];
  const children = new Map;
  for (const session of sessions) {
    if (!session.parentID)
      continue;
    const list = children.get(session.parentID) ?? [];
    list.push(session);
    children.set(session.parentID, list);
  }
  const others = [];
  const visited = new Set([rootId]);
  const queue = [rootId];
  while (queue.length > 0) {
    const id = queue.shift();
    for (const child of children.get(id) ?? []) {
      if (visited.has(child.id))
        continue;
      visited.add(child.id);
      if (child.time.archived !== undefined)
        continue;
      others.push(child);
      queue.push(child.id);
    }
  }
  others.sort((a, b) => a.time.created - b.time.created || a.id.localeCompare(b.id));
  return [root, ...others];
}
async function resolveRootID(api, sessionId, signal) {
  let current = sessionId;
  const seen = new Set;
  for (let hop = 0;hop < 100; hop++) {
    if (seen.has(current))
      return current;
    seen.add(current);
    const info = await api.session.get({ sessionID: current }, { signal });
    if (!info.parentID || seen.has(info.parentID))
      return current;
    current = info.parentID;
  }
  console.warn(`[opencode-subagent-grid] resolveRootID reached 100-hop limit for ${sessionId}`);
  return current;
}
async function discoverFamily(api, rootId, options) {
  const signal = options?.signal;
  const pageSize = Math.max(1, Math.floor(options?.pageSize ?? 200));
  const maxPages = Math.max(1, Math.floor(options?.maxPages ?? 1000));
  const root = await api.session.get({ sessionID: rootId }, { signal });
  const collected = [];
  const visited = new Set([rootId]);
  const queue = [rootId];
  while (queue.length > 0) {
    const id = queue.shift();
    let cursor;
    const seenCursors = new Set;
    let pages = 0;
    for (;; ) {
      const page = await api.session.list({ parentID: id, order: "asc", limit: pageSize, ...cursor ? { cursor } : {} }, { signal });
      pages++;
      for (const child of page.data) {
        collected.push(child);
        if (visited.has(child.id))
          continue;
        visited.add(child.id);
        if (child.time.archived !== undefined)
          continue;
        queue.push(child.id);
      }
      const next = page.cursor?.next;
      if (!next)
        break;
      if (seenCursors.has(next) || pages >= maxPages) {
        console.warn(`[opencode-subagent-grid] discoverFamily stopped paginating parent ${id} after ${pages} page(s)`);
        break;
      }
      seenCursors.add(next);
      cursor = next;
    }
  }
  return flattenFamily(rootId, [root, ...collected]);
}

// src/shared/viewmodel.ts
var DEFAULT_MAX_ITEMS = 200;
var DEFAULT_MAX_TEXT_CHARS = 16000;
var MAX_TOOL_TEXT_CHARS = 8000;
function capText(value, limit) {
  if (value.length <= limit)
    return { text: value, cut: false };
  return { text: `${value.slice(0, limit - 1)}…`, cut: true };
}
function stringifyValue(value) {
  if (typeof value === "string")
    return value;
  if (value === undefined || value === null)
    return "";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}
function toolInputText(input) {
  const text = stringifyValue(input).trim();
  if (!text || text === "{}")
    return;
  return text;
}
function toolOutputText(content, metadata) {
  if (Array.isArray(content)) {
    const text = content.map((part) => {
      if (!part || typeof part !== "object")
        return "";
      const record = part;
      if (record.type === "text" && typeof record.text === "string")
        return record.text;
      if (record.type === "file") {
        const name = typeof record.name === "string" && record.name.trim() ? `: ${record.name.trim()}` : "";
        return `[file${name}]`;
      }
      if (record.type === "image")
        return "[image]";
      return "";
    }).filter(Boolean).join(`
`).trim();
    if (text)
      return text;
  }
  if (metadata && typeof metadata === "object") {
    const output = metadata.output;
    if (typeof output === "string" && output.trim())
      return output.trim();
  }
  return;
}
function toolErrorText(error) {
  if (!error)
    return;
  if (typeof error === "string")
    return error.trim() || undefined;
  if (typeof error === "object" && typeof error.message === "string") {
    return error.message.trim() || undefined;
  }
  return stringifyValue(error).trim() || undefined;
}
function agentDisplayName(agent, agents) {
  const cleaned = typeof agent === "string" ? agent.trim() : "";
  if (!cleaned)
    return;
  const found = (agents ?? []).find((entry) => entry.id === cleaned);
  const name = typeof found?.name === "string" ? found.name.trim() : "";
  if (name)
    return name;
  return `${cleaned[0].toUpperCase()}${cleaned.slice(1)}`;
}
function hasTurnBoundary(messages) {
  return messages.some((message) => message.type === "user");
}
function latestTurn(messages) {
  let index = -1;
  for (let i = messages.length - 1;i >= 0; i--) {
    if (messages[i].type === "user") {
      index = i;
      break;
    }
  }
  return index === -1 ? messages.slice() : messages.slice(index + 1);
}
function deriveStatus(session, running) {
  if (running)
    return "running";
  return session.outcome === "failed" ? "error" : "idle";
}
function modelLabel(model) {
  if (!model)
    return;
  const provider = typeof model.providerID === "string" ? model.providerID.trim() : "";
  const id = typeof model.id === "string" ? model.id.trim() : "";
  const base = provider && id ? `${provider}/${id}` : id || provider;
  if (!base)
    return;
  const variant = typeof model.variant === "string" ? model.variant.trim() : "";
  return variant ? `${base} · ${variant}` : base;
}
function modelDisplayName(model, models) {
  if (!model)
    return;
  const providerID = typeof model.providerID === "string" ? model.providerID.trim().toLowerCase() : "";
  const modelID = typeof model.id === "string" ? model.id.trim() : "";
  const found = (models ?? []).find((entry) => {
    const entryProvider = typeof entry.providerID === "string" ? entry.providerID.trim().toLowerCase() : "";
    if (entryProvider !== providerID)
      return false;
    const entryModelID = typeof entry.modelID === "string" ? entry.modelID.trim() : "";
    const entryID = typeof entry.id === "string" ? entry.id.trim() : "";
    return entryModelID === modelID || entryID === modelID;
  });
  const name = typeof found?.name === "string" ? found.name.trim() : "";
  return name || modelLabel(model);
}
function mapToolStatus(status) {
  if (status === "streaming" || status === "running" || status === "completed" || status === "error") {
    return status;
  }
  return "completed";
}
var DETAIL_FIELDS = ["command", "filePath", "path", "pattern", "url", "description", "query", "title"];
function toolDetail(input) {
  let value;
  if (typeof input === "string") {
    value = input;
  } else if (input && typeof input === "object") {
    const record = input;
    for (const field of DETAIL_FIELDS) {
      const candidate = record[field];
      if (typeof candidate === "string" && candidate.trim()) {
        value = candidate;
        break;
      }
    }
  }
  if (!value)
    return;
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (!cleaned)
    return;
  return cleaned.length > 80 ? `${cleaned.slice(0, 79)}…` : cleaned;
}
function buildPaneModel(input) {
  const maxItems = Math.max(1, Math.floor(input.maxItems ?? DEFAULT_MAX_ITEMS));
  const maxTextChars = Math.max(1, Math.floor(input.maxTextChars ?? DEFAULT_MAX_TEXT_CHARS));
  let truncated = false;
  const items = [];
  for (const message of latestTurn(input.messages)) {
    if (message.type !== "assistant")
      continue;
    const content = message.content ?? [];
    content.forEach((part, index) => {
      if (!part)
        return;
      if (part.type === "text") {
        const text = typeof part.text === "string" ? part.text : "";
        if (!text)
          return;
        const capped = capText(text, maxTextChars);
        if (capped.cut)
          truncated = true;
        items.push({ kind: "text", id: `${message.id}:${index}`, text: capped.text });
      } else if (part.type === "reasoning") {
        if (!input.verbose)
          return;
        const text = typeof part.text === "string" ? part.text : "";
        if (!text.trim())
          return;
        const capped = capText(text, maxTextChars);
        if (capped.cut)
          truncated = true;
        items.push({ kind: "reasoning", id: `${message.id}:${index}`, text: capped.text });
      } else if (part.type === "tool") {
        const detail = toolDetail(part.state?.input);
        const item = {
          kind: "tool",
          id: `${message.id}:${index}`,
          name: String(part.name ?? "tool"),
          status: mapToolStatus(part.state?.status),
          ...detail ? { detail } : {}
        };
        if (input.verbose) {
          const rawInput = toolInputText(part.state?.input);
          const rawOutput = toolOutputText(part.state?.content, part.state?.metadata);
          const rawError = toolErrorText(part.state?.error);
          if (rawInput) {
            const capped = capText(rawInput, MAX_TOOL_TEXT_CHARS);
            if (capped.cut)
              truncated = true;
            item.input = capped.text;
          }
          if (rawOutput) {
            const capped = capText(rawOutput, MAX_TOOL_TEXT_CHARS);
            if (capped.cut)
              truncated = true;
            item.output = capped.text;
          }
          if (rawError) {
            const capped = capText(rawError, MAX_TOOL_TEXT_CHARS);
            if (capped.cut)
              truncated = true;
            item.error = capped.text;
          }
        }
        items.push(item);
      }
    });
  }
  const limited = items.length > maxItems;
  const finalItems = limited ? items.slice(-maxItems) : items;
  const model = input.modelName?.trim() || modelLabel(input.session.model);
  const agent = input.agentName?.trim() || agentDisplayName(input.session.agent, undefined) || "Agent";
  const title = typeof input.session.title === "string" ? input.session.title.trim() : "";
  return {
    sessionID: input.session.id,
    isMain: input.isMain,
    agent,
    ...model ? { model } : {},
    title: title || input.session.id,
    status: deriveStatus(input.session, input.running),
    items: finalItems,
    truncated: truncated || limited,
    olderContentHidden: input.olderContentHidden ?? false
  };
}

// src/main/aggregator.ts
var MAX_CONCURRENCY = 6;
var CATALOG_TTL_MS = 60000;
var MAX_LIVE_REASONING_CHARS = 16000;
var MAX_LIVE_TOOL_INPUT_CHARS = 8000;
function createAggregator(options) {
  let api = options.api;
  const rootID = options.rootID;
  const throttleMs = options.throttleMs ?? 180;
  const familyDebounceMs = options.familyDebounceMs ?? 150;
  const reconnectMs = options.reconnectMs ?? 1500;
  const pageSize = options.pageSize ?? 200;
  const maxMessagePages = options.maxMessagePages ?? 5;
  let verbose = options.verbose ?? false;
  const schedule = options.schedule ?? ((fn, ms) => setTimeout(fn, ms));
  const cancelSchedule = options.cancelSchedule ?? ((handle) => clearTimeout(handle));
  let disposed = false;
  let started = false;
  let eventsActive = false;
  let controller;
  let conn = "waiting";
  let family = [];
  let running = new Set;
  const messages = new Map;
  const olderHidden = new Map;
  const live = new Map;
  const liveVersion = new Map;
  const paneCache = new Map;
  const dirty = new Set;
  let throttleHandle;
  let familyHandle;
  let reconnectHandle;
  const inflightPane = new Map;
  const againPane = new Set;
  let againFamily = false;
  let inflightFamily;
  let inflightRefreshFamily;
  let familyChain = Promise.resolve();
  let streamEpoch = 0;
  let resyncFailures = 0;
  const latestVersion = new Map;
  const modelCatalog = new Map;
  const agentCatalog = new Map;
  const catalogSyncedAt = new Map;
  let versionSeq = 0;
  function enqueueFamily(fn) {
    const run = familyChain.then(fn, fn);
    familyChain = run.then(() => {
      return;
    }, () => {
      return;
    });
    return run;
  }
  function isFamilySession(sessionID) {
    return family.some((session) => session.id === sessionID);
  }
  function isNotFoundError(error) {
    if (!error || typeof error !== "object")
      return false;
    const record = error;
    if (record.status === 404 || record.statusCode === 404 || record.code === 404)
      return true;
    for (const value of [record._tag, record.name, record.message]) {
      if (typeof value === "string" && /(not[\s_-]?found|missing session|\b404\b)/i.test(value))
        return true;
    }
    return false;
  }
  function bumpLive(sessionID) {
    liveVersion.set(sessionID, (liveVersion.get(sessionID) ?? 0) + 1);
  }
  function pruneCatalogs() {
    const directories = new Set;
    for (const session of family) {
      const directory = session.location?.directory;
      if (typeof directory === "string" && directory)
        directories.add(directory);
    }
    for (const directory of [...modelCatalog.keys()])
      if (!directories.has(directory))
        modelCatalog.delete(directory);
    for (const directory of [...agentCatalog.keys()])
      if (!directories.has(directory))
        agentCatalog.delete(directory);
    for (const directory of [...catalogSyncedAt.keys()])
      if (!directories.has(directory))
        catalogSyncedAt.delete(directory);
  }
  async function syncModels(sessions, signal) {
    const listModels = api.model?.list;
    const listAgents = api.agent?.list;
    if (!listModels && !listAgents)
      return;
    const directories = new Set;
    for (const session of sessions) {
      const directory = session.location?.directory;
      if (typeof directory === "string" && directory)
        directories.add(directory);
    }
    const now = Date.now();
    const stale = [...directories].filter((directory) => {
      const syncedAt = catalogSyncedAt.get(directory);
      if (syncedAt === undefined || now - syncedAt >= CATALOG_TTL_MS)
        return true;
      if (listModels && !modelCatalog.has(directory))
        return true;
      if (listAgents && !agentCatalog.has(directory))
        return true;
      return false;
    });
    await Promise.all(stale.map(async (directory) => {
      const [models, agents] = await Promise.all([
        listModels ? listModels({ location: { directory } }, { signal }).catch(() => {
          return;
        }) : Promise.resolve(undefined),
        listAgents ? listAgents({ location: { directory } }, { signal }).catch(() => {
          return;
        }) : Promise.resolve(undefined)
      ]);
      if (models?.data)
        modelCatalog.set(directory, models.data);
      if (agents?.data)
        agentCatalog.set(directory, agents.data);
      if (models?.data || agents?.data)
        catalogSyncedAt.set(directory, now);
    }));
  }
  function refreshApi() {
    if (!options.resolveApi)
      return true;
    const next = options.resolveApi();
    if (!next)
      return false;
    api = next;
    return true;
  }
  function liveFor(sessionID) {
    let state = live.get(sessionID);
    if (!state) {
      state = { reasoning: new Map, toolInput: new Map };
      live.set(sessionID, state);
    }
    return state;
  }
  function rememberMessages(sessionID, list) {
    messages.set(sessionID, list);
    const state = live.get(sessionID);
    if (!state)
      return;
    let changed = false;
    const byID = new Map(list.map((message) => [message.id, message]));
    for (const messageID of [...state.reasoning.keys()]) {
      const message = byID.get(messageID);
      if (!message) {
        state.reasoning.delete(messageID);
        changed = true;
        continue;
      }
      const liveText = state.reasoning.get(messageID) ?? "";
      const content = Array.isArray(message.content) ? message.content : [];
      const persisted = content.some((part) => part?.type === "reasoning" && part.time?.completed !== undefined && typeof part.text === "string" && part.text.length > 0 && (part.text === liveText || liveText.length === 0));
      if (persisted) {
        state.reasoning.delete(messageID);
        changed = true;
      }
    }
    for (const [messageID, tools] of [...state.toolInput.entries()]) {
      const message = byID.get(messageID);
      if (!message) {
        state.toolInput.delete(messageID);
        changed = true;
        continue;
      }
      const content = Array.isArray(message.content) ? message.content : [];
      for (const [toolID, entry] of [...tools.entries()]) {
        const part = content.find((item) => item?.type === "tool" && item.id === toolID);
        if (!part)
          continue;
        const status = part.state?.status;
        if (status === "streaming") {
          const existing = typeof part.state.input === "string" ? part.state.input : "";
          if (existing && existing.length >= entry.text.length) {
            tools.delete(toolID);
            changed = true;
          }
        } else if (status === "running" || status === "completed" || status === "error") {
          tools.delete(toolID);
          changed = true;
        }
      }
      if (tools.size === 0)
        state.toolInput.delete(messageID);
    }
    if (state.reasoning.size === 0 && state.toolInput.size === 0)
      live.delete(sessionID);
    if (changed)
      bumpLive(sessionID);
  }
  function withLiveOverlay(sessionID, list) {
    const state = live.get(sessionID);
    if (!state || state.reasoning.size === 0 && state.toolInput.size === 0)
      return list;
    let changed = false;
    const next = list.map((message) => {
      if (message.type !== "assistant")
        return message;
      const liveReasoning = state.reasoning.get(message.id);
      const liveTools = state.toolInput.get(message.id);
      if (liveReasoning === undefined && !liveTools)
        return message;
      const content = message.content;
      const parts = Array.isArray(content) ? content.slice() : [];
      let messageChanged = false;
      if (liveReasoning !== undefined) {
        let index = -1;
        for (let i = parts.length - 1;i >= 0; i--) {
          const part = parts[i];
          if (part?.type === "reasoning" && part.time?.completed === undefined) {
            index = i;
            break;
          }
        }
        if (index !== -1) {
          const part = parts[index];
          const existing = typeof part.text === "string" ? part.text : "";
          const text = liveReasoning || existing;
          if (text && text !== existing) {
            parts[index] = { ...part, text };
            messageChanged = true;
          }
        } else if (liveReasoning) {
          parts.push({ type: "reasoning", text: liveReasoning, time: { created: 0 } });
          messageChanged = true;
        }
      }
      if (liveTools) {
        for (const [toolID, entry] of liveTools) {
          let index = -1;
          for (let i = parts.length - 1;i >= 0; i--) {
            const part2 = parts[i];
            if (part2?.type === "tool" && part2.id === toolID) {
              index = i;
              break;
            }
          }
          if (index === -1) {
            if (entry.text) {
              parts.push({
                type: "tool",
                id: toolID,
                name: entry.name || "tool",
                time: { created: 0 },
                state: { status: "streaming", input: entry.text }
              });
              messageChanged = true;
            }
            continue;
          }
          const part = parts[index];
          if (part.state?.status !== "streaming")
            continue;
          const existing = typeof part.state.input === "string" ? part.state.input : "";
          const text = entry.text.length >= existing.length ? entry.text : existing;
          if (!text || text === existing)
            continue;
          parts[index] = { ...part, state: { ...part.state, input: text } };
          messageChanged = true;
        }
      }
      if (!messageChanged)
        return message;
      changed = true;
      return { ...message, content: parts };
    });
    return changed ? next : list;
  }
  function applyLiveEvent(sessionID, event) {
    const data = event.data ?? {};
    const messageID = typeof data.assistantMessageID === "string" ? data.assistantMessageID : undefined;
    if (!messageID)
      return;
    switch (event.type) {
      case "session.reasoning.started":
        liveFor(sessionID).reasoning.set(messageID, "");
        return;
      case "session.reasoning.delta": {
        if (typeof data.delta !== "string")
          return;
        const state = liveFor(sessionID);
        const next = (state.reasoning.get(messageID) ?? "") + data.delta;
        state.reasoning.set(messageID, next.length > MAX_LIVE_REASONING_CHARS ? next.slice(0, MAX_LIVE_REASONING_CHARS) : next);
        return;
      }
      case "session.reasoning.ended": {
        const state = liveFor(sessionID);
        const raw = typeof data.text === "string" ? data.text : state.reasoning.get(messageID) ?? "";
        state.reasoning.set(messageID, raw.length > MAX_LIVE_REASONING_CHARS ? raw.slice(0, MAX_LIVE_REASONING_CHARS) : raw);
        return;
      }
      case "session.tool.input.started": {
        if (typeof data.id !== "string")
          return;
        const state = liveFor(sessionID);
        let tools = state.toolInput.get(messageID);
        if (!tools) {
          tools = new Map;
          state.toolInput.set(messageID, tools);
        }
        tools.set(data.id, { name: typeof data.name === "string" ? data.name : "tool", text: "" });
        return;
      }
      case "session.tool.input.delta": {
        if (typeof data.id !== "string" || typeof data.delta !== "string")
          return;
        const state = liveFor(sessionID);
        let tools = state.toolInput.get(messageID);
        if (!tools) {
          tools = new Map;
          state.toolInput.set(messageID, tools);
        }
        const entry = tools.get(data.id) ?? { name: "tool", text: "" };
        const next = entry.text + data.delta;
        entry.text = next.length > MAX_LIVE_TOOL_INPUT_CHARS ? next.slice(0, MAX_LIVE_TOOL_INPUT_CHARS) : next;
        tools.set(data.id, entry);
        return;
      }
      case "session.tool.input.ended": {
        if (typeof data.id !== "string")
          return;
        const state = liveFor(sessionID);
        let tools = state.toolInput.get(messageID);
        if (!tools) {
          tools = new Map;
          state.toolInput.set(messageID, tools);
        }
        const entry = tools.get(data.id) ?? { name: "tool", text: "" };
        if (typeof data.text === "string") {
          entry.text = data.text.length > MAX_LIVE_TOOL_INPUT_CHARS ? data.text.slice(0, MAX_LIVE_TOOL_INPUT_CHARS) : data.text;
        }
        tools.set(data.id, entry);
      }
    }
  }
  function emitNow() {
    if (disposed)
      return;
    const liveIds = new Set(family.map((session) => session.id));
    for (const id of [...paneCache.keys()])
      if (!liveIds.has(id))
        paneCache.delete(id);
    const panes = family.map((session, index) => {
      const directory = session.location?.directory;
      const models = directory ? modelCatalog.get(directory) : undefined;
      const agents = directory ? agentCatalog.get(directory) : undefined;
      const modelName = modelDisplayName(session.model, models);
      const agentName = agentDisplayName(session.agent, agents);
      const isMain = index === 0;
      const runningFlag = running.has(session.id);
      const older = olderHidden.get(session.id) ?? false;
      const overlay = withLiveOverlay(session.id, messages.get(session.id) ?? []);
      const liveV = liveVersion.get(session.id) ?? 0;
      const previous = paneCache.get(session.id);
      if (previous && previous.messages === overlay && previous.liveVersion === liveV && previous.isMain === isMain && previous.running === runningFlag && previous.title === session.title && previous.agent === session.agent && previous.modelProvider === session.model?.providerID && previous.modelID === session.model?.id && previous.modelVariant === session.model?.variant && previous.outcome === session.outcome && previous.directory === directory && previous.verbose === verbose && previous.modelName === modelName && previous.agentName === agentName && previous.olderHidden === older) {
        return previous.pane;
      }
      const pane = buildPaneModel({
        session,
        isMain,
        running: runningFlag,
        messages: overlay,
        verbose,
        ...modelName ? { modelName } : {},
        ...agentName ? { agentName } : {},
        olderContentHidden: older
      });
      paneCache.set(session.id, {
        pane,
        messages: overlay,
        liveVersion: liveV,
        isMain,
        running: runningFlag,
        title: session.title,
        agent: session.agent,
        modelProvider: session.model?.providerID,
        modelID: session.model?.id,
        modelVariant: session.model?.variant,
        outcome: session.outcome,
        directory,
        verbose,
        modelName,
        agentName,
        olderHidden: older
      });
      return pane;
    });
    options.emit({ connection: conn, panes });
  }
  async function fetchLatestTurn(sessionID, signal) {
    const collected = [];
    let cursor;
    let pages = 0;
    let olderExists = false;
    for (;; ) {
      const input = {
        sessionID,
        limit: 20
      };
      if (pages === 0)
        input.order = "desc";
      if (cursor)
        input.cursor = cursor;
      const page = await api.message.list(input, { signal });
      pages++;
      for (const message of page.data)
        collected.push(message);
      const next = page.cursor?.next;
      if (hasTurnBoundary(collected)) {
        olderExists = false;
        break;
      }
      if (!next) {
        olderExists = false;
        break;
      }
      if (pages >= maxMessagePages) {
        olderExists = true;
        break;
      }
      cursor = next;
    }
    const ordered = collected.slice().reverse();
    return { messages: ordered, olderContentHidden: !hasTurnBoundary(collected) && olderExists };
  }
  async function fetchTurns(ids, signal) {
    const results = new Map;
    if (ids.length === 0)
      return results;
    let cursor = 0;
    const workerCount = Math.min(MAX_CONCURRENCY, ids.length);
    const workers = Array.from({ length: workerCount }, async () => {
      for (;; ) {
        const index = cursor++;
        if (index >= ids.length)
          return;
        const id = ids[index];
        if (signal?.aborted)
          throw new Error("aborted");
        results.set(id, await fetchLatestTurn(id, signal));
      }
    });
    await Promise.all(workers);
    return results;
  }
  function applyActive(active) {
    running = new Set(Object.keys(active ?? {}));
  }
  function resetFamilyState() {
    family = [];
    messages.clear();
    live.clear();
    liveVersion.clear();
    paneCache.clear();
    olderHidden.clear();
    latestVersion.clear();
    running.clear();
    dirty.clear();
    cancelThrottle();
    pruneCatalogs();
  }
  function pruneCaches() {
    const ids = new Set(family.map((session) => session.id));
    for (const id of [...messages.keys()])
      if (!ids.has(id))
        messages.delete(id);
    for (const id of [...live.keys()])
      if (!ids.has(id))
        live.delete(id);
    for (const id of [...liveVersion.keys()])
      if (!ids.has(id))
        liveVersion.delete(id);
    for (const id of [...paneCache.keys()])
      if (!ids.has(id))
        paneCache.delete(id);
    for (const id of [...olderHidden.keys()])
      if (!ids.has(id))
        olderHidden.delete(id);
    for (const id of [...latestVersion.keys()])
      if (!ids.has(id))
        latestVersion.delete(id);
    for (const id of [...running])
      if (!ids.has(id))
        running.delete(id);
    for (const id of [...dirty])
      if (!ids.has(id))
        dirty.delete(id);
    pruneCatalogs();
  }
  async function doResync() {
    const signal = controller?.signal;
    const epoch = streamEpoch;
    try {
      const [nextFamily, active] = await Promise.all([
        discoverFamily(api, rootID, { signal, pageSize }),
        api.session.active({ signal })
      ]);
      if (disposed || epoch !== streamEpoch)
        return;
      family = nextFamily;
      applyActive(active);
      pruneCaches();
      const snapshotVersion = versionSeq;
      const ids = family.map((session) => session.id);
      const [turns] = await Promise.all([fetchTurns(ids, signal), syncModels(family, signal)]);
      if (disposed || epoch !== streamEpoch)
        return;
      for (const id of ids) {
        const turn = turns.get(id);
        if (!turn)
          continue;
        if ((latestVersion.get(id) ?? 0) > snapshotVersion)
          continue;
        rememberMessages(id, turn.messages);
        olderHidden.set(id, turn.olderContentHidden);
      }
      resyncFailures = 0;
      conn = "connected";
      emitNow();
    } catch (error) {
      if (disposed || epoch !== streamEpoch)
        return;
      resyncFailures++;
      if (isNotFoundError(error))
        conn = "unavailable";
      else if (resyncFailures >= 3 || !eventsActive || conn !== "connected")
        conn = "waiting";
      emitNow();
      scheduleReconnect();
    }
  }
  function resync() {
    if (disposed)
      return Promise.resolve();
    if (inflightFamily)
      return inflightFamily;
    let promise;
    promise = enqueueFamily(doResync).finally(() => {
      if (inflightFamily === promise)
        inflightFamily = undefined;
    });
    inflightFamily = promise;
    return promise;
  }
  async function doRefreshPane(sessionID) {
    if (!isFamilySession(sessionID))
      return;
    const signal = controller?.signal;
    const epoch = streamEpoch;
    latestVersion.set(sessionID, ++versionSeq);
    try {
      const [info, turn] = await Promise.all([
        api.session.get({ sessionID }, { signal }),
        fetchLatestTurn(sessionID, signal)
      ]);
      if (disposed || epoch !== streamEpoch)
        return;
      const index = family.findIndex((session) => session.id === sessionID);
      if (index === -1)
        return;
      family[index] = info;
      rememberMessages(sessionID, turn.messages);
      olderHidden.set(sessionID, turn.olderContentHidden);
      const directory = info.location?.directory;
      if (directory && !modelCatalog.has(directory))
        await syncModels([info], signal);
      if (disposed || epoch !== streamEpoch)
        return;
      emitNow();
    } catch (error) {
      if (disposed || epoch !== streamEpoch)
        return;
      if (isNotFoundError(error)) {
        if (sessionID === rootID) {
          resetFamilyState();
          conn = "unavailable";
          emitNow();
          scheduleReconnect();
          return;
        }
        scheduleFamily();
      }
    }
  }
  function refreshPane(sessionID) {
    const existing = inflightPane.get(sessionID);
    if (existing) {
      againPane.add(sessionID);
      return existing;
    }
    let promise;
    promise = doRefreshPane(sessionID).finally(() => {
      if (inflightPane.get(sessionID) === promise)
        inflightPane.delete(sessionID);
      if (againPane.delete(sessionID) && !disposed)
        schedulePane(sessionID);
    });
    inflightPane.set(sessionID, promise);
    return promise;
  }
  function schedulePane(sessionID) {
    if (disposed)
      return;
    dirty.add(sessionID);
    if (throttleHandle !== undefined)
      return;
    throttleHandle = schedule(() => {
      throttleHandle = undefined;
      if (disposed)
        return;
      const ids = [...dirty];
      dirty.clear();
      if (ids.length === 0)
        return;
      Promise.all(ids.map((id) => refreshPane(id)));
    }, throttleMs);
  }
  function cancelThrottle() {
    if (throttleHandle !== undefined) {
      cancelSchedule(throttleHandle);
      throttleHandle = undefined;
    }
    dirty.clear();
  }
  async function doRefreshFamily() {
    const signal = controller?.signal;
    const epoch = streamEpoch;
    try {
      const [nextFamily, active] = await Promise.all([
        discoverFamily(api, rootID, { signal, pageSize }),
        api.session.active({ signal })
      ]);
      if (disposed || epoch !== streamEpoch)
        return;
      const previousIds = new Set(family.map((session) => session.id));
      const nextIds = new Set(nextFamily.map((session) => session.id));
      for (const id of previousIds) {
        if (nextIds.has(id))
          continue;
        messages.delete(id);
        live.delete(id);
        liveVersion.delete(id);
        paneCache.delete(id);
        olderHidden.delete(id);
        latestVersion.delete(id);
        running.delete(id);
        dirty.delete(id);
      }
      const added = nextFamily.filter((session) => !previousIds.has(session.id));
      family = nextFamily;
      applyActive(active);
      for (const id of [...running])
        if (!nextIds.has(id))
          running.delete(id);
      pruneCatalogs();
      const snapshotVersion = versionSeq;
      const [turns] = await Promise.all([
        added.length > 0 ? fetchTurns(added.map((session) => session.id), signal) : Promise.resolve(new Map),
        syncModels(nextFamily, signal)
      ]);
      if (disposed || epoch !== streamEpoch)
        return;
      for (const session of added) {
        const turn = turns.get(session.id);
        if (!turn)
          continue;
        if ((latestVersion.get(session.id) ?? 0) > snapshotVersion)
          continue;
        rememberMessages(session.id, turn.messages);
        olderHidden.set(session.id, turn.olderContentHidden);
      }
      conn = "connected";
      resyncFailures = 0;
      emitNow();
    } catch (error) {
      if (disposed || epoch !== streamEpoch)
        return;
      if (isNotFoundError(error)) {
        resetFamilyState();
        conn = "unavailable";
        emitNow();
        scheduleReconnect();
      }
    }
  }
  function refreshFamily() {
    if (disposed)
      return Promise.resolve();
    if (inflightRefreshFamily) {
      againFamily = true;
      return inflightRefreshFamily;
    }
    let promise;
    promise = enqueueFamily(doRefreshFamily).finally(() => {
      if (inflightRefreshFamily === promise)
        inflightRefreshFamily = undefined;
      if (againFamily) {
        againFamily = false;
        if (!disposed)
          scheduleFamily();
      }
    });
    inflightRefreshFamily = promise;
    return promise;
  }
  function scheduleFamily() {
    if (disposed)
      return;
    if (familyHandle !== undefined)
      cancelSchedule(familyHandle);
    familyHandle = schedule(() => {
      familyHandle = undefined;
      if (disposed)
        return;
      refreshFamily();
    }, familyDebounceMs);
  }
  function scheduleReconnect() {
    if (disposed || reconnectHandle !== undefined)
      return;
    reconnectHandle = schedule(() => {
      reconnectHandle = undefined;
      if (disposed)
        return;
      if (!refreshApi()) {
        conn = "unavailable";
        emitNow();
        scheduleReconnect();
        return;
      }
      runEvents();
      resync().catch(() => {});
    }, reconnectMs);
  }
  function handleEvent(event) {
    if (disposed)
      return;
    const type = event?.type;
    if (typeof type !== "string")
      return;
    const data = event.data ?? {};
    const sessionID = typeof data.sessionID === "string" ? data.sessionID : typeof data.id === "string" ? data.id : undefined;
    if (type === "server.connected") {
      resync();
      return;
    }
    if (isFamilyEvent(type)) {
      scheduleFamily();
      return;
    }
    if (type === "session.execution.started") {
      if (sessionID && isFamilySession(sessionID)) {
        running.add(sessionID);
        schedulePane(sessionID);
      }
      return;
    }
    if (type === "session.execution.succeeded" || type === "session.execution.failed" || type === "session.execution.interrupted") {
      if (sessionID && isFamilySession(sessionID)) {
        running.delete(sessionID);
        schedulePane(sessionID);
      }
      return;
    }
    if (type === "session.status") {
      if (sessionID && isFamilySession(sessionID)) {
        if (data.status?.type === "idle")
          running.delete(sessionID);
        else
          running.add(sessionID);
        schedulePane(sessionID);
      }
      return;
    }
    if (type === "session.idle") {
      if (sessionID && isFamilySession(sessionID)) {
        running.delete(sessionID);
        schedulePane(sessionID);
      }
      return;
    }
    if (isContentEvent(type) || type === "session.synthetic" || type === "session.skill.activated") {
      if (sessionID && isFamilySession(sessionID)) {
        applyLiveEvent(sessionID, event);
        bumpLive(sessionID);
        schedulePane(sessionID);
      }
    }
  }
  async function runEvents() {
    if (disposed || eventsActive)
      return;
    eventsActive = true;
    const local = new AbortController;
    controller = local;
    try {
      for await (const event of api.event.subscribe({ signal: local.signal })) {
        if (disposed || local.signal.aborted)
          break;
        handleEvent(event);
      }
    } catch {} finally {
      eventsActive = false;
      if (controller === local)
        controller = undefined;
      try {
        local.abort();
      } catch {}
    }
    if (disposed)
      return;
    streamEpoch++;
    cancelThrottle();
    family = [];
    messages.clear();
    live.clear();
    liveVersion.clear();
    paneCache.clear();
    olderHidden.clear();
    running.clear();
    dirty.clear();
    latestVersion.clear();
    conn = "waiting";
    emitNow();
    scheduleReconnect();
  }
  async function start() {
    if (disposed || started)
      return;
    started = true;
    runEvents();
    await resync();
  }
  function dispose() {
    if (disposed)
      return;
    disposed = true;
    try {
      controller?.abort();
    } catch {}
    controller = undefined;
    if (throttleHandle !== undefined) {
      cancelSchedule(throttleHandle);
      throttleHandle = undefined;
    }
    if (familyHandle !== undefined) {
      cancelSchedule(familyHandle);
      familyHandle = undefined;
    }
    if (reconnectHandle !== undefined) {
      cancelSchedule(reconnectHandle);
      reconnectHandle = undefined;
    }
    dirty.clear();
    live.clear();
    liveVersion.clear();
    paneCache.clear();
    streamEpoch++;
    inflightPane.clear();
    againPane.clear();
    againFamily = false;
    latestVersion.clear();
    modelCatalog.clear();
    agentCatalog.clear();
    catalogSyncedAt.clear();
    inflightFamily = undefined;
    inflightRefreshFamily = undefined;
  }
  function setVerbose(next) {
    if (disposed || next === verbose)
      return;
    verbose = next;
    emitNow();
  }
  return { start, dispose, setVerbose };
}

// src/shared/settings.ts
var DEFAULT_GRID_SETTINGS = {
  showIdleSubagents: true,
  maxColumns: 4,
  minPaneWidth: 240,
  verbose: false
};
function clampInt(value, min, max, fallback) {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed))
    return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}
function normalizeSettings(raw) {
  const record = raw && typeof raw === "object" ? raw : {};
  return {
    showIdleSubagents: typeof record.showIdleSubagents === "boolean" ? record.showIdleSubagents : DEFAULT_GRID_SETTINGS.showIdleSubagents,
    maxColumns: clampInt(record.maxColumns, 1, 4, DEFAULT_GRID_SETTINGS.maxColumns),
    minPaneWidth: clampInt(record.minPaneWidth, 120, 480, DEFAULT_GRID_SETTINGS.minPaneWidth),
    verbose: typeof record.verbose === "boolean" ? record.verbose : DEFAULT_GRID_SETTINGS.verbose
  };
}
function visiblePanes(panes, settings) {
  if (settings.showIdleSubagents)
    return panes;
  return panes.filter((pane) => pane.isMain || pane.status !== "idle");
}

// src/plugin/host-api.ts
class HostRequestError extends Error {
  status;
  statusCode;
  constructor(status, message) {
    super(message);
    this.name = "HostRequestError";
    this.status = status;
    this.statusCode = status;
  }
}
function abortError() {
  const error = new Error("aborted");
  error.name = "AbortError";
  return error;
}
function encode(value) {
  return encodeURIComponent(value);
}
function query(params) {
  const parts = [];
  for (const key of Object.keys(params)) {
    const value = params[key];
    if (value === undefined || value === null)
      continue;
    parts.push(`${encode(key)}=${encode(String(value))}`);
  }
  return parts.length > 0 ? `?${parts.join("&")}` : "";
}
function locationQuery(input) {
  const directory = input?.location?.directory;
  if (typeof directory !== "string" || directory.length === 0)
    return "";
  return `?location%5Bdirectory%5D=${encode(directory)}`;
}
function unwrapData(payload) {
  if (payload && typeof payload === "object" && !Array.isArray(payload) && payload.data !== undefined) {
    return payload.data;
  }
  return payload;
}
function asPage(payload) {
  if (Array.isArray(payload))
    return { data: payload, cursor: {} };
  if (payload && typeof payload === "object") {
    const data = Array.isArray(payload.data) ? payload.data : [];
    const cursor = payload.cursor && typeof payload.cursor === "object" ? payload.cursor : {};
    return { data, cursor };
  }
  return { data: [], cursor: {} };
}
function asList(payload) {
  if (Array.isArray(payload))
    return { data: payload };
  if (payload && typeof payload === "object" && Array.isArray(payload.data))
    return payload;
  return { data: [] };
}
function createEventSubscription(server, serverKey, signal) {
  const queue = [];
  const connections = [];
  let waiter;
  let closed = false;
  let abortListenerAttached = false;
  function onAbort() {
    close();
  }
  function disconnectAll() {
    while (connections.length > 0) {
      const connection = connections.pop();
      try {
        connection?.Disconnect();
      } catch {}
    }
  }
  function close() {
    if (closed)
      return;
    closed = true;
    if (abortListenerAttached && signal) {
      signal.removeEventListener("abort", onAbort);
      abortListenerAttached = false;
    }
    disconnectAll();
    if (waiter) {
      const pending = waiter;
      waiter = undefined;
      pending.resolve({ value: undefined, done: true });
    }
  }
  function push(item) {
    if (closed)
      return;
    if (waiter) {
      const pending = waiter;
      waiter = undefined;
      if (item.error !== undefined) {
        closed = true;
        disconnectAll();
        pending.reject(item.error);
        return;
      }
      pending.resolve({ value: item.event, done: false });
      return;
    }
    queue.push(item);
  }
  function emit(event) {
    push({ event });
  }
  function connect(source, callback) {
    if (!source || typeof source.Connect !== "function")
      return;
    const connection = source.Connect(callback);
    if (connection && typeof connection.Disconnect === "function")
      connections.push(connection);
  }
  connect(server.OnEvent("session.", { server: serverKey }), (event) => {
    if (!event || typeof event.type !== "string")
      return;
    emit({ type: event.type, data: event.data });
  });
  connect(server.OnEvent("server.", { server: serverKey }), (event) => {
    if (!event || typeof event.type !== "string")
      return;
    emit({ type: event.type, data: event.data });
  });
  connect(server.Connected, (connected) => {
    if (connected)
      emit({ type: "server.connected" });
    else
      close();
  });
  if (signal) {
    if (signal.aborted)
      close();
    else {
      signal.addEventListener("abort", onAbort, { once: true });
      abortListenerAttached = true;
    }
  }
  return {
    [Symbol.asyncIterator]() {
      return {
        next() {
          if (queue.length > 0) {
            const item = queue.shift();
            if (item.error !== undefined) {
              closed = true;
              disconnectAll();
              return Promise.reject(item.error);
            }
            return Promise.resolve({ value: item.event, done: false });
          }
          if (closed)
            return Promise.resolve({ value: undefined, done: true });
          return new Promise((resolve, reject) => {
            waiter = { resolve, reject };
          });
        },
        return() {
          close();
          return Promise.resolve({ value: undefined, done: true });
        }
      };
    }
  };
}
function createHostApi(server, serverKey) {
  const options = serverKey ? { server: serverKey } : undefined;
  async function requestJson(path, signal) {
    if (signal?.aborted)
      throw abortError();
    const response = await server.RequestAsync("GET", path, undefined, options);
    if (signal?.aborted)
      throw abortError();
    if (!response || response.ok !== true) {
      const status = response?.status ?? 0;
      const message = response?.error || response?.text || `HTTP ${status}`;
      throw new HostRequestError(status, message);
    }
    if (response.json !== undefined)
      return response.json;
    if (typeof response.text === "string" && response.text.trim()) {
      try {
        return JSON.parse(response.text);
      } catch {
        throw new HostRequestError(response.status || 0, "Invalid JSON response");
      }
    }
    throw new HostRequestError(response.status || 0, "Empty response");
  }
  return {
    session: {
      async get(input, requestOptions) {
        const payload = await requestJson(`/api/session/${encode(input.sessionID)}`, requestOptions?.signal);
        return unwrapData(payload);
      },
      async list(input, requestOptions) {
        const path = `/api/session${query({
          parentID: input.parentID,
          order: input.order,
          limit: input.limit,
          cursor: input.cursor
        })}`;
        return asPage(await requestJson(path, requestOptions?.signal));
      },
      async active(requestOptions) {
        const payload = await requestJson("/api/session/active", requestOptions?.signal);
        return unwrapData(payload) ?? {};
      }
    },
    message: {
      async list(input, requestOptions) {
        const path = `/api/session/${encode(input.sessionID)}/message${query({
          limit: input.limit,
          order: input.order,
          cursor: input.cursor
        })}`;
        return asPage(await requestJson(path, requestOptions?.signal));
      }
    },
    model: {
      async list(input, requestOptions) {
        return asList(await requestJson(`/api/model${locationQuery(input)}`, requestOptions?.signal));
      }
    },
    agent: {
      async list(input, requestOptions) {
        return asList(await requestJson(`/api/agent${locationQuery(input)}`, requestOptions?.signal));
      }
    },
    event: {
      subscribe(subscribeOptions) {
        return createEventSubscription(server, serverKey, subscribeOptions?.signal);
      }
    }
  };
}

// src/shared/tiling.ts
function tileColumns(count, width, minPaneWidth = 240, maxColumns = 4, gap = 0) {
  if (!Number.isFinite(count) || count <= 1)
    return 1;
  const base = Math.ceil(Math.sqrt(count));
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 0;
  const safeMinWidth = Number.isFinite(minPaneWidth) && minPaneWidth > 0 ? minPaneWidth : 240;
  const safeMaxColumns = Number.isFinite(maxColumns) && maxColumns >= 1 ? Math.floor(maxColumns) : 4;
  const safeGap = Number.isFinite(gap) && gap > 0 ? gap : 0;
  const room = Math.max(1, Math.floor((safeWidth + safeGap) / (safeMinWidth + safeGap)));
  return Math.max(1, Math.min(base, room, safeMaxColumns));
}
function tileRows(count, width, minPaneWidth = 240, maxColumns = 4, gap = 0) {
  if (!Number.isFinite(count) || count <= 0)
    return [];
  if (count === 1)
    return [1];
  const cols = tileColumns(count, width, minPaneWidth, maxColumns, gap);
  const rowCount = Math.ceil(count / cols);
  const base = Math.floor(count / rowCount);
  const remainder = count % rowCount;
  const rows = [];
  for (let i = 0;i < rowCount; i++)
    rows.push(base + (i < remainder ? 1 : 0));
  return rows;
}

// src/view/tool-icons.ts
function toolIconKind(name) {
  const lower = name.toLowerCase();
  if (/(todo|plan)/.test(lower))
    return "todo";
  if (/(bash|shell|sh|exec|command|terminal)/.test(lower))
    return "terminal";
  if (/(read|cat|view|file)/.test(lower))
    return "file";
  if (/(write|edit|patch|replace)/.test(lower))
    return "edit";
  if (/(glob|grep|search|find|list)/.test(lower))
    return "search";
  if (/(web|fetch|browse|http|url)/.test(lower))
    return "web";
  if (/(task|agent|subagent|skill)/.test(lower))
    return "agent";
  return "tool";
}

// src/plugin/view.ts
var TOOL_TITLES = {
  bash: "Shell",
  shell: "Shell",
  read: "Read",
  write: "Write",
  edit: "Edit",
  multiedit: "Edit",
  patch: "Patch",
  glob: "Glob",
  grep: "Grep",
  list: "List",
  webfetch: "WebFetch",
  websearch: "WebSearch",
  task: "Task",
  subagent: "Task",
  todowrite: "Todo",
  question: "Question",
  skill: "Skill",
  execute: "Execute"
};
var NATIVE_TOOL_ICONS = {
  terminal: "terminal",
  file: "file-document",
  edit: "edit",
  search: "magnifying-glass",
  web: "globe",
  agent: "task",
  todo: "checklist",
  tool: "mcp"
};
function toolTitle(name) {
  const lower = name.toLowerCase();
  if (TOOL_TITLES[lower])
    return TOOL_TITLES[lower];
  return name ? `${name[0].toUpperCase()}${name.slice(1)}` : name;
}
function toolIconName(name) {
  return NATIVE_TOOL_ICONS[toolIconKind(name)] ?? "mcp";
}
function statusKey(status) {
  if (status === "running")
    return "view.status.running";
  if (status === "error")
    return "view.status.error";
  return "view.status.idle";
}
function statusColor(status) {
  if (status === "running")
    return "accent";
  if (status === "error")
    return "status-danger";
  return "surface-3";
}
function toolStatusKey(status) {
  if (status === "streaming")
    return "view.tool.streaming";
  if (status === "running")
    return "view.tool.running";
  if (status === "error")
    return "view.tool.error";
  return "view.tool.completed";
}
function isWhitespaceCode(code) {
  return code === 32 || code === 9 || code === 10 || code === 13;
}
function breakLongRuns(text, maxChars) {
  if (!Number.isFinite(maxChars) || maxChars < 8 || text.length <= maxChars)
    return text;
  let run = 0;
  let hasLongRun = false;
  for (let i = 0;i < text.length; i++) {
    if (isWhitespaceCode(text.charCodeAt(i))) {
      run = 0;
      continue;
    }
    run++;
    if (run > maxChars) {
      hasLongRun = true;
      break;
    }
  }
  if (!hasLongRun)
    return text;
  const parts = [];
  let index = 0;
  const length = text.length;
  while (index < length) {
    if (isWhitespaceCode(text.charCodeAt(index))) {
      let end2 = index + 1;
      while (end2 < length && isWhitespaceCode(text.charCodeAt(end2)))
        end2++;
      parts.push(text.slice(index, end2));
      index = end2;
      continue;
    }
    let end = index + 1;
    while (end < length && !isWhitespaceCode(text.charCodeAt(end)))
      end++;
    const runLength = end - index;
    if (runLength > maxChars) {
      let pos = index;
      while (pos < end) {
        if (pos > index)
          parts.push("​");
        const next = Math.min(end, pos + maxChars);
        parts.push(text.slice(pos, next));
        pos = next;
      }
    } else {
      parts.push(text.slice(index, end));
    }
    index = end;
  }
  return parts.join("");
}
function renderToolBlock(ui, id, label, text, error, maxChars) {
  const displayText = breakLongRuns(text, maxChars);
  return ui.col({ key: `${id}-${label}`, w: "full", minW: 0, shrink: true, gap: 3 }, [
    ui.text(label, {
      size: 10,
      weight: "medium",
      color: error ? "status-danger" : "text-weak"
    }),
    ui.box({
      key: `${id}-${label}-body`,
      w: "full",
      minW: 0,
      shrink: true,
      pad: 6,
      radius: 4,
      fill: "bg-weak",
      border: "border-weak",
      clip: true
    }, [
      ui.text(displayText, {
        w: "full",
        minW: 0,
        shrink: true,
        size: 11,
        mono: true,
        color: error ? "status-danger" : "text-base",
        selectable: true,
        wrap: true
      })
    ])
  ]);
}
function renderToolRow(ui, item, settings, t, maxChars) {
  const pending = item.status === "running" || item.status === "streaming";
  const failed = item.status === "error";
  const stateLabel = failed ? t("view.tool.error") : t(toolStatusKey(item.status));
  const mainChildren = [
    ui.icon(toolIconName(item.name), {
      key: `${item.id}-icon`,
      size: 14,
      role: "none",
      color: failed ? "status-danger" : pending ? "accent" : "icon-weak"
    }),
    ui.text(toolTitle(item.name), {
      key: `${item.id}-title`,
      size: 12,
      weight: "medium",
      color: failed ? "status-danger" : "text-base",
      noWrap: true,
      truncate: true,
      shrink: true,
      minW: 0
    })
  ];
  if (item.detail) {
    mainChildren.push(ui.text(item.detail, {
      key: `${item.id}-detail`,
      size: 11,
      mono: true,
      color: "text-weak",
      truncate: true,
      grow: 1,
      shrink: true,
      minW: 0
    }));
  } else {
    mainChildren.push(ui.spacer({ key: `${item.id}-spacer` }));
  }
  if (pending || failed) {
    mainChildren.push(ui.text(stateLabel, {
      key: `${item.id}-state`,
      size: 11,
      color: failed ? "status-danger" : "text-weak",
      noWrap: true,
      shrink: false
    }));
  }
  const children = [
    ui.row({
      key: `${item.id}-row`,
      w: "full",
      minW: 0,
      shrink: true,
      gap: 6,
      align: "center"
    }, mainChildren)
  ];
  if (settings.verbose) {
    if (item.input)
      children.push(renderToolBlock(ui, item.id, t("view.tool.input"), item.input, false, maxChars));
    if (item.output)
      children.push(renderToolBlock(ui, item.id, t("view.tool.output"), item.output, false, maxChars));
    if (item.error)
      children.push(renderToolBlock(ui, item.id, t("view.tool.errorLabel"), item.error, true, maxChars));
  }
  return ui.col({
    key: item.id,
    w: "full",
    minW: 0,
    shrink: true,
    gap: 6,
    pad: 8,
    radius: 6,
    fill: "surface-2",
    border: "border-weak",
    clip: true
  }, children);
}
function renderPane(ui, pane, settings, t, fillRow, maxTextChars) {
  const statusLabel = t(statusKey(pane.status));
  const header = [
    ui.box({
      key: `${pane.sessionID}-status`,
      w: 8,
      h: 8,
      radius: 4,
      role: "status",
      fill: statusColor(pane.status),
      label: statusLabel,
      help: statusLabel
    }),
    ui.col({ key: `${pane.sessionID}-heading`, grow: 1, minW: 0, gap: 1 }, [
      ui.text(pane.title, {
        key: `${pane.sessionID}-title`,
        role: "heading",
        size: 13,
        weight: "semibold",
        color: "text-strong",
        truncate: true,
        noWrap: true,
        minW: 0,
        shrink: true
      }),
      ...pane.model ? [
        ui.text(pane.model, {
          key: `${pane.sessionID}-model`,
          size: 11,
          color: "text-weak",
          truncate: true,
          noWrap: true,
          minW: 0,
          shrink: true
        })
      ] : []
    ]),
    ui.row({ key: `${pane.sessionID}-aside`, shrink: true, gap: 6, align: "center" }, [
      ui.badge({
        key: `${pane.sessionID}-badge`,
        text: pane.isMain ? t("view.main") : t("view.sub")
      }),
      ui.text(pane.agent, {
        key: `${pane.sessionID}-agent`,
        size: 11,
        color: "text-weak",
        truncate: true,
        noWrap: true,
        maxW: 140
      })
    ])
  ];
  const bodyChildren = [];
  if (pane.olderContentHidden) {
    bodyChildren.push(ui.text(t("view.olderHidden"), {
      key: `${pane.sessionID}-older-hidden`,
      size: 11,
      color: "text-weak",
      textAlign: "center"
    }));
  }
  pane.items.forEach((item, index) => {
    const streaming = pane.status === "running" && index === pane.items.length - 1;
    if (item.kind === "text") {
      bodyChildren.push(ui.markdown({
        key: item.id,
        w: "full",
        minW: 0,
        shrink: true,
        source: item.text,
        size: 13,
        lineHeight: 20,
        selectable: true,
        streaming
      }));
      return;
    }
    if (item.kind === "reasoning") {
      if (!settings.verbose)
        return;
      bodyChildren.push(ui.col({
        key: item.id,
        w: "full",
        minW: 0,
        shrink: true,
        gap: 3,
        color: "text-weak"
      }, [
        ui.text(t("view.reasoning"), {
          key: `${item.id}-label`,
          size: 11,
          weight: "medium",
          color: "text-weaker"
        }),
        ui.text(breakLongRuns(item.text, maxTextChars), {
          key: `${item.id}-thinking`,
          w: "full",
          minW: 0,
          shrink: true,
          size: 12,
          lineHeight: 18,
          color: "text-weak",
          selectable: true,
          wrap: true
        })
      ]));
      return;
    }
    bodyChildren.push(renderToolRow(ui, item, settings, t, maxTextChars));
  });
  if (pane.status === "running" && pane.items.length === 0) {
    bodyChildren.push(ui.text(t("view.runningHint"), {
      key: `${pane.sessionID}-running`,
      size: 12,
      color: "text-weak"
    }));
  }
  if (pane.truncated) {
    bodyChildren.push(ui.text(t("view.truncated"), {
      key: `${pane.sessionID}-truncated`,
      size: 11,
      color: "text-weak",
      textAlign: "center"
    }));
  }
  const paneProps = {
    key: pane.sessionID,
    grow: 1,
    minW: 0,
    minH: 0,
    h: "full",
    shrink: true,
    fill: "surface-1",
    border: "border-weak",
    radius: 6,
    clip: 6,
    label: `${pane.title} — ${statusLabel}`
  };
  if (fillRow)
    paneProps.w = "full";
  return ui.col(paneProps, [
    ui.row({
      key: `${pane.sessionID}-header`,
      w: "full",
      minW: 0,
      shrink: true,
      px: 10,
      py: 8,
      gap: 8,
      align: "center"
    }, header),
    ui.divider({ key: `${pane.sessionID}-divider` }),
    ui.col({
      key: `${pane.sessionID}-body`,
      w: "full",
      grow: 1,
      minW: 0,
      minH: 0,
      shrink: true,
      gap: 10,
      pad: 10,
      scrollY: true,
      stickBottom: true,
      clip: true
    }, bodyChildren)
  ]);
}
function renderGrid(ui, options) {
  const { t, settings } = options;
  const snapshot = options.snapshot;
  const connection = snapshot ? snapshot.connection : "waiting";
  const loading = options.loading === true || !snapshot;
  const panes = snapshot ? snapshot.panes : [];
  const base = options.includeMain ? panes : panes.filter((pane) => !pane.isMain);
  const shown = visiblePanes(base, settings);
  const width = Number.isFinite(options.width) && options.width > 0 ? options.width : 600;
  const innerWidth = Math.max(0, width - 16);
  const rows = tileRows(shown.length, innerWidth, settings.minPaneWidth, settings.maxColumns, 8);
  const emptyLabel = options.emptyText ?? (loading ? t("view.loading") : connection === "connected" ? t("view.empty") : connection === "unavailable" ? t("view.unavailable") : t("view.waiting"));
  const children = [];
  const hasConnectionBanner = !loading && (connection === "waiting" || connection === "unavailable");
  if (hasConnectionBanner && shown.length > 0) {
    children.push(ui.box({
      key: "connection-banner",
      role: connection === "unavailable" ? "alert" : "status",
      w: "full",
      px: 10,
      py: 6,
      radius: 6,
      fill: connection === "unavailable" ? "status-danger-bg" : "status-warning-bg",
      border: "border-weak"
    }, [
      ui.text(connection === "unavailable" ? t("view.unavailable") : t("view.waiting"), {
        size: 12,
        color: "text-weak"
      })
    ]));
  }
  if (shown.length === 0) {
    children.push(ui.col({ key: "empty", role: "status", w: "full", grow: 1, center: true, gap: 6 }, [
      ui.text(emptyLabel, { size: 13, color: "text-weak" })
    ]));
  } else {
    const rowNodes = [];
    let offset = 0;
    for (let rowIndex = 0;rowIndex < rows.length; rowIndex++) {
      const size = rows[rowIndex] ?? 0;
      const rowPanes = shown.slice(offset, offset + size);
      offset += size;
      const paneCount = Math.max(1, rowPanes.length);
      const paneWidth = Math.max(1, (innerWidth - 8 * (paneCount - 1)) / paneCount);
      const maxTextChars = Math.max(16, Math.floor((paneWidth - 48) / 6.6));
      rowNodes.push(ui.row({
        key: `row-${rowIndex}`,
        w: "full",
        grow: 1,
        gap: 8,
        minW: 0,
        minH: 0,
        shrink: true,
        align: "stretch"
      }, rowPanes.map((pane) => renderPane(ui, pane, settings, t, rowPanes.length === 1, maxTextChars))));
    }
    children.push(ui.col({
      key: "grid",
      w: "full",
      grow: 1,
      gap: 8,
      minW: 0,
      minH: 0,
      shrink: true,
      clip: true
    }, rowNodes));
  }
  return ui.col({
    key: "subagent-grid-root",
    w: "full",
    h: "full",
    minW: 0,
    minH: 0,
    shrink: true,
    clip: true,
    fill: "bg-base",
    color: "text-base",
    pad: 8,
    gap: 8
  }, children);
}
function renderSettings(ui, view, settings, update, t) {
  const maxColumnOptions = ["1", "2", "3", "4"].map((value) => ({ value, label: value }));
  const baseMinPaneWidths = [160, 200, 240, 320, 400];
  const minPaneWidths = baseMinPaneWidths.includes(settings.minPaneWidth) ? baseMinPaneWidths : [...baseMinPaneWidths, settings.minPaneWidth].sort((a, b) => a - b);
  const minPaneOptions = minPaneWidths.map((value) => ({ value: String(value), label: `${value} px` }));
  return ui.col({ key: "subagent-grid-settings", w: "full", gap: 16 }, [
    ui.settingsList({ key: "settings-content", title: t("settings.section.content") }, [
      ui.settingsRow({
        id: "osg-show-idle",
        title: t("settings.showIdle.title"),
        description: t("settings.showIdle.description")
      }, ui.switch({
        key: "osg-show-idle-switch",
        label: t("settings.showIdle.title"),
        checked: settings.showIdleSubagents,
        onChange: view.Handler((event) => {
          update({ showIdleSubagents: event?.checked === true });
        })
      })),
      ui.settingsRow({
        id: "osg-verbose",
        title: t("settings.verbose.title"),
        description: t("settings.verbose.description")
      }, ui.switch({
        key: "osg-verbose-switch",
        label: t("settings.verbose.title"),
        checked: settings.verbose,
        onChange: view.Handler((event) => {
          update({ verbose: event?.checked === true });
        })
      }))
    ]),
    ui.settingsList({ key: "settings-layout", title: t("settings.section.layout") }, [
      ui.settingsRow({
        id: "osg-max-columns",
        title: t("settings.maxColumns.title"),
        description: t("settings.maxColumns.description")
      }, ui.select({
        key: "osg-max-columns-select",
        label: t("settings.maxColumns.title"),
        options: maxColumnOptions,
        value: String(settings.maxColumns),
        onChange: view.Handler((event) => {
          const value = Number(event?.value);
          if (Number.isFinite(value))
            update({ maxColumns: value });
        })
      })),
      ui.settingsRow({
        id: "osg-min-pane-width",
        title: t("settings.minPaneWidth.title"),
        description: t("settings.minPaneWidth.description")
      }, ui.select({
        key: "osg-min-pane-width-select",
        label: t("settings.minPaneWidth.title"),
        options: minPaneOptions,
        value: String(settings.minPaneWidth),
        onChange: view.Handler((event) => {
          const value = Number(event?.value);
          if (Number.isFinite(value))
            update({ minPaneWidth: value });
        })
      }))
    ])
  ]);
}

// src/plugin/setup.ts
function setupGridPlugin(ctx, ui) {
  const I18n = ctx.GetService("I18n");
  const Server = ctx.GetService("Server");
  const Sessions = ctx.GetService("Sessions");
  const Servers = ctx.GetService("Servers");
  const Store = ctx.GetService("Store");
  const Layout = ctx.GetService("Layout");
  const Toast = ctx.GetService("Toast");
  const Windows = ctx.GetService("Windows");
  const redraw = ctx.CreateSignal();
  const settingsStore = Store.Value("settings", DEFAULT_GRID_SETTINGS);
  const t = (key) => I18n.T(key);
  const translate = (key) => I18n.T(key);
  function currentSettings() {
    return normalizeSettings(settingsStore.Get());
  }
  function localeId() {
    try {
      const locale = I18n.Locale();
      return locale && typeof locale.id === "string" ? locale.id : "";
    } catch {
      return "";
    }
  }
  const controllers = new Map;
  const requestedControllers = new Map;
  const controllersBySession = new Map;
  let windowController;
  let routedPanelController;
  let routedPanelConsumer = "";
  let routedFailedKey = "";
  let routedRetryHandle;
  let disposed = false;
  let lastWindowTitle = "";
  function serverKeyFor(session) {
    if (typeof session.serverId === "string" && session.serverId)
      return session.serverId;
    try {
      const current = Servers && typeof Servers.Current === "function" ? Servers.Current() : null;
      if (typeof current === "string" && current)
        return current;
    } catch {}
    return "local";
  }
  function windowTitleFor(controller) {
    const main = controller.snapshot.panes.find((pane) => pane.isMain) ?? controller.snapshot.panes[0];
    if (main && main.title)
      return `${main.title} — ${t("panel.title")}`;
    return t("panel.title");
  }
  function syncWindowTitle() {
    if (!windowController)
      return;
    const title = windowTitleFor(windowController);
    if (title === lastWindowTitle)
      return;
    try {
      if (Windows.IsOpen("grid")) {
        Windows.SetTitle("grid", title);
        lastWindowTitle = title;
      }
    } catch {}
  }
  function retainConsumer(controller, consumer) {
    if (disposed)
      return;
    controller.consumers.add(consumer);
  }
  function releaseConsumer(controller, consumer) {
    if (!controller || !controller.consumers.has(consumer))
      return;
    controller.consumers.delete(consumer);
    if (controller.consumers.size > 0)
      return;
    const rootKey = `${controller.serverKey}
${controller.rootID}`;
    if (controllers.get(rootKey) === controller)
      controllers.delete(rootKey);
    for (const key of controller.sessionKeys) {
      if (controllersBySession.get(key) === controller)
        controllersBySession.delete(key);
    }
    for (const key of controller.requestKeys) {
      requestedControllers.delete(key);
    }
    try {
      controller.dispose();
    } catch {}
  }
  function createController(serverKey, rootID, api) {
    const controller = {
      serverKey,
      rootID,
      snapshot: { connection: "waiting", panes: [] },
      ready: false,
      aggregator: undefined,
      consumers: new Set,
      sessionKeys: new Set,
      requestKeys: new Set,
      dispose() {}
    };
    const aggregator = createAggregator({
      api,
      rootID,
      verbose: currentSettings().verbose,
      resolveApi: () => createHostApi(Server, serverKey),
      emit(snapshot) {
        controller.snapshot = snapshot;
        controller.ready = true;
        redraw.Fire();
        syncWindowTitle();
      }
    });
    controller.aggregator = aggregator;
    controller.dispose = () => aggregator.dispose();
    aggregator.start().catch((error) => {
      console.error("[opencode-subagent-grid] aggregator failed", error);
    });
    return controller;
  }
  function ensureController(serverKey, sessionId) {
    const requestKey = `${serverKey}
${sessionId}`;
    const existing = requestedControllers.get(requestKey);
    if (existing)
      return existing;
    const promise = (async () => {
      if (disposed)
        throw new Error("plugin disposed");
      const api = createHostApi(Server, serverKey);
      const rootID = await resolveRootID(api, sessionId);
      if (disposed)
        throw new Error("plugin disposed");
      const rootKey = `${serverKey}
${rootID}`;
      let controller = controllers.get(rootKey);
      if (!controller) {
        controller = createController(serverKey, rootID, api);
        controllers.set(rootKey, controller);
      }
      controllersBySession.set(requestKey, controller);
      controllersBySession.set(rootKey, controller);
      controller.sessionKeys.add(requestKey);
      controller.sessionKeys.add(rootKey);
      controller.requestKeys.add(requestKey);
      return controller;
    })();
    requestedControllers.set(requestKey, promise);
    if (requestedControllers.size > 128) {
      const oldest = requestedControllers.keys().next();
      if (!oldest.done && oldest.value !== requestKey)
        requestedControllers.delete(oldest.value);
    }
    promise.catch((error) => {
      requestedControllers.delete(requestKey);
      if (!disposed)
        console.warn("[opencode-subagent-grid] resolve family failed", error);
    });
    return promise;
  }
  function sessionRequestKey(sessionId) {
    const session = Sessions.Get(sessionId);
    if (session)
      return `${serverKeyFor(session)}
${sessionId}`;
    const routed = Sessions.Routed();
    if (routed && routed.id === sessionId)
      return `${serverKeyFor(routed)}
${sessionId}`;
    return "";
  }
  function applySettings() {
    const verbose = currentSettings().verbose;
    for (const controller of controllers.values()) {
      try {
        controller.aggregator.setVerbose(verbose);
      } catch {}
    }
  }
  if (settingsStore.Changed) {
    settingsStore.Changed.Connect(() => {
      applySettings();
      redraw.Fire();
    });
  }
  let routedRequestKey = "";
  function cancelRoutedRetry() {
    if (routedRetryHandle == null)
      return;
    try {
      if (typeof task !== "undefined" && typeof task.cancel === "function")
        task.cancel(routedRetryHandle);
    } catch {}
    routedRetryHandle = null;
  }
  function scheduleRoutedRetry() {
    if (disposed || routedRetryHandle != null)
      return;
    if (typeof task === "undefined" || typeof task.delay !== "function")
      return;
    routedRetryHandle = task.delay(2, () => {
      routedRetryHandle = null;
      if (disposed)
        return;
      if (routedFailedKey && routedRequestKey)
        syncRouted(true);
    });
  }
  function releaseRoutedPanel() {
    if (routedPanelController) {
      releaseConsumer(routedPanelController, routedPanelConsumer);
    }
    routedPanelController = undefined;
    routedPanelConsumer = "";
  }
  function syncRouted(retry = false) {
    const session = Sessions.Routed();
    if (!session) {
      cancelRoutedRetry();
      releaseRoutedPanel();
      routedRequestKey = "";
      routedFailedKey = "";
      redraw.Fire();
      return;
    }
    const serverKey = serverKeyFor(session);
    const requestKey = `${serverKey}
${session.id}`;
    if (requestKey === routedRequestKey && !retry) {
      redraw.Fire();
      return;
    }
    if (requestKey !== routedRequestKey) {
      cancelRoutedRetry();
      releaseRoutedPanel();
      routedRequestKey = requestKey;
      routedFailedKey = "";
    } else {
      cancelRoutedRetry();
      routedFailedKey = "";
    }
    redraw.Fire();
    ensureController(serverKey, session.id).then((controller) => {
      if (disposed) {
        try {
          controller.dispose();
        } catch {}
        return;
      }
      const consumer = `panel:${requestKey}`;
      retainConsumer(controller, consumer);
      if (routedRequestKey !== requestKey) {
        releaseConsumer(controller, consumer);
        return;
      }
      if (routedPanelController && (routedPanelController !== controller || routedPanelConsumer !== consumer)) {
        const oldController = routedPanelController;
        const oldConsumer = routedPanelConsumer;
        routedPanelController = undefined;
        routedPanelConsumer = "";
        releaseConsumer(oldController, oldConsumer);
      }
      routedPanelController = controller;
      routedPanelConsumer = consumer;
      routedFailedKey = "";
      redraw.Fire();
    }).catch(() => {
      if (!disposed && routedRequestKey === requestKey) {
        routedFailedKey = requestKey;
        redraw.Fire();
        scheduleRoutedRetry();
      }
    });
  }
  if (Sessions.RoutedChanged) {
    Sessions.RoutedChanged.Connect(() => syncRouted());
  }
  if (Servers && Servers.Changed) {
    Servers.Changed.Connect(() => {
      if (routedFailedKey)
        syncRouted(true);
      else
        redraw.Fire();
    });
  }
  if (Server.Connected) {
    Server.Connected.Connect((connected) => {
      if (connected && routedFailedKey)
        syncRouted(true);
    });
  }
  syncRouted();
  ctx.Disposing.Connect(() => {
    disposed = true;
    cancelRoutedRetry();
    releaseRoutedPanel();
    if (windowController)
      releaseConsumer(windowController, "window");
    for (const controller of controllers.values()) {
      try {
        controller.dispose();
      } catch {}
    }
    controllers.clear();
    requestedControllers.clear();
    controllersBySession.clear();
    windowController = undefined;
    lastWindowTitle = "";
  });
  function updateSettings(patch) {
    const next = normalizeSettings({ ...currentSettings(), ...patch });
    settingsStore.Set(next);
  }
  const settingsEntries = [
    {
      id: "osg-show-idle",
      title: t("settings.showIdle.title"),
      description: t("settings.showIdle.description"),
      keywords: "subagent grid idle show hide"
    },
    {
      id: "osg-verbose",
      title: t("settings.verbose.title"),
      description: t("settings.verbose.description"),
      keywords: "subagent grid verbose details thinking tool input output"
    },
    {
      id: "osg-max-columns",
      title: t("settings.maxColumns.title"),
      description: t("settings.maxColumns.description"),
      keywords: "subagent grid columns layout tile"
    },
    {
      id: "osg-min-pane-width",
      title: t("settings.minPaneWidth.title"),
      description: t("settings.minPaneWidth.description"),
      keywords: "subagent grid pane width layout tile"
    }
  ];
  ctx.AddPanel({
    id: "grid",
    title: t("panel.title"),
    icon: "grid",
    order: 30,
    width: 560,
    launcher: false,
    render: (view, props) => {
      const version = [
        redraw.Version(),
        props.sessionId,
        props.width,
        settingsStore.Version(),
        localeId()
      ].join(":");
      return view.Memo("subagent-grid-panel", version, () => {
        const requestKey = sessionRequestKey(props.sessionId);
        const controller = requestKey ? controllersBySession.get(requestKey) : undefined;
        const failed = !controller && routedFailedKey !== "" && routedFailedKey === requestKey;
        const settings = currentSettings();
        const snapshot = controller ? controller.ready ? controller.snapshot : undefined : failed ? { connection: "unavailable", panes: [] } : undefined;
        const loading = controller ? !controller.ready : !failed;
        return renderGrid(ui, {
          snapshot,
          settings,
          includeMain: false,
          width: props.width,
          loading,
          t: translate
        });
      });
    },
    onClose: (props) => {
      const requestKey = sessionRequestKey(props.sessionId);
      if (!requestKey || requestKey === routedRequestKey)
        return;
      const controller = controllersBySession.get(requestKey);
      if (controller)
        releaseConsumer(controller, `panel:${requestKey}`);
    }
  });
  ctx.AddWindow({
    id: "grid",
    title: t("panel.title"),
    width: 1280,
    height: 800,
    minWidth: 640,
    minHeight: 480,
    onClose: () => {
      if (windowController)
        releaseConsumer(windowController, "window");
      windowController = undefined;
      lastWindowTitle = "";
    },
    render: (view, props) => {
      const version = [
        redraw.Version(),
        windowController ? windowController.rootID : "",
        props.width,
        props.height,
        settingsStore.Version(),
        localeId()
      ].join(":");
      return view.Memo("subagent-grid-window", version, () => {
        const controller = windowController;
        const settings = currentSettings();
        if (!controller) {
          return renderGrid(ui, {
            snapshot: { connection: "connected", panes: [] },
            settings,
            includeMain: true,
            width: props.width,
            emptyText: t("view.noSession"),
            t: translate
          });
        }
        return renderGrid(ui, {
          snapshot: controller.snapshot,
          settings,
          includeMain: true,
          width: props.width,
          loading: !controller.ready,
          t: translate
        });
      });
    }
  });
  ctx.AddMenuItem({
    menu: "session.panel",
    id: "grid",
    title: t("menu.open"),
    icon: "grid",
    keybind: `${ctx.id}.toggle-grid`,
    order: 30,
    when: (sessionId) => Sessions.Get(sessionId) != null,
    opened: (sessionId) => Layout.PanelState("grid", sessionId) !== "closed",
    run: (sessionId) => {
      if (sessionId) {
        const session = Sessions.Get(sessionId);
        if (session) {
          const serverKey = serverKeyFor(session);
          const requestKey = `${serverKey}
${sessionId}`;
          ensureController(serverKey, sessionId).then((controller) => {
            if (disposed) {
              try {
                controller.dispose();
              } catch {}
              return;
            }
            retainConsumer(controller, `panel:${requestKey}`);
            redraw.Fire();
          }).catch(() => {});
        }
      }
      Layout.OpenPanel("grid", {
        ...sessionId ? { sessionId } : {},
        background: true
      });
    }
  });
  ctx.AddSettingsPage({
    id: "subagent-grid",
    title: t("settings.title"),
    description: t("settings.description"),
    icon: "grid",
    entries: settingsEntries,
    render: (view) => {
      const version = [settingsStore.Version(), redraw.Version(), localeId()].join(":");
      return view.Memo("subagent-grid-settings", version, () => {
        return renderSettings(ui, view, currentSettings(), updateSettings, translate);
      });
    }
  });
  ctx.AddCommand({
    id: "toggle-grid",
    title: t("command.toggleGrid"),
    section: "session",
    bind: "mod+shift+g",
    requiresSession: true,
    run: () => {
      Layout.TogglePanel("grid");
    }
  });
  ctx.AddCommand({
    id: "open-grid-window",
    title: t("command.openWindow"),
    section: "session",
    requiresSession: true,
    run: async () => {
      const session = Sessions.Routed();
      if (!session)
        return;
      const serverKey = serverKeyFor(session);
      try {
        const controller = await ensureController(serverKey, session.id);
        if (disposed) {
          try {
            controller.dispose();
          } catch {}
          return;
        }
        retainConsumer(controller, "window");
        if (windowController && windowController !== controller) {
          releaseConsumer(windowController, "window");
        }
        const title = windowTitleFor(controller);
        windowController = controller;
        lastWindowTitle = title;
        redraw.Fire();
        Windows.Open("grid", { title });
      } catch (error) {
        if (disposed)
          return;
        const message = error instanceof Error ? error.message : String(error);
        console.error("[opencode-subagent-grid] open window failed", error);
        try {
          Toast.Error(t("window.error"), message);
        } catch {}
      }
    }
  });
}

// src/plugin/init.ts
var hostPlugin = require("@opencode/plugin");
var ui = require("@opencode/ui");
module.exports = hostPlugin.defineWindow((ctx) => setupGridPlugin(ctx, ui));
