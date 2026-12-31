import { env } from "../../platform/env.ts";
import { log } from "../../platform/log.ts";
import { type Brief, type Reader, verify } from "./brief.ts";
import { claudeReader } from "./model-reader.ts";
import { rulesReader } from "./rules-reader.ts";

export function chosenReader(): Reader {
  const { READER, ANTHROPIC_API_KEY } = env();
  return READER === "claude" && ANTHROPIC_API_KEY ? claudeReader() : rulesReader;
}

/** Reads an enquiry. If the model fails or is slow, the rules take over: a client never waits on a model. */
export async function readBrief(text: string, receivedOn: string, reader = chosenReader()): Promise<{ brief: Brief; reader: string }> {
  const started = performance.now();
  const done = (used: Reader, brief: Brief, dropped: string[]) => {
    log("info", "brief.read", {
      reader: used.name,
      ms: Math.round(performance.now() - started),
      facts: Object.keys(brief).length,
      dropped: dropped.join(","),
    });
    return { brief, reader: used.name };
  };
  try {
    const { brief, dropped } = verify(await reader.read(text, receivedOn), text, receivedOn);
    return done(reader, brief, dropped);
  } catch (error) {
    if (reader === rulesReader) throw error;
    log("warn", "brief.fallback", { reader: reader.name, reason: (error as Error).name });
    const { brief, dropped } = verify(await rulesReader.read(text, receivedOn), text, receivedOn);
    return done(rulesReader, brief, dropped);
  }
}
