// SPDX-License-Identifier: Apache-2.0
/** SSE 流式响应读取：用于简历生成等长任务，逐事件回调。 */

import { t } from "../i18n";
import { ApiError, extractError } from "./client";
import { datasetScopeHeaders } from "./datasetScope";

export interface SSEParserState {
  buffer: string;
  dataLines: string[];
}

export interface SSEParseResult {
  state: SSEParserState;
  events: string[];
}

export function createSSEParserState(): SSEParserState {
  return { buffer: "", dataLines: [] };
}

/**
 * Incrementally parse SSE text without depending on chunk boundaries.
 * Keeping this function pure makes CRLF, EOF and fragmented input behavior testable.
 */
export function parseSSEChunk(
  previous: SSEParserState,
  chunk: string,
  endOfStream = false,
): SSEParseResult {
  const source = previous.buffer + chunk;
  const dataLines = [...previous.dataLines];
  const events: string[] = [];
  let lineStart = 0;
  let cursor = 0;

  const processLine = (line: string) => {
    if (line === "") {
      if (dataLines.length > 0) events.push(dataLines.join("\n"));
      dataLines.length = 0;
      return;
    }
    if (line.startsWith(":")) return;
    const colonIndex = line.indexOf(":");
    const field = colonIndex === -1 ? line : line.slice(0, colonIndex);
    if (field !== "data") return;
    let value = colonIndex === -1 ? "" : line.slice(colonIndex + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    dataLines.push(value);
  };

  while (cursor < source.length) {
    const character = source[cursor];
    if (character === "\n") {
      processLine(source.slice(lineStart, cursor));
      cursor += 1;
      lineStart = cursor;
      continue;
    }
    if (character === "\r") {
      if (cursor + 1 >= source.length && !endOfStream) break;
      processLine(source.slice(lineStart, cursor));
      cursor += source[cursor + 1] === "\n" ? 2 : 1;
      lineStart = cursor;
      continue;
    }
    cursor += 1;
  }

  let buffer = source.slice(lineStart);
  if (endOfStream) {
    if (buffer) processLine(buffer);
    buffer = "";
    if (dataLines.length > 0) {
      events.push(dataLines.join("\n"));
      dataLines.length = 0;
    }
  }

  return { state: { buffer, dataLines }, events };
}

export interface SSEFrameParserState {
  buffer: string;
  dataLines: string[];
  currentId?: string;
}

export interface SSEFrame {
  data: string;
  id?: string;
}

export function createSSEFrameParserState(): SSEFrameParserState {
  return { buffer: "", dataLines: [] };
}

export function parseSSEFrames(
  previous: SSEFrameParserState,
  chunk: string,
  endOfStream = false,
): { state: SSEFrameParserState; frames: SSEFrame[] } {
  const source = previous.buffer + chunk;
  const dataLines = [...previous.dataLines];
  let currentId = previous.currentId;
  const frames: SSEFrame[] = [];
  let lineStart = 0;
  let cursor = 0;

  const flushFrame = () => {
    if (dataLines.length > 0) {
      frames.push({ data: dataLines.join("\n"), id: currentId });
    }
    dataLines.length = 0;
    currentId = undefined;
  };

  const processLine = (line: string) => {
    if (line === "") {
      flushFrame();
      return;
    }
    if (line.startsWith(":")) return;
    const colonIndex = line.indexOf(":");
    const field = colonIndex === -1 ? line : line.slice(0, colonIndex);
    let value = colonIndex === -1 ? "" : line.slice(colonIndex + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "id") {
      currentId = value;
      return;
    }
    if (field === "data") dataLines.push(value);
  };

  while (cursor < source.length) {
    const character = source[cursor];
    if (character === "\n") {
      processLine(source.slice(lineStart, cursor));
      cursor += 1;
      lineStart = cursor;
      continue;
    }
    if (character === "\r") {
      if (cursor + 1 >= source.length && !endOfStream) break;
      processLine(source.slice(lineStart, cursor));
      cursor += source[cursor + 1] === "\n" ? 2 : 1;
      lineStart = cursor;
      continue;
    }
    cursor += 1;
  }

  let buffer = source.slice(lineStart);
  if (endOfStream) {
    if (buffer) processLine(buffer);
    buffer = "";
    flushFrame();
  }
  return { state: { buffer, dataLines, currentId }, frames };
}

function dispatchFrames<T>(
  frames: SSEFrame[],
  onEvent: (event: T, eventId?: string) => void,
): void {
  for (const frame of frames) {
    let event: T;
    try {
      event = JSON.parse(frame.data) as T;
    } catch {
      throw new ApiError(t("apiErrors.stream.malformed"));
    }
    onEvent(event, frame.id);
  }
}

async function readSSEResponse<T>(
  resp: Response,
  onEvent: (event: T, eventId?: string) => void,
): Promise<void> {
  if (!resp.ok) {
    throw new ApiError(await extractError(resp), resp.status);
  }
  if (!resp.body) {
    throw new ApiError(t("apiErrors.stream.unsupported"));
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let parserState: SSEFrameParserState = { buffer: "", dataLines: [] };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const parsed = parseSSEFrames(parserState, decoder.decode(value, { stream: true }));
    parserState = parsed.state;
    dispatchFrames(parsed.frames, onEvent);
  }

  const final = parseSSEFrames(parserState, decoder.decode(), true);
  dispatchFrames(final.frames, onEvent);
}

export async function consumeSSE<T>(
  url: string,
  body: unknown,
  onEvent: (event: T, eventId?: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const resp = await fetch(url, {
    method: "POST",
    headers: datasetScopeHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
    signal,
  });
  return readSSEResponse(resp, onEvent);
}

/** GET 型 SSE 消费（#10 断流重连）：支持携带 ``Last-Event-ID`` 请求头并透传每帧 ``id:``。 */
export async function consumeSSEGet<T>(
  url: string,
  onEvent: (event: T, eventId?: string) => void,
  signal?: AbortSignal,
  lastEventId?: number,
): Promise<void> {
  const extraHeaders: Record<string, string> = {};
  if (typeof lastEventId === "number" && lastEventId > 0) {
    extraHeaders["Last-Event-ID"] = String(lastEventId);
  }
  const resp = await fetch(url, {
    method: "GET",
    headers: datasetScopeHeaders(extraHeaders),
    signal,
  });
  return readSSEResponse(resp, onEvent);
}
